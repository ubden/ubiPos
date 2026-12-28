import { randomUUID } from 'node:crypto';
import { newId, type OrderEntry, orderProcessData, type ReceiptAmounts, receiptProcessData } from '@ubipos/core';
import { and, eq, gt, inArray, isNull } from 'drizzle-orm';
import { type App, Ctx } from '../../kernel/app.ts';
import { printBill } from '../../modules/billing/print.ts';
import { errorText, FiscalError, type TseAdapter, type TseSignature, type TseTransaction } from './adapter.ts';
import { type FiscalRecord, recordOf } from './payload.ts';
import { fiscalOutages, fiscalRecords } from './schema.ts';

export interface TseRequest {
  /** Rastgele işlem kimliği (UUIDv4); fiskaly bu biçimi ister. */
  tx: string;
  training: boolean;
  receipt?: ReceiptAmounts;
  order?: OrderEntry[];
  /** İmzadan sonra basılacak fiş. */
  print?: boolean;
  openDrawer?: boolean;
  /** Hesabı olmayan kaydın kaynağı: `tür:kimlik`. */
  ref?: string;
  amount?: number;
  title?: string;
}
interface Entry {
  kind: FiscalRecord['kind'];
  orderId?: string | null;
  billId?: string | null;
  request: Omit<TseRequest, 'tx' | 'training'>;
}

/**
 * Önce kayıt, sonra imza. Satış hiçbir zaman beklemez: imza süresinde gelmezse kayıt "offline" olur,
 * kesinti yazılır, fişe TSE'nin çalışmadığı basılır. Sonradan imzalama yapılmaz.
 */
export class TseFlow {
  /** İmza için en uzun bekleme. */
  timeoutMs = 5000;
  /** Kesintide yeni kayıtlar beklemeden işaretlenir; modül bu aralıkla yoklanır. */
  retryMs = 15_000;
  readonly #app: App;
  readonly #adapter: () => TseAdapter | null;
  /** TSE'ye giden her şey tek sıradan geçer. */
  #tail: Promise<unknown> = Promise.resolve();
  #downUntil = 0;
  #probe: NodeJS.Timeout | null = null;
  /** Modülü uzun süre tek başına kullanan iş (dışa aktarma, öz sınama); o sırada imza alınmaz. */
  #busy: string | null = null;
  constructor(app: App, adapter: () => TseAdapter | null) {
    this.#app = app;
    this.#adapter = adapter;
  }
  /** Sıraya iş ekler; işler birbirini beklemez ama TSE'ye aynı anda gitmez. */
  queue<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.#tail.then(fn);
    this.#tail = run.catch(() => {});
    return run;
  }
  async idle(): Promise<void> {
    let last: unknown;
    while (last !== this.#tail) {
      last = this.#tail;
      await last;
    }
  }
  stop(): void {
    if (this.#probe) clearTimeout(this.#probe);
    this.#probe = null;
  }

  /** Çağıranın işlemi içinde kaydı açar; imza işlem bittikten sonra alınır. */
  add(ctx: Ctx, e: Entry): void {
    const a = this.#adapter();
    if (!a) return;
    const id = newId();
    const { receipt, order } = e.request;
    const request: TseRequest = { tx: randomUUID(), training: !a.certified, ...e.request };
    ctx.db.insert(fiscalRecords).values({
      id, adapter: a.id, kind: e.kind, status: 'pending', orderId: e.orderId ?? null, billId: e.billId ?? null, processType: order ? 'Bestellung-V1' : 'Kassenbeleg-V1',
      processData: order ? orderProcessData(order) : receiptProcessData(receipt as ReceiptAmounts), request, startedAt: ctx.now, businessDate: ctx.businessDate,
    }).run();
    ctx.after(() => void this.queue(() => this.#sign(id, ctx)).catch((err) => this.#app.log.error(err, 'TSE kaydı')));
  }

  async #sign(id: string, from: Ctx): Promise<void> {
    if (!this.#app.sqlite.open) return;
    const rec = recordOf(from, id);
    if (rec.status !== 'pending') return;
    const a = this.#adapter();
    const req = rec.request as TseRequest;
    let sig: TseSignature | null = null;
    let error = this.#busy ?? 'OUTAGE';
    if (a && !this.#busy && Date.now() >= this.#downUntil) {
      const tx: TseTransaction = { id: req.tx, processType: rec.processType as TseTransaction['processType'], processData: rec.processData ?? '', ...(req.receipt ? { receipt: req.receipt } : {}), ...(req.order ? { order: req.order } : {}) };
      try {
        sig = await this.#limit((signal) => a.sign(tx, signal));
      } catch (e) {
        error = errorText(e);
        this.#app.log.warn({ record: id, error }, 'TSE imzası alınamadı');
      }
    }
    if (!this.#app.sqlite.open) return;
    const c = new Ctx(this.#app, from.user, from.device);
    c.run(() => {
      if (sig) {
        const { qr, ...signature } = sig;
        c.db.update(fiscalRecords).set({ status: 'ok', documentNo: String(sig.number), signature: qr ? { ...signature, qr } : signature, finishedAt: c.now, attempts: 1 }).where(eq(fiscalRecords.id, id)).run();
        this.#recovered(c);
      } else {
        c.db.update(fiscalRecords).set({ status: 'offline', error, finishedAt: c.now, attempts: 1 }).where(eq(fiscalRecords.id, id)).run();
        if (a && error !== 'OUTAGE') this.#down(c, a, error);
      }
      c.emit('fiscal', id);
      if (rec.billId) c.emit('billing', rec.billId);
      if (rec.billId && req.print) printBill(c, rec.billId, { openDrawer: req.openDrawer ?? false });
    });
  }
  /** Süre dolunca beklemeyi bırakır; geç gelen yanıt kullanılmaz. */
  async #limit<T>(fn: (signal: AbortSignal) => Promise<T>): Promise<T> {
    const stop = new AbortController();
    let timer: NodeJS.Timeout | undefined;
    const late = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        const e = new FiscalError('FISCAL_OFFLINE', false, 'TIMEOUT');
        reject(e);
        stop.abort(e);
      }, this.timeoutMs);
    });
    try {
      const run = fn(stop.signal);
      run.catch(() => {});
      return await Promise.race([run, late]);
    } finally {
      clearTimeout(timer);
    }
  }

  /** Sıradaki işler bitince modülü tek başına kullanır. Bu sırada satış durmaz; kayıtlar kesinti olarak işaretlenir. */
  async exclusive<T>(why: string, fn: () => Promise<T>): Promise<T> {
    await this.queue(async () => {
      this.#busy = why;
    });
    try {
      return await fn();
    } finally {
      this.#busy = null;
      await this.queue(() => this.probe());
    }
  }
  /** Son 20 dakikada kayıt yok. */
  quiet(): boolean {
    return !this.#app.db.select({ id: fiscalRecords.id }).from(fiscalRecords).where(gt(fiscalRecords.startedAt, Date.now() - 20 * 60_000)).get();
  }

  #down(c: Ctx, a: TseAdapter, reason: string): void {
    this.#downUntil = Date.now() + this.retryMs;
    if (!c.db.select({ id: fiscalOutages.id }).from(fiscalOutages).where(isNull(fiscalOutages.endedAt)).get()) {
      c.db.insert(fiscalOutages).values({ id: newId(), adapter: a.id, reason, startedAt: c.now }).run();
      c.audit('fiscal.outage', 'fiscal', a.id, { reason });
    }
    this.#watch();
  }
  #recovered(c: Ctx): void {
    this.#downUntil = 0;
    const open = c.db.select().from(fiscalOutages).where(isNull(fiscalOutages.endedAt)).all();
    if (!open.length) return;
    c.db.update(fiscalOutages).set({ endedAt: c.now }).where(isNull(fiscalOutages.endedAt)).run();
    c.audit('fiscal.outage_end', 'fiscal', open[0]?.adapter ?? null, { minutes: Math.round((c.now - (open[0]?.startedAt ?? c.now)) / 60_000) });
    c.emit('fiscal');
  }
  /** Bağlantı değişti: eski modülün kesintisi biter. */
  reset(c: Ctx): void {
    this.stop();
    this.#recovered(c);
  }
  #watch(): void {
    if (this.#probe) return;
    this.#probe = setTimeout(() => {
      this.#probe = null;
      void this.#heal().catch((e) => this.#app.log.error(e, 'TSE yoklama'));
    }, this.retryMs);
    this.#probe.unref();
  }
  /** Kesintide modülün bakımı satış sırasını bekletmeden yapılır, sonra yoklanır. */
  async #heal(): Promise<void> {
    const a = this.#adapter();
    if (this.#busy || !a) return a ? this.#watch() : undefined;
    if (a.maintain) await this.exclusive('SELF_TEST', async () => a.maintain?.(true).catch(() => {}));
    else await this.queue(() => this.probe());
  }
  /** Modül yanıt veriyorsa kesintiyi kapatır; vermiyorsa sonra yeniden dener. */
  async probe(): Promise<void> {
    const a = this.#adapter();
    if (!a || !this.#app.sqlite.open) return;
    try {
      await this.#limit((signal) => a.probe(signal));
    } catch {
      this.#downUntil = Date.now() + this.retryMs;
      this.#watch();
      return;
    }
    if (!this.#app.sqlite.open) return;
    const c = new Ctx(this.#app);
    c.run(() => this.#recovered(c));
  }

  /** Sunucu imzayı beklerken kapandıysa kayıt imzasız kalmıştır; sonradan imzalanmaz, fişi yine de basılır. */
  recover(): void {
    const c = new Ctx(this.#app);
    const left = c.db.select().from(fiscalRecords).where(and(eq(fiscalRecords.status, 'pending'), inArray(fiscalRecords.processType, ['Kassenbeleg-V1', 'Bestellung-V1']))).all();
    if (!left.length) return;
    c.run(() => {
      for (const r of left) {
        c.db.update(fiscalRecords).set({ status: 'offline', error: 'RESTART', finishedAt: c.now }).where(eq(fiscalRecords.id, r.id)).run();
        const req = r.request as TseRequest;
        if (r.billId && req.print && c.now - r.startedAt < 12 * 3_600_000) printBill(c, r.billId, { openDrawer: false });
      }
      c.emit('fiscal');
    });
    if (c.db.select({ id: fiscalOutages.id }).from(fiscalOutages).where(isNull(fiscalOutages.endedAt)).get()) this.#watch();
  }
}
