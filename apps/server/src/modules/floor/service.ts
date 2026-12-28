import type { FloorView, TableView } from '@ubipos/contracts';
import type { TableState } from '@ubipos/core';
import { and, asc, eq, gte, inArray, isNull, lte } from 'drizzle-orm';
import type { App } from '../../kernel/app.ts';
import { LiveView } from '../../kernel/live-view.ts';
import { users } from '../auth/schema.ts';
import { bills } from '../billing/schema.ts';
import { guestOrders, serviceCalls } from '../guest/schema.ts';
import { kitchenTickets } from '../kitchen/schema.ts';
import { orderLines, orders } from '../orders/schema.ts';
import { dueTotals } from '../orders/totals.ts';
import { reservations, reservationTables } from '../reservations/schema.ts';
import { areas, decor, tables } from './schema.ts';

/** Rezervasyonu bu kadar yaklaşan masa "ayrılmış" görünür. */
const RESERVED_AHEAD_MS = 2 * 3_600_000;

/** Masa planını etkileyen her şey: sipariş, ödeme, mutfak, rezervasyon, misafir çağrısı, garson adı. */
export const floorLive = (app: App) => new LiveView<FloorView>(app, ['floor', 'orders', 'billing', 'kitchen', 'reservations', 'guest', 'users'], 15_000, () => floorView(app));

export function floorView(app: App, now = Date.now()): FloorView {
  const { db } = app;
  const open = db.select().from(orders).where(and(eq(orders.status, 'open'), eq(orders.type, 'dine_in'))).all();
  const ids = open.map((o) => o.id);
  const lines = ids.length ? Map.groupBy(db.select().from(orderLines).where(inArray(orderLines.orderId, ids)).all(), (l) => l.orderId) : new Map<string, (typeof orderLines.$inferSelect)[]>();
  const partial = ids.length ? db.select().from(bills).where(and(inArray(bills.orderId, ids), eq(bills.status, 'open'))).all() : [];
  const ready = ids.length ? db.select({ orderId: kitchenTickets.orderId }).from(kitchenTickets).where(and(inArray(kitchenTickets.orderId, ids), eq(kitchenTickets.status, 'ready'))).all() : [];
  const names = new Map(db.select({ id: users.id, name: users.name }).from(users).all().map((u) => [u.id, u.name]));
  const calls = db.select().from(serviceCalls).where(isNull(serviceCalls.answeredAt)).all();
  const guest = db.select({ tableId: guestOrders.tableId }).from(guestOrders).where(eq(guestOrders.status, 'pending')).all();
  const soon = db.select({ r: reservations, tableId: reservationTables.tableId }).from(reservationTables).innerJoin(reservations, eq(reservations.id, reservationTables.reservationId))
    .where(and(inArray(reservations.status, ['requested', 'confirmed']), lte(reservations.startAt, now + RESERVED_AHEAD_MS), gte(reservations.endAt, now))).orderBy(asc(reservations.startAt)).all();
  const byTable = new Map(open.map((o) => [o.tableId, o]));

  const views = db.select().from(tables).where(isNull(tables.archivedAt)).all().map((t): TableView => {
    const o = byTable.get(t.id);
    const res = soon.find((s) => s.tableId === t.id)?.r;
    const myCalls = calls.filter((c) => c.tableId === t.id).map((c) => c.kind);
    const pendingGuestOrders = guest.filter((g) => g.tableId === t.id).length;
    let state: TableState = 'free';
    let order: TableView['order'] = null;
    if (o) {
      const ls = lines.get(o.id) ?? [];
      const readyCount = ready.filter((r) => r.orderId === o.id).length;
      const paid = partial.filter((b) => b.orderId === o.id).reduce((a, b) => a + b.paid, 0);
      const sent = ls.reduce<number | null>((a, l) => (l.sentAt && l.sentAt > (a ?? 0) ? l.sentAt : a), null);
      order = {
        id: o.id, number: o.number, total: dueTotals(o, ls).total - paid, openedAt: o.openedAt, lastSentAt: sent, guests: o.guests, waiterId: o.waiterId,
        waiterName: (o.waiterId && names.get(o.waiterId)) || null, hasDraft: ls.some((l) => l.status === 'draft'), readyCount,
      };
      state = readyCount ? 'ready' : o.billRequestedAt ? 'bill' : 'occupied';
    } else if (res) state = 'reserved';
    if (myCalls.length || pendingGuestOrders) state = 'attention';
    const { archivedAt: _a, qrToken: _q, ...rest } = t;
    return { ...rest, state, order, reservation: res ? { id: res.id, name: res.name, guests: res.guests, startAt: res.startAt } : null, calls: [...new Set(myCalls)], pendingGuestOrders };
  });
  return {
    areas: db.select().from(areas).where(isNull(areas.archivedAt)).orderBy(asc(areas.sort)).all().map(({ archivedAt: _, ...a }) => a),
    tables: views.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true })),
    decor: db.select().from(decor).all(),
  };
}

/** Kurulum sihirbazının otomatik yerleşimi: masaları bölgeye düzgün sıralar. */
export function gridLayout(count: number, width = 1200): { height: number; at: (i: number) => { x: number; y: number; w: number; h: number } } {
  const w = 120;
  const gap = 64;
  const cols = Math.max(1, Math.floor((width - gap) / (w + gap)));
  const rows = Math.max(1, Math.ceil(count / cols));
  return { height: Math.max(720, rows * (w + gap) + gap), at: (i) => ({ x: gap + (i % cols) * (w + gap), y: gap + Math.floor(i / cols) * (w + gap), w, h: w }) };
}
