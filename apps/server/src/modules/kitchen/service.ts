import type { TicketItem } from '@ubipos/contracts';
import { canMoveTicket, newId, type TicketStatus } from '@ubipos/core';
import { and, asc, desc, eq, inArray, isNull, or } from 'drizzle-orm';
import type { Ctx } from '../../kernel/app.ts';
import { conflict, must } from '../../kernel/errors.ts';
import { formatter, kitchenDocument, lookOf } from '../../integrations/printing/documents.ts';
import { users } from '../auth/schema.ts';
import { stations } from '../catalog/schema.ts';
import { orderLines, orders } from '../orders/schema.ts';
import { deliveries } from '../delivery/schema.ts';
import type { LineRow, OrderRow } from '../orders/totals.ts';
import { kitchenTickets } from './schema.ts';

export type Ticket = typeof kitchenTickets.$inferSelect;

export const ticketItem = (l: LineRow, qty = l.qty - l.voidedQty): TicketItem => ({
  lineId: l.id, name: l.name, portion: l.portionName, qty, modifiers: l.modifiers.map((m) => (m.qty > 1 ? `${m.qty}× ${m.name}` : m.name)), note: l.note,
});

export function orderTitle(ctx: Ctx, o: OrderRow): { title: string; subtitle: string } {
  if (o.tableName) return { title: o.tableName, subtitle: '' };
  const f = formatter(ctx.app);
  const d = ctx.db.select({ name: deliveries.customerName, platform: deliveries.platform }).from(deliveries).where(eq(deliveries.orderId, o.id)).get();
  return { title: `#${o.number}`, subtitle: [f.t(`type.${o.type}`), d?.platform, d?.name].filter(Boolean).join(' · ') };
}

/** Fişi istasyonun yazıcısına gönderir. Ekran ve yazıcı aynı fişten beslenir. */
export function printTicket(ctx: Ctx, o: OrderRow, t: Ticket, isCopy = false): void {
  const station = ctx.db.select().from(stations).where(eq(stations.id, t.stationId)).get();
  if (!station?.printerId) return;
  const waiter = o.waiterId ? ctx.db.select({ name: users.name }).from(users).where(eq(users.id, o.waiterId)).get()?.name : null;
  ctx.app.printing.enqueue(ctx, {
    printerId: station.printerId, kind: 'kitchen', orderId: o.id, isCopy, dedupeKey: isCopy ? `ticket:${t.id}:${newId()}` : `ticket:${t.id}`,
    document: kitchenDocument(formatter(ctx.app), {
      kind: t.kind, title: t.title, subtitle: t.subtitle, station: station.name, number: o.number, ticket: t.number, type: o.type,
      course: ctx.app.settings.get('orders').courses && t.course > 1 ? t.course : null, held: t.status === 'held', guests: o.guests, waiter: waiter ?? null, note: o.note, at: t.firedAt ?? t.createdAt, items: t.items,
    }, lookOf(ctx.app, 'kitchen').sections),
  });
}

export function createTicket(ctx: Ctx, o: OrderRow, input: { stationId: string; kind: Ticket['kind']; course: number; items: TicketItem[]; held?: boolean; subtitle?: string }): Ticket {
  const { title, subtitle } = orderTitle(ctx, o);
  const held = input.held ?? false;
  const t = ctx.db.insert(kitchenTickets).values({
    id: newId(), number: ctx.next(`ticket:${ctx.businessDate}`), businessDate: ctx.businessDate, orderId: o.id, stationId: input.stationId, kind: input.kind, course: input.course,
    status: held ? 'held' : 'new', title, subtitle: input.subtitle ?? subtitle, items: input.items, createdBy: ctx.user?.id ?? null, createdAt: ctx.now, firedAt: held ? null : ctx.now,
  }).returning().get();
  if (!held) printTicket(ctx, o, t);
  ctx.emit('kitchen', undefined, { type: held ? 'ticket_held' : 'ticket_new', data: { stationId: t.stationId, kind: t.kind } });
  return t;
}

/** Fişin durumunu satırlara yansıtır; bölünen satırlar da aynı durumu alır. */
export function syncLines(ctx: Ctx, t: Ticket, status: TicketStatus): void {
  if (t.kind !== 'order') return;
  const ids = t.items.map((i) => i.lineId);
  if (ids.length) ctx.db.update(orderLines).set({ kitchen: status }).where(or(inArray(orderLines.id, ids), inArray(orderLines.splitFromId, ids))).run();
}

export function moveTicket(ctx: Ctx, id: string, to: TicketStatus): Ticket {
  const t = must(ctx.db.select().from(kitchenTickets).where(eq(kitchenTickets.id, id)).get(), 'ticket');
  if (t.status === to) return t;
  if (t.kind !== 'order') {
    // İptal ve taşıma bildirimleri yalnızca "gördüm" ile kapanır.
    if (to !== 'served') throw conflict('BAD_TRANSITION');
  } else if (!canMoveTicket(t.status, to)) throw conflict('BAD_TRANSITION');
  const next = ctx.db.update(kitchenTickets).set({
    status: to, ...(to === 'new' && !t.firedAt ? { firedAt: ctx.now } : {}), ...(to === 'ready' ? { readyAt: ctx.now } : {}), ...(to === 'served' ? { servedAt: ctx.now } : {}),
    ...(to === 'preparing' || to === 'new' ? { readyAt: null } : {}),
  }).where(eq(kitchenTickets.id, id)).returning().get();
  syncLines(ctx, next, to);
  ctx.emit('kitchen');
  ctx.emit('orders', t.orderId);
  ctx.emit('floor');
  if (to === 'ready' && t.kind === 'order') {
    const o = ctx.db.select().from(orders).where(eq(orders.id, t.orderId)).get();
    const station = ctx.db.select({ name: stations.name }).from(stations).where(eq(stations.id, t.stationId)).get();
    const data = { ticketId: t.id, orderId: t.orderId, title: t.title, station: station?.name ?? '', waiterId: o?.waiterId ?? null };
    ctx.emit('kitchen', undefined, { type: 'ticket_ready', data });
    if (o && (o.type === 'delivery' || o.type === 'takeaway')) {
      const waiting = ctx.db.select({ id: kitchenTickets.id }).from(kitchenTickets).where(and(eq(kitchenTickets.orderId, o.id), inArray(kitchenTickets.status, ['held', 'new', 'preparing']), eq(kitchenTickets.kind, 'order'))).get();
      if (!waiting) ctx.db.update(deliveries).set({ status: 'ready' }).where(and(eq(deliveries.orderId, o.id), inArray(deliveries.status, ['new', 'preparing']))).run();
      ctx.emit('delivery', o.id);
    }
  }
  if (to === 'preparing') ctx.db.update(deliveries).set({ status: 'preparing' }).where(and(eq(deliveries.orderId, t.orderId), eq(deliveries.status, 'new'))).run();
  return next;
}

export function fireHeld(ctx: Ctx, o: OrderRow, course?: number): number {
  const held = ctx.db.select().from(kitchenTickets).where(and(eq(kitchenTickets.orderId, o.id), eq(kitchenTickets.status, 'held'), ...(course ? [eq(kitchenTickets.course, course)] : []))).orderBy(asc(kitchenTickets.course)).all();
  for (const t of held) {
    const next = ctx.db.update(kitchenTickets).set({ status: 'new', firedAt: ctx.now }).where(eq(kitchenTickets.id, t.id)).returning().get();
    const ids = t.items.map((i) => i.lineId);
    ctx.db.update(orderLines).set({ status: 'sent', kitchen: 'new', sentAt: ctx.now }).where(inArray(orderLines.id, ids)).run();
    printTicket(ctx, o, next);
    ctx.emit('kitchen', undefined, { type: 'ticket_new', data: { stationId: t.stationId, kind: t.kind } });
  }
  return held.length;
}

/** İptal edilen miktarı fişte işaretler; hazırlanmaya başlandıysa mutfağa iptal fişi çıkar. */
export function voidOnTicket(ctx: Ctx, o: OrderRow, line: LineRow, qty: number, reason: string): void {
  const source = line.splitFromId ?? line.id;
  const list = ctx.db.select().from(kitchenTickets).where(and(inArray(kitchenTickets.orderId, [o.id, ...(line.originOrderId ? [line.originOrderId] : [])]), eq(kitchenTickets.kind, 'order'))).orderBy(desc(kitchenTickets.createdAt)).all();
  const t = list.find((x) => x.items.some((i) => i.lineId === line.id)) ?? list.find((x) => x.items.some((i) => i.lineId === source));
  if (!t) return;
  const items = t.items.map((i) => (i.lineId === line.id || i.lineId === source ? { ...i, voided: Math.min(i.qty, (i.voided ?? 0) + qty) } : i));
  const gone = items.every((i) => (i.voided ?? 0) >= i.qty);
  const status = gone && t.status !== 'served' ? 'cancelled' : t.status;
  ctx.db.update(kitchenTickets).set({ items, status }).where(eq(kitchenTickets.id, t.id)).run();
  if (t.status !== 'held' && t.status !== 'served' && t.status !== 'cancelled') {
    createTicket(ctx, o, { stationId: t.stationId, kind: 'void', course: t.course, items: [{ ...ticketItem(line, qty), note: reason }] });
  }
  ctx.emit('kitchen');
}

export function kitchenView(ctx: Ctx, stationId?: string) {
  const where = [inArray(kitchenTickets.status, ['held', 'new', 'preparing', 'ready']), ...(stationId ? [eq(kitchenTickets.stationId, stationId)] : [])];
  const active = ctx.db.select({ t: kitchenTickets, o: { number: orders.number, type: orders.type, guests: orders.guests, note: orders.note, waiter: users.name } }).from(kitchenTickets)
    .innerJoin(orders, eq(orders.id, kitchenTickets.orderId)).leftJoin(users, eq(users.id, orders.waiterId)).where(and(...where)).orderBy(asc(kitchenTickets.createdAt)).all();
  const recent = ctx.db.select({ t: kitchenTickets, o: { number: orders.number, type: orders.type, guests: orders.guests, note: orders.note, waiter: users.name } }).from(kitchenTickets)
    .innerJoin(orders, eq(orders.id, kitchenTickets.orderId)).leftJoin(users, eq(users.id, orders.waiterId))
    .where(and(eq(kitchenTickets.status, 'served'), eq(kitchenTickets.kind, 'order'), eq(kitchenTickets.businessDate, ctx.businessDate), ...(stationId ? [eq(kitchenTickets.stationId, stationId)] : []))).orderBy(desc(kitchenTickets.servedAt)).limit(30).all();
  const flat = (x: (typeof active)[number]) => ({ ...x.t, order: x.o });
  return {
    now: ctx.now, stations: ctx.db.select().from(stations).where(and(isNull(stations.archivedAt), eq(stations.showOnScreen, true))).orderBy(asc(stations.sort)).all(),
    tickets: active.map(flat), recent: recent.map(flat),
  };
}
export type KitchenView = ReturnType<typeof kitchenView>;
