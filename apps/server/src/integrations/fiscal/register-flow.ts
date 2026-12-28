import type { FiscalResolveResult, zFiscalResolve, zRefund, zSettle } from '@ubipos/contracts';
import { newId } from '@ubipos/core';
import { and, eq, gt, inArray } from 'drizzle-orm';
import type { z } from 'zod';
import { type App, Ctx } from '../../kernel/app.ts';
import { AppError, conflict, must } from '../../kernel/errors.ts';
import { bills, paymentMethods, payments } from '../../modules/billing/schema.ts';
import { type BillRow, refund, settle, type SettleResult } from '../../modules/billing/service.ts';
import { getOrder } from '../../modules/orders/service.ts';
import { type CardSlip, errorText, FiscalError, type RefundDoc, type RegisterAdapter, type SaleDoc, type SaleState } from './adapter.ts';
import { billRecord, type FiscalRecord, recordOf, saleDoc } from './payload.ts';
import { fiscalRecords } from './schema.ts';

type SettleInput = z.output<typeof zSettle>;
type RefundInput = z.output<typeof zRefund>;
/** Kayıtta saklanan istek: sunucu kapansa da satış buradan tamamlanır. */
interface SaleRequest { input: SettleInput; doc: SaleDoc; userId: string | null; amount: number; title: string }
interface RefundRequest { input: RefundInput; billId: string; doc: RefundDoc; userId: string | null; amount: number; title: string }

const UNDO = Symbol('undo');
const stateOf = (r: FiscalRecord): SaleState => (r.response ?? {}) as SaleState;
/** Ödeme kimliği her denemede yenilenir; satışın aynı olup olmadığına tutar ve türden bakılır. */
const shape = (i: SettleInput) => JSON.stringify([i.payments.map((p) => [p.methodId, p.amount, p.tip, p.tipFor]), i.selection ?? null, i.expectedTotal]);

/**
 * Önce cihaz, sonra kayıt. Cihaza gitmeden önce "bekliyor" kaydı yazılır ve sipariş kilitlenir;
 * yanıt kaybolursa aynı hesap yeniden denendiğinde önce cihaza sorulur, ikinci kez satılmaz.
 */
export class RegisterFlow {
  readonly #app: App;
  readonly #adapter: () => RegisterAdapter | null;
  /** Aynı hesabın tekrar gelen isteği süren işe katılır. */
  readonly #running = new Map<string, Promise<unknown>>();
  /** Cihazda aynı anda tek belge açık olabilir. */
  #tail: Promise<unknown> = Promise.resolve();
  constructor(app: App, adapter: () => RegisterAdapter | null) {
    this.#app = app;
    this.#adapter = adapter;
  }
  #device<T>(fn: (a: RegisterAdapter) => Promise<T>): Promise<T> {
    const run = this.#tail.then(() => {
      const a = this.#adapter();
      if (!a) throw new FiscalError('FISCAL_NOT_READY', true);
      return fn(a);
    });
    this.#tail = run.catch(() => {});
    return run;
  }
  async idle(): Promise<void> {
    await Promise.allSettled([...this.#running.values(), this.#tail]);
  }
  /** Cihaz dakikalarca bekletebilir; kayıt, isteğin değil işin bittiği anın saatini taşır. */
  #fresh(ctx: Ctx): Ctx {
    const c = new Ctx(this.#app, ctx.user, ctx.device);
    c.approver = ctx.approver;
    return c;
  }
  /** Kaydı gerçekten yapıp geri alır: bütün denetimler cihazdan önce çalışır, cihaz kaydedilecek tutarların aynısını görür. */
  #preview<T>(ctx: Ctx, fn: () => T): T {
    let out: { v: T } | null = null;
    try {
      ctx.tx(() => {
        out = { v: fn() };
        throw UNDO;
      });
    } catch (e) {
      if (e !== UNDO) throw e;
    }
    return (out as unknown as { v: T }).v;
  }
  #join<T>(key: string, start: () => Promise<T>): Promise<T> {
    const run = start().finally(() => this.#running.delete(key));
    this.#running.set(key, run);
    return run;
  }

  pending(orderId?: string): FiscalRecord[] {
    return this.#app.db.select().from(fiscalRecords).where(and(eq(fiscalRecords.status, 'pending'), inArray(fiscalRecords.kind, ['sale', 'refund']), ...(orderId ? [eq(fiscalRecords.orderId, orderId)] : []))).all();
  }

  async settle(ctx: Ctx, orderId: string, input: SettleInput): Promise<SettleResult> {
    const running = this.#running.get(input.billId);
    if (running) {
      await running;
      const c = this.#fresh(ctx);
      return c.run(() => settle(c, orderId, input));
    }
    return this.#join(input.billId, () => this.#settle(ctx, orderId, input));
  }
  async #settle(ctx: Ctx, orderId: string, input: SettleInput): Promise<SettleResult> {
    const commit = () => {
      const c = this.#fresh(ctx);
      return c.run(() => settle(c, orderId, input));
    };
    const known = ctx.db.select({ status: bills.status }).from(bills).where(eq(bills.id, input.billId)).get();
    const paid = input.payments.length > 0 && ctx.db.select({ id: payments.id }).from(payments).where(inArray(payments.id, input.payments.map((p) => p.id))).get();
    if ((known && known.status !== 'open') || paid) return commit();
    const prior = this.pending(orderId)[0];
    if (prior) {
      const r = prior.request as SaleRequest;
      if (r.input.billId !== input.billId) throw conflict('FISCAL_PENDING');
      const done = await this.#resume(ctx, prior, input);
      if (done) return done;
    }
    const plan = this.#preview(ctx, () => {
      const out = settle(ctx, orderId, input);
      return { out, doc: out.closed ? saleDoc(ctx, out.billId) : null, kinds: ctx.db.select().from(payments).where(eq(payments.billId, out.billId)).all() };
    });
    const fresh = plan.kinds.filter((p) => input.payments.some((x) => x.id === p.id));
    // Cihaz kartı ancak hesabın fişiyle birlikte çeker; bahşiş de o fişte yer alamaz.
    if (fresh.some((p) => p.kind === 'card' && p.tip > 0)) throw conflict('FISCAL_CARD_TIP');
    if (!plan.doc && fresh.some((p) => p.kind === 'card')) throw conflict('FISCAL_PARTIAL_CARD');
    if (!plan.doc?.total) return commit();
    const doc = plan.doc;
    const o = getOrder(ctx, orderId);
    const id = newId();
    ctx.tx(() => {
      const request: SaleRequest = { input, doc, userId: ctx.user?.id ?? null, amount: doc.total, title: o.tableName ? `${o.tableName} (#${o.number})` : `#${o.number}` };
      ctx.db.insert(fiscalRecords).values({ id, adapter: this.#app.settings.get('fiscal').adapter, kind: 'sale', status: 'pending', orderId, billId: plan.out.billId, request, startedAt: Date.now(), businessDate: ctx.businessDate }).run();
      ctx.emit('fiscal', id);
    });
    ctx.flush();
    return this.#sell(ctx, recordOf(ctx, id));
  }

  /** Sonucu bilinmeyen satış: önce cihaza sorulur. Satılmadığı kesinse null döner ve yeni deneme başlar. */
  async #resume(ctx: Ctx, rec: FiscalRecord, input: SettleInput | null): Promise<SettleResult | null> {
    const { input: stored } = rec.request as SaleRequest;
    const state = stateOf(rec);
    if (state.sold) return this.#commitSale(ctx, rec);
    let now: Awaited<ReturnType<RegisterAdapter['check']>>;
    try {
      now = await this.#device((a) => a.check(state));
    } catch (e) {
      throw this.#unsure(rec, e, true);
    }
    if (now === 'sold') {
      this.#keep(rec.id, { ...state, sold: true });
      return this.#commitSale(ctx, recordOf(ctx, rec.id));
    }
    if (now === 'open') {
      if (state.cards?.length || (input && shape(stored) === shape(input))) return this.#sell(ctx, rec);
      try {
        await this.#device((a) => a.cancel(state));
      } catch (e) {
        throw this.#unsure(rec, e, true);
      }
    }
    if (now === 'unknown') throw this.#unsure(rec, new FiscalError('FISCAL_UNKNOWN', false, rec.error ?? ''));
    this.#fail(rec.id, 'NOT_SOLD');
    return null;
  }
  async #sell(ctx: Ctx, rec: FiscalRecord): Promise<SettleResult> {
    const { doc } = rec.request as SaleRequest;
    let state: SaleState;
    try {
      state = await this.#device((a) => a.sell(doc, stateOf(rec), (s) => this.#keep(rec.id, s)));
    } catch (e) {
      throw this.#unsure(rec, e);
    }
    // Yerel kayıt patlasa bile cihazın sattığı artık bilinir.
    this.#keep(rec.id, { ...state, sold: true });
    return this.#commitSale(ctx, recordOf(ctx, rec.id));
  }
  #commitSale(ctx: Ctx, rec: FiscalRecord): SettleResult {
    const { input } = rec.request as SaleRequest;
    return this.#commit(ctx, rec, (c) => settle(c, rec.orderId as string, input));
  }
  #commit<T>(ctx: Ctx, rec: FiscalRecord, fn: (c: Ctx) => T): T {
    const c = this.#fresh(ctx);
    try {
      return c.run(() => {
        c.db.update(fiscalRecords).set({ status: 'ok', documentNo: stateOf(rec).documentNo ?? null, error: null, finishedAt: c.now }).where(eq(fiscalRecords.id, rec.id)).run();
        c.emit('fiscal', rec.id);
        return fn(c);
      });
    } catch (e) {
      // Yetki eksikse ekran PIN sorar ve aynı istek yeniden gelir; kayıt bekler.
      if (e instanceof AppError && e.status === 403) throw e;
      this.#app.log.error(e, 'cihaz sattı, hesap kaydedilemedi');
      this.#note(rec.id, `COMMIT: ${errorText(e)}`);
      throw new AppError('FISCAL_NOT_SAVED', 409);
    }
  }

  async refund(ctx: Ctx, billId: string, input: RefundInput): Promise<BillRow> {
    const running = this.#running.get(input.id);
    if (running) await running;
    const known = ctx.db.select().from(bills).where(eq(bills.id, input.id)).get();
    if (known) return known;
    return this.#join(input.id, async () => {
      const prior = this.pending().find((r) => r.billId === input.id);
      if (prior) {
        if (stateOf(prior).sold) return this.#commitRefund(ctx, prior);
        throw conflict('FISCAL_UNKNOWN', { detail: prior.error ?? '' });
      }
      const sale = billRecord(ctx, billId);
      const method = must(ctx.db.select().from(paymentMethods).where(eq(paymentMethods.id, input.methodId)).get(), 'payment_method');
      const back = this.#preview(ctx, () => refund(ctx, billId, input));
      const settled = !!sale && !!ctx.db.select({ id: fiscalRecords.id }).from(fiscalRecords).where(and(eq(fiscalRecords.kind, 'day_close'), eq(fiscalRecords.status, 'ok'), gt(fiscalRecords.startedAt, sale.startedAt))).get();
      const doc: RefundDoc = { amount: -back.total, kind: method.kind, cards: sale ? (stateOf(sale).cards ?? []) : [], settled };
      const id = newId();
      ctx.tx(() => {
        const request: RefundRequest = { input, billId, doc, userId: ctx.user?.id ?? null, amount: back.total, title: `#${must(ctx.db.select().from(bills).where(eq(bills.id, billId)).get(), 'bill').number}` };
        ctx.db.insert(fiscalRecords).values({ id, adapter: this.#app.settings.get('fiscal').adapter, kind: 'refund', status: 'pending', orderId: back.orderId, billId: input.id, request, startedAt: Date.now(), businessDate: ctx.businessDate }).run();
        ctx.emit('fiscal', id);
      });
      const rec = recordOf(ctx, id);
      let state: SaleState;
      try {
        state = await this.#device((a) => a.refund(doc, (s) => this.#keep(id, s)));
      } catch (e) {
        throw this.#unsure(rec, e);
      }
      this.#keep(id, { ...state, sold: true });
      if (sale && state.cards?.length) {
        const before = stateOf(sale);
        const gone = new Set(state.cards.filter((x) => x.returned).map((x) => x.transactionId));
        this.#keep(sale.id, { ...before, cards: (before.cards ?? []).map((x): CardSlip => (gone.has(x.transactionId) ? { ...x, returned: true } : x)) });
      }
      return this.#commitRefund(ctx, recordOf(ctx, id));
    });
  }
  #commitRefund(ctx: Ctx, rec: FiscalRecord): BillRow {
    const { input, billId } = rec.request as RefundRequest;
    return this.#commit(ctx, rec, (c) => refund(c, billId, input));
  }

  /** Kasiyerin kararı: cihaza sor, ya da cihazdaki fişe bakıp satışın olup olmadığını söyle. */
  async resolve(ctx: Ctx, id: string, input: z.output<typeof zFiscalResolve>): Promise<FiscalResolveResult> {
    const view = (unknown = false): FiscalResolveResult => {
      const r = recordOf(ctx, id);
      return { status: r.status, unknown, documentNo: r.documentNo };
    };
    const rec = recordOf(ctx, id);
    if (rec.kind === 'day_close' && rec.status === 'failed') {
      // Cihazın gün sonu: yeniden denenir ya da kasiyer cihazdan elle aldığını söyler.
      if (input.action === 'check') await this.closeDay(id);
      else if (input.action === 'sold') {
        const c = this.#fresh(ctx);
        c.run(() => {
          c.db.update(fiscalRecords).set({ status: 'ok', documentNo: input.documentNo || null, error: null, finishedAt: c.now }).where(eq(fiscalRecords.id, id)).run();
          c.audit('fiscal.resolve', 'fiscal', id, { action: input.action, status: 'ok', title: (rec.request as SaleRequest).title, documentNo: input.documentNo, reason: input.reason });
          c.emit('fiscal', id);
          c.emit('cash');
        });
      }
      return view();
    }
    if (rec.status !== 'pending' || (rec.kind !== 'sale' && rec.kind !== 'refund')) return view();
    const key = rec.kind === 'sale' ? (rec.request as SaleRequest).input.billId : (rec.request as RefundRequest).input.id;
    if (this.#running.has(key)) throw conflict('FISCAL_BUSY');
    return this.#join(key, async () => {
      const commit = () => (rec.kind === 'sale' ? this.#commitSale(ctx, recordOf(ctx, id)) : this.#commitRefund(ctx, recordOf(ctx, id)));
      if (input.action === 'check') {
        if (stateOf(rec).sold) commit();
        // Cihaz iadenin sonucunu söylemez; kararı kasiyer verir.
        else if (rec.kind === 'refund') return view(true);
        else {
          try {
            await this.#resume(ctx, rec, null);
          } catch (e) {
            if (e instanceof AppError && e.code === 'FISCAL_UNKNOWN') return view(true);
            throw e;
          }
        }
      } else if (input.action === 'sold') {
        this.#keep(id, { ...stateOf(rec), sold: true, documentNo: input.documentNo || (stateOf(rec).documentNo ?? null) });
        commit();
      } else {
        const state = stateOf(rec);
        if (state.documentId) await this.#device((a) => a.cancel(state)).catch(() => {});
        this.#fail(id, 'NOT_SOLD');
      }
      const out = view();
      const r = rec.request as SaleRequest | RefundRequest;
      const c = this.#fresh(ctx);
      c.run(() => c.audit('fiscal.resolve', 'bill', rec.billId, { action: input.action, status: out.status, title: r.title, amount: r.amount, documentNo: out.documentNo, reason: input.reason }));
      return out;
    });
  }

  /** Gün sonu alındı: cihaz da Z raporunu basar. Başarısız olursa kayıt listede kalır ve yeniden denenir. */
  async closeDay(id: string): Promise<void> {
    const done = (set: Partial<FiscalRecord>) => {
      const c = new Ctx(this.#app);
      c.run(() => {
        c.db.update(fiscalRecords).set({ ...set, finishedAt: c.now }).where(eq(fiscalRecords.id, id)).run();
        c.emit('fiscal', id);
        c.emit('cash');
      });
    };
    try {
      const r = await this.#device((a) => a.closeDay());
      done({ status: 'ok', documentNo: r.documentNo, error: null });
    } catch (e) {
      done({ status: 'failed', error: errorText(e) });
    }
  }

  /** Cihaz Z raporu alırken sunucu kapandıysa sonuç bilinmez; kasiyer yeniden dener veya onaylar. */
  recover(): void {
    this.#app.db.update(fiscalRecords).set({ status: 'failed', error: 'RESTART' }).where(and(eq(fiscalRecords.status, 'pending'), eq(fiscalRecords.kind, 'day_close'))).run();
  }

  #keep(id: string, state: SaleState): void {
    this.#app.db.update(fiscalRecords).set({ response: state }).where(eq(fiscalRecords.id, id)).run();
  }
  #note(id: string, error: string): void {
    const c = new Ctx(this.#app);
    c.run(() => {
      c.db.update(fiscalRecords).set({ error, attempts: recordOf(c, id).attempts + 1 }).where(eq(fiscalRecords.id, id)).run();
      c.emit('fiscal', id);
    });
  }
  #fail(id: string, error: string): void {
    const c = new Ctx(this.#app);
    const rec = recordOf(c, id);
    const doc = stateOf(rec).documentId;
    if (doc) this.#adapter()?.abandoned.add(doc);
    c.run(() => {
      c.db.update(fiscalRecords).set({ status: 'failed', error, finishedAt: c.now, attempts: rec.attempts + 1 }).where(eq(fiscalRecords.id, id)).run();
      c.emit('fiscal', id);
    });
  }
  /** Cihaz hatasını kayda geçirir ve ekrana gidecek hatayı döndürür. Sorgudaki hiçbir hata "satılmadı" anlamına gelmez. */
  #unsure(rec: FiscalRecord, e: unknown, asking = false): AppError {
    const err = e instanceof FiscalError ? e : new FiscalError('FISCAL_UNKNOWN', false, errorText(e));
    if (!(e instanceof FiscalError)) this.#app.log.error(e, 'yazarkasa');
    if (err.certain && !asking) this.#fail(rec.id, err.message);
    else this.#note(rec.id, err.message);
    return new AppError(asking && err.certain ? 'FISCAL_UNKNOWN' : err.code, 409, { params: { detail: err.detail } });
  }
}
