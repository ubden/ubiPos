import { and, eq, gte, inArray, lte } from 'drizzle-orm';
import type { Ctx } from '../../kernel/app.ts';
import { reservations, reservationTables } from './schema.ts';

/** Ayrılmış masaya adisyon açılırsa yaklaşan rezervasyon "oturdu" olur ve adisyona bağlanır. */
export function releaseReservation(ctx: Ctx, tableId: string, orderId: string): void {
  const near = ctx.db.select({ id: reservations.id }).from(reservations).innerJoin(reservationTables, eq(reservationTables.reservationId, reservations.id))
    .where(and(eq(reservationTables.tableId, tableId), inArray(reservations.status, ['requested', 'confirmed']), lte(reservations.startAt, ctx.now + 45 * 60_000), gte(reservations.startAt, ctx.now - 60 * 60_000))).get();
  if (!near) return;
  ctx.db.update(reservations).set({ status: 'seated', orderId, updatedAt: ctx.now }).where(eq(reservations.id, near.id)).run();
  ctx.emit('reservations', near.id);
}

export function completeReservation(ctx: Ctx, orderId: string): void {
  const done = ctx.db.update(reservations).set({ status: 'completed', updatedAt: ctx.now }).where(and(eq(reservations.orderId, orderId), eq(reservations.status, 'seated'))).returning({ id: reservations.id }).all();
  if (done.length) ctx.emit('reservations');
}
