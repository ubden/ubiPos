import { type DaySummary, type Rule, type RuleRunView, type RulesView, type RuleTrigger, type RuleView, TRYABLE } from '@ubipos/contracts';
import { clockAt, formatMoney, newId, type Promo, promoFor, toMinutes } from '@ubipos/core';
import { languageOf } from '@ubipos/i18n';
import { and, asc, desc, eq, inArray, isNotNull, isNull, lt, lte, sql } from 'drizzle-orm';
import { formatter, summaryDocument } from '../../integrations/printing/documents.ts';
import { type App, countryOf, Ctx, today } from '../../kernel/app.ts';
import { translator } from '../../kernel/i18n.ts';
import { receiptPrinter } from '../billing/print.ts';
import { summarize } from '../cash/service.ts';
import { dayClosures } from '../cash/schema.ts';
import { products } from '../catalog/schema.ts';
import { kitchenTickets } from '../kitchen/schema.ts';
import { orderLines, orders } from '../orders/schema.ts';
import { reservations } from '../reservations/schema.ts';
import { documentMail } from './report.ts';
import { ruleRuns, rules } from './schema.ts';

type Row = typeof rules.$inferSelect;
type Vars = Record<string, string | number | null | undefined>;
export interface Fired {
  /** Aynı olay için kural bir kez çalışır. */
  ref?: string | null;
  vars?: Vars;
  /** Tutar eşiğiyle karşılaştırılan değer. */
  amount?: number;
  productIds?: string[];
  /** Cümle seçimi: aynı olayın farklı anlatımı. */
  say?: string;
}
const DAY = 86_400_000;
/** Bilgisayar geç açıldıysa günlük iş bu süre içinde yine yapılır. */
const LATE_MS = 6 * 3_600_000;

/** Denetim kaydı düşen her işlem bir olaydır; modüllerin kuralları bilmesi gerekmez. */
const FROM_AUDIT: Record<string, (d: Record<string, unknown>) => { trigger: RuleTrigger; amount?: number; vars: Vars } | null> = {
  'line.void': (d) => ({ trigger: 'line_voided', amount: d.amount as number, vars: { what: d.line as string, reason: d.reason as string } }),
  'order.cancel': (d) => ({ trigger: 'order_cancelled', vars: { reason: d.reason as string } }),
  'line.comp': (d) => ({ trigger: 'comp_given', amount: d.amount as number, vars: { what: d.line as string, reason: d.reason as string } }),
  'line.discount': (d) => (d.amount ? { trigger: 'discount_given', amount: d.amount as number, vars: { reason: d.reason as string } } : null),
  'order.discount': (d) => {
    const x = d.discount as { kind: string; bp?: number; amount?: number } | null;
    return x ? { trigger: 'discount_given', amount: x.amount ?? Number.MAX_SAFE_INTEGER, vars: { bp: x.bp ?? null, reason: d.reason as string } } : null;
  },
  'bill.refund': (d) => ({ trigger: 'bill_refunded', amount: Math.abs(d.total as number), vars: { bill: d.number as number, reason: d.reason as string } }),
  'drawer.open': () => ({ trigger: 'drawer_opened', vars: {} }),
  'cash.expense': (d) => ({ trigger: 'cash_out', amount: d.amount as number, vars: { reason: (d.note || d.category) as string } }),
  'cash.out': (d) => ({ trigger: 'cash_out', amount: d.amount as number, vars: { reason: d.note as string } }),
  'cash.close': (d) => (d.difference ? { trigger: 'cash_difference', amount: Math.abs(d.difference as number), vars: { signed: d.difference as number } } : null),
  'day.close': () => ({ trigger: 'day_closed', vars: {} }),
  'product.sold_out': (d) => ({ trigger: 'product_sold_out', vars: { what: d.name as string } }),
};

export class RuleService {
  readonly app: App;
  #cache: Row[] | null = null;
  #timer: NodeJS.Timeout | null = null;
  #busy = false;
  constructor(app: App) {
    this.app = app;
  }
  start(): void {
    this.#timer = setInterval(() => this.tick(), 15_000);
    this.#timer.unref();
  }
  stop(): void {
    if (this.#timer) clearInterval(this.#timer);
  }
  reload(): void {
    this.#cache = null;
  }
  #active(trigger: RuleTrigger): Row[] {
    this.#cache ??= this.app.db.select().from(rules).orderBy(asc(rules.sort)).all();
    return this.#cache.filter((r) => r.active && r.trigger === trigger);
  }
  view(): Omit<RulesView, 'roles' | 'printers'> {
    const { db } = this.app;
    const run = (r: typeof ruleRuns.$inferSelect): RuleRunView => ({ id: r.id, ruleId: r.ruleId, at: r.at, message: r.message, error: r.error });
    return {
      rules: db.select().from(rules).orderBy(asc(rules.sort), asc(rules.createdAt)).all().map((r): RuleView => {
        const last = db.select().from(ruleRuns).where(eq(ruleRuns.ruleId, r.id)).orderBy(desc(ruleRuns.at)).limit(1).get();
        return { id: r.id, trigger: r.trigger, action: r.action, active: r.active, when: r.when, how: r.how, last: last ? run(last) : null };
      }),
      runs: db.select().from(ruleRuns).orderBy(desc(ruleRuns.at)).limit(30).all().map(run), mailReady: this.app.mail.ready && this.app.settings.get('mail').to.length > 0,
    };
  }

  /** Saatli indirimler; hem düğmelerdeki fiyat hem eklenen satır bunu kullanır. */
  promos(): Promo[] {
    return this.#active('happy_hour').map((r) => ({ from: r.when.from ?? '00:00', to: r.when.to ?? '00:00', days: r.when.days, categoryIds: r.when.categoryIds, bp: r.how.bp ?? 0 }));
  }
  discountFor(categoryId: string, at: number): number {
    const list = this.promos();
    return list.length ? promoFor(list, categoryId, clockAt(at, countryOf(this.app).timeZone)) : 0;
  }

  /** `Ctx.audit` buradan geçer. */
  onAudit(ctx: Ctx, action: string, entity: string, entityId: string | null, details: Record<string, unknown> = {}): void {
    if (this.#busy) return;
    const hit = FROM_AUDIT[action]?.(details);
    if (!hit || !this.#active(hit.trigger).length) return;
    const o = entity === 'order' && entityId ? ctx.db.select({ table: orders.tableName, number: orders.number }).from(orders).where(eq(orders.id, entityId)).get() : undefined;
    this.fire(ctx, hit.trigger, { vars: { ...hit.vars, order: o?.number, table: o?.table }, ...(hit.amount === undefined ? {} : { amount: hit.amount }), ...(entity === 'day_closure' && entityId ? { ref: entityId } : {}) });
  }

  /** Kuralın işi, onu doğuran işlemle birlikte yazılır; kuraldaki hata satışı durdurmaz. */
  fire(ctx: Ctx, trigger: RuleTrigger, e: Fired = {}): void {
    if (this.#busy) return;
    for (const r of this.#active(trigger)) {
      if (e.amount !== undefined && e.amount < (r.when.amount ?? 0)) continue;
      this.#busy = true;
      try {
        ctx.tx(() => this.#perform(ctx, r, e));
      } catch (err) {
        this.app.log.error(err, `kural çalışmadı: ${trigger}`);
      } finally {
        this.#busy = false;
      }
    }
  }
  /** İstek dışında olan bir şey (yazıcı arızası, yedek hatası). */
  happened(trigger: RuleTrigger, e: Fired = {}): void {
    if (!this.app.sqlite.open || !this.#active(trigger).length) return;
    const ctx = new Ctx(this.app);
    ctx.run(() => this.fire(ctx, trigger, e));
  }
  /** Ayar ekranındaki "Dene": sonucu hemen söyler, kayıt bırakmaz. */
  tryOut(ctx: Ctx, rule: Rule): string | null {
    if (!TRYABLE.includes(rule.action)) return null;
    return this.#act(ctx, rule, { vars: { what: '…', table: '4', name: '…', at: '20:00', guests: 2, bill: 1 }, amount: 10_000, ref: null }, `try:${newId()}`).error;
  }
  message(r: Pick<Rule, 'trigger' | 'when' | 'how'>, e: Fired, who?: string): string {
    if (r.how.text) return r.how.text;
    const f = formatter(this.app);
    const t = translator(f.lang, 'rules');
    const money = (v: number) => formatMoney(v, countryOf(this.app).currency, languageOf(f.lang).locale);
    const v = e.vars ?? {};
    const place = v.table ? t('say.table', { table: v.table }) : v.order ? t('say.order', { number: v.order }) : '';
    const parts = [
      place, who, t(`say.${e.say ?? r.trigger}`, { ...v, minutes: r.when.minutes ?? 0 } as Record<string, string | number>),
      typeof v.signed === 'number' ? money(v.signed) : v.bp ? t('say.percent', { rate: f.rate(Number(v.bp)) }) : e.amount !== undefined && e.amount < Number.MAX_SAFE_INTEGER ? money(e.amount) : '', v.reason ? `(${v.reason})` : '',
    ];
    return parts.filter(Boolean).join(' · ').replace(' · (', ' (');
  }
  #perform(ctx: Ctx, r: Row, e: Fired): void {
    const id = newId();
    // Kayıt önce yazılır: aynı fiş veya hesap için kural ikinci kez çalışmaz.
    if (!ctx.db.insert(ruleRuns).values({ id, ruleId: r.id, ref: e.ref ?? id, at: ctx.now, message: '' }).onConflictDoNothing().returning({ id: ruleRuns.id }).get()) return;
    ctx.db.update(ruleRuns).set(this.#act(ctx, r, e, id)).where(eq(ruleRuns.id, id)).run();
    ctx.emit('rules');
  }
  #act(ctx: Ctx, r: Rule & { id?: string }, e: Fired, runId: string): { message: string; error: string | null } {
    const venue = this.app.settings.get('venue');
    const t = translator(venue.language, 'rules');
    const message = this.message(r, e, ctx.user?.name);
    const title = t(`title.${r.trigger}`);
    const done = (error: string | null = null, text = message) => ({ message: text, error });
    switch (r.action) {
      case 'notify':
        ctx.emit('rules', undefined, { type: 'rule_alert', data: { title, body: message }, to: r.how.roleIds });
        ctx.after(() => this.app.push.notify({ roleIds: r.how.roleIds }, { title, body: message, tag: `rule:${r.id ?? ''}` }));
        return done();
      case 'email':
        return done(this.app.mail.enqueue(ctx, { to: r.how.emails, subject: `${venue.name}: ${title}`, text: message }) ? null : 'MAIL_NOT_READY');
      case 'print': {
        const printerId = r.how.printerId ?? receiptPrinter(ctx);
        if (!printerId) return done('NO_PRINTER');
        const f = formatter(this.app);
        this.app.printing.enqueue(ctx, {
          printerId, kind: 'note', dedupeKey: `rule:${runId}`,
          document: { title, lang: f.lang, buzz: true, blocks: [{ t: 'banner', v: title }, { t: 'text', v: message, size: 'lg', bold: true }, { t: 'gap' }, { t: 'text', v: f.dateTime(ctx.now) }, { t: 'text', v: f.t('notFiscal'), size: 'sm', align: 'center' }] },
        });
        return done();
      }
      case 'report':
        return done(this.#report(ctx, r, r.trigger === 'day_closed' ? (e.ref ?? null) : null), t('say.report'));
      case 'sold_out': {
        const off = e.productIds?.length ? ctx.db.update(products).set({ soldOut: true }).where(and(inArray(products.id, e.productIds), eq(products.soldOut, false))).returning({ id: products.id, name: products.name }).all() : [];
        for (const p of off) {
          ctx.audit('product.sold_out', 'product', p.id, { name: p.name });
          ctx.emit('catalog', p.id);
        }
        return done(null, t('say.sold_out', { what: off.map((p) => p.name).join(', ') || '-' }));
      }
      case 'reset_sold_out': {
        const back = ctx.db.update(products).set({ soldOut: false }).where(eq(products.soldOut, true)).returning({ id: products.id, name: products.name }).all();
        for (const p of back) ctx.audit('product.available', 'product', p.id, { name: p.name });
        if (back.length) ctx.emit('catalog');
        return done(null, t('say.reset', { count: back.length }));
      }
      case 'discount':
        return done();
    }
  }
  /** Gün özeti: kapanan günün kaydı, yoksa o ana kadarki satışlar. */
  #report(ctx: Ctx, r: Rule, closureId: string | null): string | null {
    const known = closureId ? ctx.db.select().from(dayClosures).where(eq(dayClosures.id, closureId)).get() : undefined;
    const last = known ?? ctx.db.select().from(dayClosures).orderBy(desc(dayClosures.zNumber)).limit(1).get();
    const from = known?.fromAt ?? last?.toAt ?? 0;
    const summary: DaySummary = known?.summary ?? summarize(ctx, { from, to: ctx.now, training: this.app.fiscal.training });
    const f = formatter(this.app);
    const doc = summaryDocument(this.app, f, { title: known ? 'z' : 'interim', zNumber: known?.zNumber ?? null, from: from || ctx.now, to: known?.toAt ?? ctx.now, summary, training: known?.training ?? this.app.fiscal.training, by: ctx.user?.name ?? null });
    const { text, html } = documentMail(doc);
    return this.app.mail.enqueue(ctx, { to: r.how.emails, subject: `${this.app.settings.get('venue').name}: ${doc.title} · ${known?.businessDate ?? today(this.app, ctx.now)}`, text, html }) ? null : 'MAIL_NOT_READY';
  }

  /** Zamana bağlı olaylar. */
  tick(now = Date.now()): void {
    if (!this.app.sqlite.open || !this.app.settings.get('setupDone')) return;
    try {
      const ctx = new Ctx(this.app, null, null, now);
      ctx.run(() => this.#tick(ctx));
    } catch (e) {
      this.app.log.error(e, 'kural zamanlayıcısı');
    }
  }
  #tick(ctx: Ctx): void {
    const { db } = this.app;
    const { now } = ctx;
    const once = (r: Row, e: Fired & { ref: string }) => {
      if (db.select({ id: ruleRuns.id }).from(ruleRuns).where(and(eq(ruleRuns.ruleId, r.id), eq(ruleRuns.ref, e.ref))).get()) return;
      this.#busy = true;
      try {
        ctx.tx(() => this.#perform(ctx, r, e));
      } catch (err) {
        this.app.log.error(err, `kural çalışmadı: ${r.trigger}`);
      } finally {
        this.#busy = false;
      }
    };
    const before = (r: Row) => now - (r.when.minutes ?? 0) * 60_000;
    for (const r of this.#active('ticket_late')) {
      for (const t of db.select().from(kitchenTickets).where(and(inArray(kitchenTickets.status, ['new', 'preparing']), eq(kitchenTickets.kind, 'order'), lte(sql`coalesce(${kitchenTickets.firedAt}, ${kitchenTickets.createdAt})`, before(r)), sql`${kitchenTickets.createdAt} > ${now - DAY}`)).all()) {
        once(r, { ref: t.id, vars: { table: t.title.startsWith('#') ? null : t.title, order: t.title.replace('#', ''), what: t.items.map((i) => i.name).slice(0, 3).join(', ') } });
      }
    }
    for (const r of this.#active('bill_waiting')) {
      for (const o of db.select().from(orders).where(and(eq(orders.status, 'open'), isNotNull(orders.billRequestedAt), lte(orders.billRequestedAt, before(r)))).all()) once(r, { ref: `${o.id}:${o.billRequestedAt}`, vars: { table: o.tableName, order: o.number } });
    }
    for (const r of this.#active('table_idle')) {
      const last = sql<number>`coalesce((select max(order_lines.created_at) from ${orderLines} where order_lines.order_id = orders.id), orders.opened_at)`;
      for (const o of db.select({ id: orders.id, table: orders.tableName, number: orders.number, last }).from(orders).where(and(eq(orders.status, 'open'), isNotNull(orders.tableId), isNull(orders.billRequestedAt), lte(last, before(r)))).all()) once(r, { ref: `${o.id}:${o.last}`, vars: { table: o.table, order: o.number } });
    }
    for (const r of this.#active('reservation_soon')) {
      for (const x of db.select().from(reservations).where(and(inArray(reservations.status, ['requested', 'confirmed']), lte(reservations.startAt, now + (r.when.minutes ?? 0) * 60_000), sql`${reservations.startAt} > ${now}`)).all()) once(r, { ref: `${x.id}:${x.startAt}`, vars: { name: x.name, guests: x.guests, at: formatter(this.app).time(x.startAt) } });
    }
    const at = clockAt(now, countryOf(this.app).timeZone);
    for (const r of this.#active('time')) {
      const passed = at.minutes - toMinutes(r.when.at ?? '00:00');
      if (passed < 0 || passed * 60_000 > LATE_MS || (r.when.days.length && !r.when.days.includes(at.day))) continue;
      // Saati geçtikten sonra yazılan kural ilk kez ertesi gün çalışır.
      if (r.updatedAt > now - passed * 60_000) continue;
      once(r, { ref: at.date });
    }
  }
  cleanup(before: number): void {
    this.app.db.delete(ruleRuns).where(lt(ruleRuns.at, before)).run();
  }
}
