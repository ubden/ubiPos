import { and, asc, eq, gte, inArray, isNotNull, lte } from 'drizzle-orm';
import type { Ctx } from '../../kernel/app.ts';
import { orders } from '../orders/schema.ts';
import { reservations, reservationTables } from './schema.ts';

const DAY = 86_400_000;
/** "Geldi" ile oturtulurken adisyon zaten kendi kaydına bağlanır; masanın sonraki rezervasyonu oturmuş sayılmaz. */
export const seating = new WeakSet<Ctx>();

/** Oturan misafirlerin kayıtları. Rezervasyon ancak kendi gününde oturur; eski kayıtlar taranmaz. */
export const seatedNow = (ctx: Pick<Ctx, 'db' | 'now'>) => ctx.db.select().from(reservations).where(and(eq(reservations.status, 'seated'), gte(reservations.startAt, ctx.now - 2 * DAY))).all();

/** Başka adisyona birleştirildiyse sonunda bağlandığı adisyon. */
export function rootOrder(ctx: Pick<Ctx, 'db'>, orderId: string | null): typeof orders.$inferSelect | undefined {
  let o = orderId ? ctx.db.select().from(orders).where(eq(orders.id, orderId)).get() : undefined;
  for (let i = 0; o?.mergedIntoId && i < 20; i++) o = ctx.db.select().from(orders).where(eq(orders.id, o.mergedIntoId)).get();
  return o;
}

/** Ayrılmış masaya adisyon açılırsa yaklaşan rezervasyon "oturdu" olur ve adisyona bağlanır. */
export function releaseReservation(ctx: Ctx, tableId: string, orderId: string): void {
  if (seating.has(ctx)) return;
  const near = ctx.db.select({ id: reservations.id }).from(reservations).innerJoin(reservationTables, eq(reservationTables.reservationId, reservations.id))
    .where(and(eq(reservationTables.tableId, tableId), inArray(reservations.status, ['requested', 'confirmed']), lte(reservations.startAt, ctx.now + 45 * 60_000), gte(reservations.startAt, ctx.now - 60 * 60_000))).orderBy(asc(reservations.startAt)).get();
  if (!near) return;
  ctx.db.update(reservations).set({ status: 'seated', orderId, seatedAt: ctx.now, updatedAt: ctx.now }).where(eq(reservations.id, near.id)).run();
  ctx.emit('reservations', near.id);
}

/** Hesap kapanınca rezervasyon biter; bu adisyona birleştirilmiş adisyonların misafirleri de onunla kalkar. */
export function completeReservation(ctx: Ctx, orderId: string): void {
  const done = seatedNow(ctx).filter((r) => r.orderId === orderId || rootOrder(ctx, r.orderId)?.id === orderId).map((r) => r.id);
  if (!done.length) return;
  ctx.db.update(reservations).set({ status: 'completed', updatedAt: ctx.now }).where(inArray(reservations.id, done)).run();
  ctx.emit('reservations');
}

/** Hiç ürün girilmeden iptal edilen adisyon: misafir oturmamış sayılır, rezervasyon yerinde durur. */
export function reopenReservation(ctx: Ctx, orderId: string): void {
  const back = ctx.db.update(reservations).set({ status: 'confirmed', orderId: null, seatedAt: null, seatedBy: null, updatedAt: ctx.now }).where(and(eq(reservations.orderId, orderId), eq(reservations.status, 'seated'))).returning({ id: reservations.id }).all();
  if (back.length) ctx.emit('reservations');
}

/** Personelin "geldi" diyerek oturttuğu misafirin adisyonu mu? Henüz sipariş vermemiş olsa da masası doludur. */
export const seatedByStaff = (ctx: Pick<Ctx, 'db'>, orderId: string): boolean =>
  !!ctx.db.select({ id: reservations.id }).from(reservations).where(and(eq(reservations.orderId, orderId), eq(reservations.status, 'seated'), isNotNull(reservations.seatedBy))).get();
