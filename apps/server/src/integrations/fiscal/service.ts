import { statSync } from 'node:fs';
import { join } from 'node:path';
import type { FiscalView, PrintBlock, zRefund, zSettle } from '@ubipos/contracts';
import { movementAmounts, newId, receiptAmounts } from '@ubipos/core';
import { and, asc, eq, gt, inArray, isNotNull, or } from 'drizzle-orm';
import type { z } from 'zod';
import { type App, countryOf, Ctx } from '../../kernel/app.ts';
import { AppError, conflict } from '../../kernel/errors.ts';
import { kickDrawer, printBill } from '../../modules/billing/print.ts';
import type { bills } from '../../modules/billing/schema.ts';
import type { dayClosures } from '../../modules/cash/schema.ts';
import { orders } from '../../modules/orders/schema.ts';
import type { LineRow, OrderRow } from '../../modules/orders/totals.ts';
import { formatter } from '../printing/documents.ts';
import { errorText, type FiscalAdapter, FiscalError, type RegisterAdapter, type SaleState, type TseAdapter, type TseSignature } from './adapter.ts';
import { fiscalConfig, posSerial } from './config.ts';
import { EpsonAdapter } from './epson.ts';
import { FiskalyAdapter } from './fiskaly.ts';
import { HuginAdapter } from './hugin.ts';
import { billRecord, orderedLine, receiptPayments, signatureQr } from './payload.ts';
import { RegisterFlow } from './register-flow.ts';
import { fiscalRecords } from './schema.ts';
import { RegisterSimulator, TseSimulator } from './simulator.ts';
import { TseFlow, type TseRequest } from './tse-flow.ts';

type Bill = typeof bills.$inferSelect;
const HOUR = 3_600_000;

/** Satışın mali cihazla buluştuğu tek yer. Cihaz yokken hiçbir şey beklemez ve fişi doğrudan bastırır. */
export class FiscalService {
  readonly app: App;
  readonly register: RegisterFlow;
  readonly tse: TseFlow;
  #made: { from: unknown; key: string; adapter: FiscalAdapter | null } | null = null;
  /** Sınama modunun sattıkları; süreç kapanınca unutulur, "sonucu bilinmiyor" hâli denenebilir. */
  readonly #simulated = new Map<string, string>();
  #timer: NodeJS.Timeout | null = null;
  constructor(app: App) {
    this.app = app;
    this.register = new RegisterFlow(app, () => this.#as('register'));
    this.tse = new TseFlow(app, () => this.#as('tse'));
  }
  #as(kind: 'register'): RegisterAdapter | null;
  #as(kind: 'tse'): TseAdapter | null;
  #as(kind: FiscalAdapter['kind']): FiscalAdapter | null {
    const a = this.adapter;
    return a?.kind === kind ? a : null;
  }
  create(id: string): FiscalAdapter | null {
    const config = fiscalConfig(this.app);
    if (id === 'simulator') return countryOf(this.app).fiscalKind === 'tse' ? new TseSimulator(this.app) : new RegisterSimulator(this.app, this.#simulated);
    if (id === 'tr-hugin') return new HuginAdapter(config);
    if (id === 'de-fiskaly') return new FiskalyAdapter(config, posSerial(this.app));
    if (id === 'de-epson') return new EpsonAdapter(config, posSerial(this.app));
    return null;
  }
  /** Seçili ve kurulumu bitmiş bağlantı. */
  get adapter(): FiscalAdapter | null {
    const set = this.app.settings.get('fiscal');
    if (set.adapter === 'none') {
      if (this.#made) this.#drop();
      return null;
    }
    if (this.#made && this.#made.from !== set) {
      // Yalnız bağlantıyı ilgilendiren değişiklik cihazla konuşmayı keser.
      if (this.#made.key === this.#key()) this.#made.from = set;
      else this.#drop();
    }
    if (!this.#made) {
      const made = this.create(set.adapter);
      if (made?.kind === 'register') {
        // Vazgeçilmiş satışın belgesi cihazda açık kalmış olabilir.
        const old = this.app.db.select({ r: fiscalRecords.response }).from(fiscalRecords).where(and(eq(fiscalRecords.status, 'failed'), eq(fiscalRecords.kind, 'sale'), gt(fiscalRecords.startedAt, Date.now() - 72 * HOUR))).all();
        for (const { r } of old) if ((r as SaleState | null)?.documentId) made.abandoned.add((r as { documentId: string }).documentId);
      }
      this.#made = { from: set, key: this.#key(), adapter: made };
    }
    const a = this.#made?.adapter;
    return a?.ready ? a : null;
  }
  #key(): string {
    const { hugin, fiskaly, epson, register, modules } = fiscalConfig(this.app);
    return JSON.stringify([this.app.settings.get('fiscal').adapter, hugin, fiskaly, epson, register, modules]);
  }
  #drop(): void {
    this.#made?.adapter?.close();
    this.#made = null;
  }

  /** Almanya profilinde sertifikalı TSE tanımlanana kadar satışlar yalnızca eğitim amaçlıdır. */
  get training(): boolean {
    // Demo satışları rapora girer; mali cihaz bağlanamaz ve her belgede deneme ibaresi durur.
    if (!this.app.settings.get('setupDone') || this.app.settings.get('demo') || !countryOf(this.app).trainingWithoutFiscal) return false;
    return !this.#as('tse')?.certified;
  }
  /** Kapanmış hesap mali kayda girdiyse ödeme türü sonradan değiştirilemez; iade gerekir. */
  get locksBills(): boolean {
    return this.adapter !== null;
  }
  /** Yazarkasada kart ancak hesabı kapatan fişle çekilir: ekran ödemeleri toplayıp tek seferde göndermelidir. */
  get collectsAtOnce(): boolean {
    return this.adapter?.kind === 'register';
  }
  /** Belgausgabepflicht (§ 146a Abs. 2 AO): gerçek TSE bağlıyken fişsiz satış olmaz. Yazarkasa fişi kendi basar. */
  get receiptRequired(): boolean {
    return countryOf(this.app).receiptMandatory && !!this.#as('tse')?.certified;
  }
  start(): void {
    this.tse.recover();
    this.register.recover();
    // TSE her 25 saatte bir öz sınama ister; saatlik bakım sınırın çok altında kalır.
    this.#timer = setInterval(() => void this.maintain(), HOUR);
    this.#timer.unref();
    void this.maintain();
  }
  async maintain(): Promise<void> {
    const a = this.#as('tse');
    if (a?.maintain) await this.tse.queue(async () => a.maintain?.(this.tse.quiet())).catch((e) => this.app.log.warn(e, 'TSE bakımı'));
  }
  async stop(): Promise<void> {
    if (this.#timer) clearInterval(this.#timer);
    this.tse.stop();
    await Promise.race([this.idle(), new Promise((ok) => setTimeout(ok, this.tse.timeoutMs + 1000).unref())]);
    this.#drop();
  }
  #work: { name: string; run: Promise<unknown> } | null = null;
  /** Kurulum gibi uzun işler üst üste başlatılamaz. Ekran beklemekten vazgeçip yeniden sorarsa süren işe katılır. */
  async single<T>(name: string, fn: () => Promise<T>): Promise<T> {
    if (this.#work && this.#work.name !== name) throw conflict('FISCAL_BUSY', { detail: '' });
    this.#work ??= {
      name,
      run: fn().catch((e) => {
        throw e instanceof FiscalError ? new AppError(e.code, 409, { params: { detail: e.detail } }) : e;
      }).finally(() => {
        this.#work = null;
      }),
    };
    return this.#work.run as Promise<T>;
  }

  tseExport: FiscalView['tseExport'] = null;
  get tseExportFile(): string {
    return join(this.app.config.dataDir, 'tse-export.tar');
  }
  /** TSE'nin kendi kayıtlarını arka planda dosyaya alır; büyük modülde uzun sürer. */
  exportTse(ctx: Ctx): void {
    const a = this.#as('tse');
    if (!a) throw conflict('FISCAL_NOT_READY');
    if (this.tseExport?.state === 'running') return;
    this.tseExport = { state: 'running', at: ctx.now, size: 0, error: null };
    const done = (r: Partial<NonNullable<FiscalView['tseExport']>>) => {
      this.tseExport = { state: 'failed', at: Date.now(), size: 0, error: null, ...r };
      const c = new Ctx(this.app);
      c.emit('fiscal');
      c.flush();
    };
    const run = () => a.exportArchive(this.tseExportFile);
    void (a.exportBlocks ? this.tse.exclusive('EXPORT', run) : run()).then(() => done({ state: 'ready', size: statSync(this.tseExportFile).size }), (e) => done({ error: errorText(e) }));
  }
  /** Sıradaki işler bitene kadar bekler (testler ve kapanış için). */
  async idle(): Promise<void> {
    await Promise.all([this.tse.idle(), this.register.idle()]);
  }
  /** Kasiyerin ilgilenmesi gereken kayıtlar: sonucu bilinmeyen satış ve cihazda alınamayan gün sonu. */
  pendingCount(): number {
    if (this.adapter?.kind !== 'register') return 0;
    return this.app.db.select({ id: fiscalRecords.id }).from(fiscalRecords).where(or(and(eq(fiscalRecords.status, 'pending'), inArray(fiscalRecords.kind, ['sale', 'refund'])), and(eq(fiscalRecords.status, 'failed'), eq(fiscalRecords.kind, 'day_close')))).all().length;
  }
  /** Sonucu bilinmeyen cihaz satışı olan sipariş değiştirilemez: cihazdaki fişle adisyon ayrı düşer. */
  assertFree(orderId: string): void {
    if (this.adapter?.kind === 'register' && this.register.pending(orderId).length) throw conflict('FISCAL_PENDING');
  }

  /** Satırlar mutfağa giderken; cihaz istiyorsa kaydı burada açılır. */
  linesSent(ctx: Ctx, order: OrderRow, lines: LineRow[]): void {
    if (this.adapter?.kind !== 'tse' || !lines.length) return;
    this.tse.add(ctx, { kind: 'order_lines', orderId: order.id, request: { order: lines.map((l) => orderedLine(l)) } });
  }
  lineVoided(ctx: Ctx, order: OrderRow, line: LineRow, qty: number): void {
    if (this.adapter?.kind !== 'tse') return;
    this.tse.add(ctx, { kind: 'order_lines', orderId: order.id, request: { order: [orderedLine(line, -qty)] } });
  }
  /** Satış dışı para hareketi: açılış, giriş, çıkış, bankaya, sayım farkı ve cari tahsilat. Eksi tutar kasadan çıkar. */
  cashMoved(ctx: Ctx, m: { kind: 'opening' | 'movement' | 'difference' | 'collection'; id: string; amount: number; cash?: boolean }): void {
    if (this.adapter?.kind !== 'tse' || !m.amount) return;
    this.tse.add(ctx, { kind: 'cash', request: { receipt: movementAmounts(m.amount, m.cash ?? true), ref: `${m.kind}:${m.id}`, amount: m.amount } });
  }

  /** Satışı cihazda yapan bağlantılarda önce cihaz, sonra kayıt; diğerlerinde yalnız kayıt. */
  async settle<T>(ctx: Ctx, orderId: string, input: z.output<typeof zSettle>, commit: () => T): Promise<T> {
    if (this.adapter?.kind !== 'register') return this.app.commands.run(ctx, commit);
    return (await this.register.settle(ctx, orderId, input)) as T;
  }
  async refund<T>(ctx: Ctx, billId: string, input: z.output<typeof zRefund>, commit: () => T): Promise<T> {
    if (this.adapter?.kind !== 'register') return this.app.commands.run(ctx, commit);
    return (await this.register.refund(ctx, billId, input)) as T;
  }
  /** Hesap kapandığında, aynı işlem içinde. İmza bekleyen bağlantı fişi imzadan sonra bastırır. */
  billClosed(ctx: Ctx, bill: Bill, opts: { print: boolean; openDrawer: boolean }): void {
    const a = this.adapter;
    if (a?.kind === 'tse') {
      const print = opts.print || this.receiptRequired;
      this.tse.add(ctx, { kind: bill.kind, orderId: bill.orderId, billId: bill.id, request: { receipt: receiptAmounts(bill.taxes, receiptPayments(ctx, bill.id)), print, openDrawer: opts.openDrawer, amount: bill.total, title: `#${bill.number}` } });
      if (!print && opts.openDrawer) kickDrawer(ctx);
      return;
    }
    // Yazarkasa fişi kendi basar; bilgi fişi istenirse ayrıca çıkar.
    const print = opts.print && (!a || a.id === 'simulator' || fiscalConfig(this.app).register.printCopy);
    if (print) printBill(ctx, bill.id, { openDrawer: opts.openDrawer });
    else if (opts.openDrawer) kickDrawer(ctx);
  }
  dayClosed(ctx: Ctx, closure: typeof dayClosures.$inferSelect, _from: number): void {
    const a = this.adapter;
    if (a?.kind !== 'register') return;
    const id = newId();
    ctx.db.insert(fiscalRecords).values({ id, adapter: a.id, kind: 'day_close', status: 'pending', request: { title: `Z ${closure.zNumber}`, amount: closure.summary.net }, startedAt: ctx.now, businessDate: closure.businessDate }).run();
    ctx.after(() => void this.register.closeDay(id).catch((e) => this.app.log.error(e, 'cihaz gün sonu')));
  }

  receiptBlocks(ctx: Pick<Ctx, 'db'>, billId: string): { blocks: PrintBlock[]; isFiscal: boolean } {
    const rec = billRecord(ctx, billId);
    if (!rec) return { blocks: [], isFiscal: false };
    const { t } = formatter(this.app);
    if (!rec.processType) return { blocks: rec.documentNo ? [{ t: 'text', v: t('fiscal.receiptNo', { no: rec.documentNo }), bold: true, align: 'center' }] : [], isFiscal: false };
    const training = (rec.request as TseRequest).training;
    const serial = posSerial(this.app);
    const row = (key: string, v: string): PrintBlock => ({ t: 'row', l: t(`fiscal.${key}`), r: v, size: 'sm' });
    const at = (ms: number) => new Date(ms).toISOString();
    const first = this.#firstOrder(ctx, rec.orderId);
    const blocks: PrintBlock[] = first ? [row('firstOrder', at(first))] : [];
    if (rec.status === 'offline') {
      // Kanunun istediği ibare: işletmenin dili ne olursa olsun denetçinin okuyacağı dilde basılır.
      blocks.unshift({ t: 'text', v: formatter(this.app, countryOf(this.app).language).t('fiscal.tseDown'), bold: true, size: 'lg', align: 'center' });
      blocks.push(row('start', at(rec.startedAt)), row('end', at(rec.finishedAt ?? rec.startedAt)), row('posSerial', serial));
      return { blocks, isFiscal: !training };
    }
    const s = rec.signature as TseSignature;
    const qr = signatureQr(serial, { processType: rec.processType, processData: rec.processData ?? '' }, s);
    const text = (key: string, v: string): PrintBlock[] => [{ t: 'text', v: `${t(`fiscal.${key}`)}: ${v}`, size: 'sm' }];
    blocks.push(
      row('start', at(s.start)), row('end', at(s.end)), row('transaction', String(s.number)), row('counter', s.counter), row('posSerial', serial),
      ...text('tseSerial', s.serial), ...text('signature', s.value), { t: 'qr', v: qr, size: 400 },
    );
    return { blocks, isFiscal: !training };
  }
  /** Siparişler ayrı imzalandığında ilk siparişin saati fişte okunur olmalıdır (DSFinV-K 2.4, Ek I.2). */
  #firstOrder(ctx: Pick<Ctx, 'db'>, orderId: string | null): number | null {
    if (!orderId) return null;
    const ids = [orderId, ...ctx.db.select({ id: orders.id }).from(orders).where(and(isNotNull(orders.mergedIntoId), eq(orders.mergedIntoId, orderId))).all().map((o) => o.id)];
    const rec = ctx.db.select().from(fiscalRecords).where(and(inArray(fiscalRecords.orderId, ids), eq(fiscalRecords.kind, 'order_lines'))).orderBy(asc(fiscalRecords.startedAt)).get();
    return rec ? ((rec.signature as TseSignature | null)?.start ?? rec.startedAt) : null;
  }
}
