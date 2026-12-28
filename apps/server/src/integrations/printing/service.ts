import { existsSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { PrintDocument } from '@ubipos/contracts';
import { newId } from '@ubipos/core';
import { and, asc, eq, inArray, isNull, lt, lte, sql } from 'drizzle-orm';
import { relaxed } from '../../db/client.ts';
import { type App, Ctx } from '../../kernel/app.ts';
import { translator } from '../../kernel/i18n.ts';
import { stations } from '../../modules/catalog/schema.ts';
import { readStoredFile } from '../../modules/system/files.ts';
import { BUZZ, CUT, DRAWER, FEED, INIT, rasterBands, textMode } from './escpos.ts';
import { registerFonts, renderCanvas, toBitmap } from './render.ts';
import { printers, printJobs } from './schema.ts';
import { PrintError, sendNetwork, spooler } from './transport.ts';

export type Printer = typeof printers.$inferSelect;
export type PrintJob = typeof printJobs.$inferSelect;
type Send = (printer: Printer, data: Buffer) => Promise<void>;

const BACKOFF = [1000, 2000, 4000, 8000, 15_000, 30_000];
/** Bu kadar denemeden sonra iş yedek yazıcıya yönlenir. */
const FALLBACK_AFTER = 3;
/** Bu süreden eski mutfak fişi artık basılmaz: sabah açılan yazıcı dünkü siparişi dökmesin. */
const EXPIRES_MS = 3 * 3_600_000;

export interface EnqueueInput {
  printerId: string;
  kind: 'kitchen' | 'pre_bill' | 'receipt' | 'z' | 'test' | 'delivery' | 'drawer' | 'price_list' | 'note';
  /** Aynı anahtar ikinci kez kuyruğa girmez; aynı fiş yanlışlıkla iki kez basılmaz. */
  dedupeKey: string;
  document: PrintDocument;
  orderId?: string | null;
  isCopy?: boolean;
}

export class PrintService {
  readonly app: App;
  /** Testlerde gerçek yazıcı yerine geçer. */
  send: Send;
  #running = new Map<string, Promise<void>>();
  #timer: NodeJS.Timeout | null = null;
  #waking = false;
  #stopped = true;
  /** Yalnız çalışırken duran dosya: açılışta hâlâ varsa program düzgün kapanmamıştır. */
  readonly #marker: string;

  constructor(app: App) {
    this.app = app;
    this.#marker = join(app.config.dataDir, 'running');
    this.send = async (p, data) => {
      if (p.kind === 'network') await sendNetwork(p.address, data, { status: p.reportsStatus });
      else if (p.kind === 'windows') await spooler.call('print', { name: p.address, data });
    };
  }

  start(): void {
    registerFonts(this.app.config.resourceDir);
    this.#stopped = false;
    // Elektrik kesildiyse son basılan fişin "basıldı" kaydı diske inmemiş olabilir; kuyrukta kalanlar "TEKRAR" başlığıyla çıkar.
    if (existsSync(this.#marker)) this.app.db.update(printJobs).set({ isCopy: true }).where(eq(printJobs.state, 'queued')).run();
    else writeFileSync(this.#marker, '');
    // Basım sırasında kapanan sunucu: fişin çıkıp çıkmadığı bilinmez, "TEKRAR" başlığıyla yeniden basılır.
    for (const job of this.app.db.select().from(printJobs).where(eq(printJobs.state, 'sending')).all()) this.#reprintUnknown(job, 'RESTARTED');
    this.#timer = setInterval(() => this.wake(), 1000);
    this.#timer.unref();
    this.wake();
  }
  async stop(): Promise<void> {
    this.#stopped = true;
    if (this.#timer) clearInterval(this.#timer);
    await Promise.allSettled(this.#running.values());
    spooler.stop();
    rmSync(this.#marker, { force: true });
  }

  printer(id: string | null | undefined): Printer | null {
    if (!id) return null;
    return this.app.db.select().from(printers).where(and(eq(printers.id, id), isNull(printers.archivedAt))).get() ?? null;
  }

  /** Çağıranın işlemi içinde kuyruğa yazar: sipariş kaydedildiyse fiş de kuyruktadır. */
  enqueue(ctx: Ctx, input: EnqueueInput): void {
    const p = this.printer(input.printerId);
    if (!p) return;
    for (let copy = 0; copy < (input.kind === 'kitchen' ? p.copies : 1); copy++) {
      ctx.db.insert(printJobs).values({
        id: newId(), printerId: p.id, originalPrinterId: p.id, kind: input.kind, dedupeKey: `${input.dedupeKey}#${copy}`, document: input.document,
        nextTryAt: ctx.now, isCopy: input.isCopy ?? false, orderId: input.orderId ?? null, createdAt: ctx.now,
      }).onConflictDoNothing().run();
    }
    ctx.emit('printing');
    ctx.after(() => this.#wakeSoon());
  }

  /** Fiş çizimi yanıttan sonra başlar; cihaz beklemez. Birlikte gelen fişler için bir kez uyanır. */
  #wakeSoon(): void {
    if (this.#waking) return;
    this.#waking = true;
    setImmediate(() => {
      this.#waking = false;
      this.wake();
    });
  }
  wake(): void {
    if (this.#stopped) return;
    const due = this.app.db.selectDistinct({ id: printJobs.printerId }).from(printJobs).where(and(eq(printJobs.state, 'queued'), lte(printJobs.nextTryAt, Date.now()))).all();
    for (const { id } of due) {
      if (this.#running.has(id)) continue;
      const run = this.#drain(id).catch((e) => this.app.log.error(e, 'yazdırma kuyruğu')).finally(() => this.#running.delete(id));
      this.#running.set(id, run);
    }
  }
  /** Kuyruk boşalana kadar bekler (testler ve kapanış için). */
  async idle(): Promise<void> {
    this.wake();
    while (this.#running.size) {
      await Promise.allSettled(this.#running.values());
      this.wake();
    }
  }

  async #drain(printerId: string): Promise<void> {
    while (!this.#stopped) {
      const job = this.app.db.select().from(printJobs).where(and(eq(printJobs.printerId, printerId), eq(printJobs.state, 'queued'), lte(printJobs.nextTryAt, Date.now())))
        .orderBy(asc(printJobs.createdAt), asc(printJobs.id)).limit(1).get();
      if (!job) return;
      await this.#print(job);
    }
  }

  async #print(job: PrintJob): Promise<void> {
    const p = this.printer(job.printerId);
    const now = Date.now();
    if (!p) return this.#set(job, { state: 'failed', error: 'PRINTER_REMOVED' });
    if (job.kind === 'kitchen' && now - job.createdAt > EXPIRES_MS) return this.#set(job, { state: 'failed', error: 'EXPIRED' });
    relaxed(this.app.sqlite, () => this.app.db.update(printJobs).set({ state: 'sending', attempts: job.attempts + 1 }).where(eq(printJobs.id, job.id)).run());
    let data: Buffer;
    try {
      data = await this.build(p, job);
    } catch (e) {
      this.app.log.error(e, 'fiş çizilemedi');
      return this.#set(job, { state: 'failed', error: 'RENDER' });
    }
    try {
      await this.send(p, data);
      this.#set(job, { state: 'sent', sentAt: Date.now(), error: null });
    } catch (e) {
      const err = e instanceof PrintError ? e : new PrintError('UNKNOWN', false);
      if (err.partial) return this.#reprintUnknown(job, err.message);
      const attempts = job.attempts + 1;
      if (attempts >= FALLBACK_AFTER && p.fallbackId && p.fallbackId !== p.id && this.printer(p.fallbackId) && job.originalPrinterId === job.printerId) {
        this.app.log.warn({ job: job.id, printer: p.name }, 'yedek yazıcıya yönlendi');
        return this.#set(job, { state: 'queued', printerId: p.fallbackId, error: err.message, nextTryAt: Date.now() });
      }
      this.#set(job, { state: 'queued', error: err.message, nextTryAt: Date.now() + (BACKOFF[Math.min(attempts - 1, BACKOFF.length - 1)] as number) });
    }
  }

  #set(job: PrintJob, set: Partial<PrintJob>): void {
    relaxed(this.app.sqlite, () => this.app.db.update(printJobs).set(set).where(eq(printJobs.id, job.id)).run());
    this.app.bus.publish([{ topic: 'printing', ...(set.error && !job.error ? { type: 'print_problem', data: this.#problem(job, set.error) } : {}) }]);
  }
  /** Ekranda bir kez uyarılır; her yeniden denemede tekrar edilmez. */
  #problem(job: PrintJob, error: string) {
    const printer = this.printer(job.printerId)?.name ?? '';
    // Aynı arıza her fişte yeniden haber edilmesin.
    this.app.rules.happened('printer_problem', { ref: `${job.printerId}:${Math.floor(Date.now() / 1_800_000)}`, vars: { what: printer } });
    return { printerId: job.printerId, printer, error };
  }

  /** Yarıda kalan iş: asla sessizce yeniden basılmaz, kopya olduğu fişte yazar. */
  #reprintUnknown(job: PrintJob, error: string): void {
    const again = !job.isCopy;
    this.app.sqlite.transaction(() => {
      this.app.db.update(printJobs).set({ state: 'unknown', error }).where(eq(printJobs.id, job.id)).run();
      if (again) {
        this.app.db.insert(printJobs).values({
          id: newId(), printerId: job.printerId, originalPrinterId: job.originalPrinterId, kind: job.kind, dedupeKey: `${job.dedupeKey}!retry`, document: job.document,
          nextTryAt: Date.now() + 1500, isCopy: true, orderId: job.orderId, createdAt: Date.now(),
        }).onConflictDoNothing().run();
      }
    })();
    this.app.bus.publish([{ topic: 'printing', type: 'print_problem', data: this.#problem(job, error) }]);
  }

  /** Kopya ve yönlendirme bilgisi belgenin başına eklenir. */
  finalDocument(job: Pick<PrintJob, 'document' | 'isCopy' | 'printerId' | 'originalPrinterId'>): PrintDocument {
    const t = translator(job.document.lang, 'print');
    const head: PrintDocument['blocks'] = [];
    if (job.isCopy) head.push({ t: 'banner', v: t('copy') });
    if (job.printerId !== job.originalPrinterId) {
      const station = this.app.db.select().from(stations).where(eq(stations.printerId, job.originalPrinterId)).get()?.name ?? this.printer(job.originalPrinterId)?.name ?? '';
      head.push({ t: 'banner', v: t('rerouted', { station }) });
    }
    return head.length ? { ...job.document, blocks: [...head, ...job.document.blocks] } : job.document;
  }

  async build(p: Printer, job: Pick<PrintJob, 'document' | 'isCopy' | 'printerId' | 'originalPrinterId' | 'kind'>): Promise<Buffer> {
    const doc = this.finalDocument(job);
    const parts: Buffer[] = [INIT];
    if (doc.openDrawer && p.drawer) parts.push(DRAWER);
    if (doc.blocks.length) {
      if (p.mode === 'text' && p.codePage && p.codePageId !== null) parts.push(textMode(doc, p.widthDots, p.codePage, p.codePageId));
      else parts.push(rasterBands(toBitmap(await this.canvas(doc, p.widthDots))));
      parts.push(p.cutter ? CUT : FEED);
    }
    if (doc.buzz && p.buzzer) parts.push(BUZZ);
    return Buffer.concat(parts);
  }
  canvas(doc: PrintDocument, widthDots: number) {
    registerFonts(this.app.config.resourceDir);
    return renderCanvas(doc, widthDots, (id) => readStoredFile(this.app, id));
  }

  retry(ctx: Ctx, id: string): void {
    const job = ctx.db.select().from(printJobs).where(eq(printJobs.id, id)).get();
    if (!job) return;
    if (job.state === 'queued') ctx.db.update(printJobs).set({ nextTryAt: ctx.now }).where(eq(printJobs.id, id)).run();
    else {
      ctx.db.insert(printJobs).values({
        id: newId(), printerId: job.originalPrinterId, originalPrinterId: job.originalPrinterId, kind: job.kind, dedupeKey: `${job.dedupeKey}!${newId()}`, document: job.document,
        nextTryAt: ctx.now, isCopy: job.state !== 'failed', orderId: job.orderId, createdAt: ctx.now,
      }).run();
      if (job.state === 'failed' || job.state === 'unknown') ctx.db.update(printJobs).set({ state: 'cancelled' }).where(eq(printJobs.id, id)).run();
    }
    ctx.emit('printing');
    ctx.after(() => this.wake());
  }

  /** Kasada görünen yazıcı sağlığı. */
  health(): { printerId: string; waiting: number; error: string | null; since: number | null }[] {
    return this.app.db.select({
      printerId: printJobs.printerId, waiting: sql<number>`count(*)`, error: sql<string | null>`max(${printJobs.error})`, since: sql<number | null>`min(${printJobs.createdAt})`,
    }).from(printJobs).where(inArray(printJobs.state, ['queued', 'sending'])).groupBy(printJobs.printerId).all();
  }
  cleanup(before: number): void {
    this.app.db.delete(printJobs).where(and(lt(printJobs.createdAt, before), inArray(printJobs.state, ['sent', 'cancelled', 'failed', 'unknown']))).run();
  }
}

export const systemCtx = (app: App): Ctx => new Ctx(app);
