import type { GuestOrderLine, GuestOrderStatus, GuestOrderView, GuestTable, zGuestOrder } from '@ubipos/contracts';
import { newId, sum } from '@ubipos/core';
import { and, asc, desc, eq, gte, isNull, sql } from 'drizzle-orm';
import type { z } from 'zod';
import type { App, Ctx } from '../../kernel/app.ts';
import { AppError, conflict, must } from '../../kernel/errors.ts';
import { portions } from '../catalog/schema.ts';
import { tables } from '../floor/schema.ts';
import { addLines, openOrder, openOrderAt, resolveLine, rootTable, sendLines, touch } from '../orders/service.ts';
import { orders } from '../orders/schema.ts';
import type { MenuCache } from './menu.ts';
import { qrMenu } from './menu.ts';
import { guestOrders, serviceCalls } from './schema.ts';

type GuestOrderRow = typeof guestOrders.$inferSelect;
type TableRow = typeof tables.$inferSelect;
/** Misafir kendi siparişini bu süre boyunca görür. */
const VISIT_MS = 4 * 3_600_000;
export const CALL_WAIT_MS = 30_000;
/** Bir masadan onay bekleyebilecek ve 10 dakikada gelebilecek en çok sipariş. */
const MAX_PENDING = 5;
const MAX_BURST = 12;

export function tableByToken(app: App, token: string): TableRow {
  const t = token.length >= 6 ? app.db.select().from(tables).where(and(eq(tables.qrToken, token), isNull(tables.archivedAt))).get() : undefined;
  if (!t) throw new AppError('TABLE_CODE_INVALID', 404);
  return t;
}
const lineTotal = (l: Pick<GuestOrderLine, 'unitPrice' | 'qty'>) => l.unitPrice * l.qty;

/** Seçenekleri sayar: aynı seçenek iki kez geldiyse iki adettir. */
const countMods = (ids: string[]) => [...Map.groupBy(ids, (x) => x)].map(([id, list]) => ({ id, qty: list.length }));

/** Güncel ad ve fiyatla satır; tutarı misafirin telefonu değil sunucu belirler. */
function price(ctx: Ctx, l: Pick<GuestOrderLine, 'productId' | 'portionId' | 'modifierIds'>): Pick<GuestOrderLine, 'name' | 'portionName' | 'modifiers' | 'unitPrice'> {
  const r = resolveLine(ctx, { productId: l.productId, portionId: l.portionId, modifiers: countMods(l.modifierIds) }, 'dine_in');
  const many = (ctx.db.select({ n: sql<number>`count(*)` }).from(portions).where(and(eq(portions.productId, r.product.id), isNull(portions.archivedAt))).get()?.n ?? 1) > 1;
  return {
    name: r.product.name, portionName: many ? r.portion.name : null, modifiers: r.modifiers.map((m) => ({ id: m.id, name: m.qty > 1 ? `${m.qty}× ${m.name}` : m.name, price: m.price * m.qty })),
    unitPrice: r.unitPrice + sum(r.modifiers.map((m) => m.price * m.qty)),
  };
}

export function submitOrder(ctx: Ctx, menu: MenuCache, guest: string, input: z.output<typeof zGuestOrder>): GuestOrderRow {
  const s = qrMenu(ctx.app);
  const t = tableByToken(ctx.app, input.token);
  // Aynı sepet iki kez geldiyse (çift dokunuş, kopan bağlantı) ilk sipariş geçerlidir.
  const again = ctx.db.select().from(guestOrders).where(eq(guestOrders.id, input.id)).get();
  if (again) {
    if (again.guestToken !== guest) throw conflict('COMMAND_REUSED');
    return again;
  }
  if (!s.ordering) throw new AppError('GUEST_ORDERING_OFF', 403);
  const recent = ctx.db.select({ status: guestOrders.status }).from(guestOrders).where(and(eq(guestOrders.tableId, t.id), gte(guestOrders.createdAt, ctx.now - 600_000))).all();
  const waiting = ctx.db.select({ n: sql<number>`count(*)` }).from(guestOrders).where(and(eq(guestOrders.tableId, t.id), eq(guestOrders.status, 'pending'))).get()?.n ?? 0;
  if (waiting >= MAX_PENDING || recent.length >= MAX_BURST) throw new AppError('GUEST_TOO_MANY_ORDERS', 429);
  const lines = input.lines.map((l): GuestOrderLine => {
    const x = menu.product(l.productId);
    if (!x || x.state === 'gone') throw conflict('GUEST_PRODUCT_GONE', { product: x?.p.name ?? '', productId: l.productId });
    if (x.state === 'sold_out') throw conflict('SOLD_OUT', { product: x.p.name, productId: l.productId });
    return { ...l, id: newId(), ...price(ctx, l) };
  });
  const total = sum(lines.map(lineTotal));
  if (s.showPrices && input.total !== null && input.total !== total) throw conflict('GUEST_PRICE_CHANGED', { total });
  const row = ctx.db.insert(guestOrders).values({ id: input.id, tableId: t.id, guestToken: guest, lines, note: input.note, createdAt: ctx.now }).returning().get();
  ctx.audit('guest_order.submit', 'guest_order', row.id, { table: t.name, total, lines: lines.length });
  ctx.emit('guest', row.id, { type: 'guest_order', data: { table: t.name, auto: s.autoSend } });
  ctx.emit('floor');
  return s.autoSend ? acceptOrder(ctx, row.id, []) : row;
}

function pendingRow(ctx: Ctx, id: string): GuestOrderRow {
  return must(ctx.db.select().from(guestOrders).where(eq(guestOrders.id, id)).get(), 'guest_order');
}

/** Onay: masanın adisyonuna ekler (yoksa açar) ve mutfağa gönderir. Fiyat, onay anındaki menü fiyatıdır. */
export function acceptOrder(ctx: Ctx, id: string, exclude: string[]): GuestOrderRow {
  const g = pendingRow(ctx, id);
  // İki garson aynı anda onaylarsa sipariş bir kez girer.
  if (g.status === 'accepted') return g;
  if (g.status === 'rejected') throw conflict('GUEST_ORDER_DECIDED');
  const lines = g.lines.map((l): GuestOrderLine => (exclude.includes(l.id) ? { ...l, removed: true } : { ...l, ...price(ctx, l) }));
  const keep = lines.filter((l) => !l.removed);
  if (!keep.length) throw conflict('GUEST_ORDER_EMPTY');
  const t = rootTable(ctx, g.tableId);
  const o = openOrder(ctx, { id: newId(), type: 'dine_in', tableId: t.id, guests: 0, note: '' }, 'guest');
  addLines(ctx, o, keep.map((l) => ({ id: l.id, productId: l.productId, portionId: l.portionId, qty: l.qty * 1000, modifiers: countMods(l.modifierIds), note: l.note })), { merge: false });
  if (g.note) touch(ctx, o, { note: [o.note, g.note].filter(Boolean).join(' · ').slice(0, 1000) });
  sendLines(ctx, { ...o, note: g.note || o.note }, { lineIds: keep.map((l) => l.id), hold: false });
  const row = ctx.db.update(guestOrders).set({ status: 'accepted', lines, orderId: o.id, decidedAt: ctx.now, decidedBy: ctx.user?.id ?? null }).where(eq(guestOrders.id, id)).returning().get();
  ctx.audit('guest_order.accept', 'guest_order', id, { table: t.name, number: o.number, total: sum(keep.map(lineTotal)), ...(exclude.length ? { removed: lines.filter((l) => l.removed).map((l) => l.name) } : {}) });
  ctx.emit('guest', id);
  return row;
}

export function rejectOrder(ctx: Ctx, id: string, reason: string): void {
  const g = pendingRow(ctx, id);
  if (g.status === 'rejected') return;
  if (g.status === 'accepted') throw conflict('GUEST_ORDER_DECIDED');
  ctx.db.update(guestOrders).set({ status: 'rejected', rejectReason: reason, decidedAt: ctx.now, decidedBy: ctx.user?.id ?? null }).where(eq(guestOrders.id, id)).run();
  ctx.audit('guest_order.reject', 'guest_order', id, { reason });
  ctx.emit('guest', id);
  ctx.emit('floor');
}

export function pendingOrders(ctx: Ctx, menu: MenuCache): GuestOrderView[] {
  const rows = ctx.db.select({ g: guestOrders, table: tables.name }).from(guestOrders).innerJoin(tables, eq(tables.id, guestOrders.tableId)).where(eq(guestOrders.status, 'pending')).orderBy(asc(guestOrders.createdAt)).all();
  return rows.map(({ g, table }) => {
    const lines = g.lines.map((l): GuestOrderView['lines'][number] => {
      let now: Pick<GuestOrderLine, 'name' | 'portionName' | 'modifiers' | 'unitPrice'> = l;
      let problem: 'sold_out' | 'gone' | null = null;
      try {
        now = price(ctx, l);
      } catch (e) {
        if (!(e instanceof AppError)) throw e;
        problem = menu.product(l.productId)?.p.soldOut ? 'sold_out' : 'gone';
      }
      const total = now.unitPrice * l.qty;
      return { id: l.id, name: now.name, portionName: now.portionName, modifiers: now.modifiers.map((m) => m.name), note: l.note, qty: l.qty, total, was: total === lineTotal(l) ? null : lineTotal(l), problem };
    });
    return { id: g.id, table: { id: g.tableId, name: table }, createdAt: g.createdAt, note: g.note, total: sum(lines.filter((l) => !l.problem).map((l) => l.total)), lines };
  });
}

/** Masadan çağrı. Aynı istek 30 saniye içinde yinelenmez; "hesap" adisyonu da işaretler. */
export function callStaff(ctx: Ctx, token: string, kind: 'waiter' | 'bill'): void {
  const s = qrMenu(ctx.app);
  const t = tableByToken(ctx.app, token);
  if (!(kind === 'bill' ? s.billRequests : s.calls)) throw new AppError('GUEST_CALLS_OFF', 403);
  const last = ctx.db.select({ at: serviceCalls.createdAt }).from(serviceCalls).where(and(eq(serviceCalls.tableId, t.id), eq(serviceCalls.kind, kind))).orderBy(desc(serviceCalls.createdAt)).get();
  if (last && ctx.now - last.at < CALL_WAIT_MS) throw new AppError('GUEST_CALL_WAIT', 429, { params: { seconds: Math.ceil((CALL_WAIT_MS - (ctx.now - last.at)) / 1000) } });
  ctx.db.insert(serviceCalls).values({ id: newId(), tableId: t.id, kind, createdAt: ctx.now }).run();
  const o = openOrderAt(ctx, rootTable(ctx, t.id).id);
  if (kind === 'bill') {
    if (o && !o.billRequestedAt) touch(ctx, o, { billRequestedAt: ctx.now });
  }
  ctx.emit('guest', undefined, { type: 'guest_call', data: { kind, table: t.name, waiterId: o?.waiterId ?? null } });
  ctx.emit('floor');
}
export function answerCalls(ctx: Ctx, tableId: string): void {
  must(ctx.db.select({ id: tables.id }).from(tables).where(eq(tables.id, tableId)).get(), 'table');
  const n = ctx.db.update(serviceCalls).set({ answeredAt: ctx.now, answeredBy: ctx.user?.id ?? null }).where(and(eq(serviceCalls.tableId, tableId), isNull(serviceCalls.answeredAt))).run().changes;
  if (!n) return;
  ctx.audit('guest_call.answer', 'table', tableId, { calls: n });
  ctx.emit('guest');
  ctx.emit('floor');
}

export function orderStatus(app: App, g: GuestOrderRow): GuestOrderStatus {
  const keep = g.lines.filter((l) => !l.removed);
  return {
    id: g.id, status: g.status, createdAt: g.createdAt, reason: g.rejectReason, total: qrMenu(app).showPrices ? sum(keep.map(lineTotal)) : null,
    lines: g.lines.map((l) => ({ productId: l.productId, portionId: l.portionId, name: l.name, portionName: l.portionName, qty: l.qty, removed: !!l.removed })),
  };
}
export function guestTable(app: App, token: string, guest: string | null, now = Date.now()): GuestTable {
  const s = qrMenu(app);
  const t = tableByToken(app, token);
  const receipt = app.settings.get('receipt');
  const wifi = s.wifiName ? { name: s.wifiName, password: s.wifiPassword } : { name: receipt.wifiName, password: receipt.wifiPassword };
  // Hesabı kapanan ziyaretin siparişleri artık görünmez.
  const mine = guest ? app.db.select({ g: guestOrders, order: orders.status }).from(guestOrders).leftJoin(orders, eq(orders.id, guestOrders.orderId))
    .where(and(eq(guestOrders.guestToken, guest), eq(guestOrders.tableId, t.id), gte(guestOrders.createdAt, now - VISIT_MS))).orderBy(desc(guestOrders.createdAt)).limit(20).all().filter((x) => x.order !== 'closed' && x.order !== 'cancelled') : [];
  const calls = app.db.select().from(serviceCalls).where(and(eq(serviceCalls.tableId, t.id), gte(serviceCalls.createdAt, now - 3_600_000))).orderBy(desc(serviceCalls.createdAt)).all();
  return {
    name: t.name, now, ordering: s.ordering, calls: s.calls, billRequests: s.billRequests, wifi: s.showWifi && wifi.name ? wifi : null, orders: mine.map((x) => orderStatus(app, x.g)),
    requests: (['waiter', 'bill'] as const).flatMap((kind) => {
      const c = calls.find((x) => x.kind === kind);
      // Cevaplanan çağrı kısa süre "ilgilenildi" görünür, sonra düğme eski hâline döner.
      return c && (!c.answeredAt || now - c.answeredAt < 120_000) ? [{ kind, at: c.createdAt, answered: !!c.answeredAt }] : [];
    }),
  };
}
