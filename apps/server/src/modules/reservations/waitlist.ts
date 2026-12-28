import type { Seated, WaitingView, zSeat, zWaiting } from '@ubipos/contracts';
import { newId } from '@ubipos/core';
import { and, asc, eq, gte, inArray, isNull } from 'drizzle-orm';
import type { z } from 'zod';
import type { Ctx } from '../../kernel/app.ts';
import { AppError, conflict, must } from '../../kernel/errors.ts';
import { findByPhone, normalizePhone } from '../customers/service.ts';
import { tables } from '../floor/schema.ts';
import { reservations, reservationTables, waitlist } from './schema.ts';
import { checkTables, dayRange, holds, place, stayOf } from './service.ts';

const MIN = 60_000;

const waiting = (ctx: Ctx) => ctx.db.select().from(waitlist).where(and(inArray(waitlist.status, ['waiting', 'called']), gte(waitlist.createdAt, dayRange(ctx.app, ctx.businessDate).from))).orderBy(asc(waitlist.createdAt)).all();
const getRow = (ctx: Ctx, id: string) => must(ctx.db.select().from(waitlist).where(eq(waitlist.id, id)).get(), 'waiting');

/**
 * Kabaca bekleme süresi: her uygun masanın boşalacağı an bulunur, önde bekleyenler sırayla yerleştirilir.
 * Bu kalabalığa yetecek tek masa yoksa süre söylenmez.
 */
export function estimateWait(ctx: Ctx, guests: number, except?: string): number | null {
  const horizon = ctx.now + 12 * 60 * MIN;
  const hs = holds(ctx, ctx.now, horizon);
  const all = ctx.db.select({ id: tables.id, seats: tables.seats }).from(tables).where(isNull(tables.archivedAt)).all().map((t) => ({ ...t, from: ctx.now, holds: hs.filter((h) => h.tableIds.includes(t.id)).sort((a, b) => a.from - b.from) }));
  const seatAt = (n: number) => {
    const stay = stayOf(ctx.app, n) * MIN;
    let best: { at: number; table: (typeof all)[number] } | null = null;
    for (const table of all.filter((t) => t.seats >= n)) {
      let at = table.from;
      for (const h of table.holds) if (h.from < at + stay && h.to > at) at = h.to;
      // Aynı anda boşalanlardan küçük masa verilir; büyükler kalabalığa kalır.
      if (!best || at < best.at || (at === best.at && table.seats < best.table.seats)) best = { at, table };
    }
    if (best) best.table.from = best.at + stay;
    return best?.at ?? null;
  };
  const me = except ? getRow(ctx, except).createdAt : Number.POSITIVE_INFINITY;
  for (const w of waiting(ctx)) if (w.id !== except && w.createdAt < me) seatAt(w.guests);
  const at = seatAt(guests);
  return at === null ? null : Math.ceil((at - ctx.now) / (5 * MIN)) * 5;
}

export const waitingList = (ctx: Ctx): WaitingView[] => waiting(ctx).map((w) => ({ id: w.id, name: w.name, phone: w.phone, guests: w.guests, note: w.note, quotedMinutes: w.quotedMinutes, status: w.status as WaitingView['status'], createdAt: w.createdAt, updatedAt: w.updatedAt }));

export function saveWaiting(ctx: Ctx, id: string, input: z.output<typeof zWaiting>): { id: string; quotedMinutes: number | null } {
  const old = ctx.db.select().from(waitlist).where(eq(waitlist.id, id)).get();
  if (old && (old.status === 'seated' || old.status === 'left')) throw conflict('WAITING_GONE');
  const quotedMinutes = input.quotedMinutes ?? estimateWait(ctx, input.guests, old?.id);
  const row = { name: input.name, phone: input.phone ? normalizePhone(ctx.app, input.phone).display : '', guests: input.guests, note: input.note, quotedMinutes, updatedAt: ctx.now };
  ctx.db.insert(waitlist).values({ id, ...row, createdAt: ctx.now }).onConflictDoUpdate({ target: waitlist.id, set: row }).run();
  if (!old) ctx.audit('waitlist.add', 'waitlist', id, { name: input.name, guests: input.guests });
  ctx.emit('reservations');
  return { id, quotedMinutes };
}
export function setWaiting(ctx: Ctx, id: string, status: 'waiting' | 'called' | 'left'): void {
  const w = getRow(ctx, id);
  if (w.status === status) return;
  if (w.status === 'seated') throw conflict('WAITING_GONE');
  ctx.db.update(waitlist).set({ status, updatedAt: ctx.now }).where(eq(waitlist.id, id)).run();
  if (status === 'left') ctx.audit('waitlist.left', 'waitlist', id, { name: w.name, guests: w.guests });
  ctx.emit('reservations');
}
/** Sıradaki misafir oturunca o anın rezervasyonu yazılır: çizelge, doluluk ve geri alma rezervasyonla aynı yoldan işler. */
export function seatWaiting(ctx: Ctx, id: string, input: z.output<typeof zSeat>): Seated {
  const w = getRow(ctx, id);
  if (w.status === 'seated' || w.status === 'left') throw conflict('WAITING_GONE');
  const tableIds = input.tableIds ?? [];
  if (!tableIds.length) throw new AppError('TABLE_REQUIRED');
  const stay = stayOf(ctx.app, w.guests) * MIN;
  checkTables(ctx, tableIds, ctx.now, ctx.now + stay, input.force);
  const r = {
    id: newId(), name: w.name, phone: w.phone, normalized: w.phone ? normalizePhone(ctx.app, w.phone).normalized : '', customerId: w.phone ? findByPhone(ctx, w.phone) : null, guests: w.guests, note: w.note,
    startAt: ctx.now, endAt: ctx.now + stay, status: 'confirmed' as const, source: 'staff' as const, createdBy: ctx.user?.id ?? null, createdAt: ctx.now, updatedAt: ctx.now,
  };
  ctx.db.insert(reservations).values(r).run();
  ctx.db.insert(reservationTables).values(tableIds.map((tableId) => ({ reservationId: r.id, tableId }))).run();
  place(ctx, r, tableIds, input.orderId);
  ctx.db.update(waitlist).set({ status: 'seated', updatedAt: ctx.now }).where(eq(waitlist.id, id)).run();
  return { orderId: input.orderId };
}
