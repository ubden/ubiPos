import { type KnownGuest, type ReservationDay, type ReservationView, type SavedReservation, type Seated, stayMinutes, type TableOptions, type zMoveReservation, type zReservation, type zReservationStatus, type zSeat, type zTableQuery } from '@ubipos/contracts';
import { addDays, canMoveReservation, type ReservationStatus, zonedTime } from '@ubipos/core';
import { and, asc, desc, eq, gt, gte, inArray, isNull, lt, or } from 'drizzle-orm';
import type { z } from 'zod';
import { formatter } from '../../integrations/printing/documents.ts';
import { type App, countryOf, type Ctx, today } from '../../kernel/app.ts';
import { AppError, conflict, must } from '../../kernel/errors.ts';
import { users } from '../auth/schema.ts';
import { customers } from '../customers/schema.ts';
import { findByPhone, normalizePhone } from '../customers/service.ts';
import { tables } from '../floor/schema.ts';
import { orderLines, orders } from '../orders/schema.ts';
import { closeOrder, joinTables, openOrder, openOrderAt, rootTable } from '../orders/service.ts';
import { rootOrder, seatedNow, seating } from './hooks.ts';
import { reservations, reservationTables } from './schema.ts';
import { suggestTables } from './seating.ts';

export type ReservationRow = typeof reservations.$inferSelect;
const MIN = 60_000;
const HOUR = 60 * MIN;
/** Planlanan süresi dolan ama kalkmayan masa en az bu kadar daha dolu sayılır. */
const LINGER = 15 * MIN;
const BUSY: ReservationStatus[] = ['requested', 'confirmed', 'seated'];

export const stayOf = (app: App, guests: number): number => stayMinutes(app.settings.get('orders').stay, guests);
/** İş gününün başı ve sonu; yaz saati değişen günde 23 veya 25 saattir. */
export function dayRange(app: App, date: string): { from: number; to: number } {
  const { timeZone } = countryOf(app);
  const { dayStartMinutes } = app.settings.get('venue');
  return { from: zonedTime(date, dayStartMinutes, timeZone), to: zonedTime(addDays(date, 1), dayStartMinutes, timeZone) };
}

/** Oturan misafir geç geldiyse süresi geldiği andan sayılır; kalkmadıysa masa dolu kalır. */
function busySpan(r: ReservationRow, now: number): { from: number; to: number } {
  if (r.seatedAt === null) return { from: r.startAt, to: r.endAt };
  const planned = r.seatedAt + (r.endAt - r.startAt);
  return { from: r.seatedAt, to: r.status === 'seated' ? Math.max(planned, now + LINGER) : Math.max(r.seatedAt + LINGER, Math.min(planned, r.updatedAt)) };
}
const activeTables = (ctx: Pick<Ctx, 'db'>) => ctx.db.select().from(tables).where(isNull(tables.archivedAt)).all();
type TableRow = typeof tables.$inferSelect;
/** Oturan misafir, adisyonu şimdi hangi masadaysa oradadır. */
const orderTables = (all: TableRow[], tableId: string): string[] => [tableId, ...all.filter((t) => t.joinedToId === tableId).map((t) => t.id)];

function tablesOf(ctx: Pick<Ctx, 'db'>, rows: ReservationRow[], all: TableRow[]): Map<string, string[]> {
  const ids = rows.map((r) => r.id);
  const links = ids.length ? ctx.db.select().from(reservationTables).where(inArray(reservationTables.reservationId, ids)).all() : [];
  const order = new Map([...all].sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true })).map((t, i) => [t.id, i]));
  return new Map(rows.map((r) => {
    const o = r.status === 'seated' ? rootOrder(ctx, r.orderId) : undefined;
    const mine = o?.tableId && o.status === 'open' ? orderTables(all, o.tableId) : links.filter((l) => l.reservationId === r.id).map((l) => l.tableId);
    // Plandan silinen masa rezervasyonda kalmaz; kayıt "masasız" görünür.
    return [r.id, mine.filter((id) => order.has(id)).sort((a, b) => (order.get(a) ?? 0) - (order.get(b) ?? 0))];
  }));
}

/** Masayı bir süre tutan şey: rezervasyon veya rezervasyonsuz oturan misafirin adisyonu. */
interface Hold { tableIds: string[]; from: number; to: number; reservation: { id: string; name: string } | null }
export function holds(ctx: Ctx, from: number, to: number, except?: string): Hold[] {
  const all = activeTables(ctx);
  const seated = seatedNow(ctx);
  const rows = [...ctx.db.select().from(reservations).where(and(inArray(reservations.status, ['requested', 'confirmed']), lt(reservations.startAt, to), gt(reservations.endAt, from))).orderBy(asc(reservations.startAt)).all(), ...seated].filter((r) => r.id !== except);
  const places = tablesOf(ctx, rows, all);
  const booked = rows.map((r): Hold => ({ ...busySpan(r, ctx.now), tableIds: places.get(r.id) ?? [], reservation: { id: r.id, name: r.name } }));
  const known = new Set(seated.map((r) => rootOrder(ctx, r.orderId)?.id));
  const walkIns = ctx.db.select().from(orders).where(and(eq(orders.status, 'open'), eq(orders.type, 'dine_in'))).all().filter((o) => o.tableId && !known.has(o.id))
    .map((o): Hold => ({ tableIds: orderTables(all, o.tableId as string), from: o.openedAt, to: Math.max(o.openedAt + stayOf(ctx.app, o.guests || 2) * MIN, ctx.now + LINGER), reservation: null }));
  return [...booked, ...walkIns].filter((h) => h.tableIds.length && h.from < to && h.to > from);
}
const clash = (hs: Hold[], tableId: string, from: number, to: number, booked: boolean) => hs.find((h) => !!h.reservation === booked && h.from < to && h.to > from && h.tableIds.includes(tableId));

/** Boş masalar, öneri ve doluysa yakın saatler. */
export function tableOptions(ctx: Ctx, q: z.output<typeof zTableQuery>): TableOptions {
  const span = (q.minutes ?? stayOf(ctx.app, q.guests)) * MIN;
  const reach = 3 * HOUR;
  const hs = holds(ctx, q.startAt - reach, q.startAt + span + reach, q.except);
  const all = activeTables(ctx);
  const pick = (at: number) => suggestTables(all.filter((t) => !hs.some((h) => h.from < at + span && h.to > at && h.tableIds.includes(t.id))), q.guests);
  const suggested = pick(q.startAt);
  const others: number[] = [];
  if (!suggested.length) {
    const steps = Array.from({ length: 12 }, (_, i) => (i + 1) * 15 * MIN).flatMap((d) => [q.startAt - d, q.startAt + d]);
    for (const at of steps) if (others.length < 4 && at > ctx.now && pick(at).length) others.push(at);
  }
  return {
    suggested, others: others.sort((a, b) => a - b),
    tables: all.map((t) => {
      const r = clash(hs, t.id, q.startAt, q.startAt + span, true);
      const o = clash(hs, t.id, q.startAt, q.startAt + span, false);
      return { id: t.id, conflict: r?.reservation ? { ...r.reservation, from: r.from, to: r.to } : null, occupiedUntil: o?.to ?? null };
    }),
  };
}

/** Seçilen masalarda başka rezervasyon varsa durur; `force` yetkiyle geçer. Açık adisyon yalnız uyarıdır. */
export function checkTables(ctx: Ctx, tableIds: string[], from: number, to: number, force: boolean, except?: string): { occupied: string | null; over: string | null } {
  if (!tableIds.length) return { occupied: null, over: null };
  const all = new Map(activeTables(ctx).map((t) => [t.id, t]));
  const hs = holds(ctx, from, to, except);
  let over: string | null = null;
  let occupied: string | null = null;
  for (const id of tableIds) {
    const t = must(all.get(id), 'table');
    const r = clash(hs, id, from, to, true);
    if (r?.reservation && !over) {
      const f = formatter(ctx.app, ctx.lang);
      if (!force) throw conflict('RESERVATION_CONFLICT', { table: t.name, name: r.reservation.name, from: f.time(r.from), to: f.time(r.to), id: r.reservation.id });
      ctx.require('reservations.overbook');
      over = r.reservation.name;
    }
    if (clash(hs, id, from, to, false)) occupied ??= t.name;
  }
  return { occupied, over };
}
function setTables(ctx: Ctx, id: string, tableIds: string[]): void {
  ctx.db.delete(reservationTables).where(eq(reservationTables.reservationId, id)).run();
  if (tableIds.length) ctx.db.insert(reservationTables).values([...new Set(tableIds)].map((tableId) => ({ reservationId: id, tableId }))).run();
}
const getRow = (ctx: Pick<Ctx, 'db'>, id: string): ReservationRow => must(ctx.db.select().from(reservations).where(eq(reservations.id, id)).get(), 'reservation');
function editable(r: ReservationRow): void {
  if (!BUSY.includes(r.status)) throw conflict('RESERVATION_CLOSED');
}
function notPast(ctx: Ctx, startAt: number): void {
  if (startAt < ctx.now - HOUR) throw new AppError('RESERVATION_PAST');
}
/** Bugünse saat, değilse gün ve saat. */
function spokenTime(ctx: Ctx, at: number): string {
  const f = formatter(ctx.app);
  return today(ctx.app, at) === ctx.businessDate ? f.time(at) : f.dateTime(at);
}

export function saveReservation(ctx: Ctx, id: string, input: z.output<typeof zReservation>): SavedReservation {
  const old = ctx.db.select().from(reservations).where(eq(reservations.id, id)).get();
  if (old) editable(old);
  const phone = input.phone ? normalizePhone(ctx.app, input.phone) : null;
  if (phone && phone.normalized.length < 3) throw new AppError('BAD_PHONE');
  const minutes = input.minutes ?? stayOf(ctx.app, input.guests);
  const seated = old?.status === 'seated';
  // Oturan misafirin saati ve masası adisyondan gelir; yalnız süresi ve bilgileri değişir.
  const startAt = seated ? old.startAt : input.startAt;
  if (startAt !== old?.startAt) notPast(ctx, startAt);
  const endAt = startAt + minutes * MIN;
  const before = old ? (tablesOf(ctx, [old], activeTables(ctx)).get(id) ?? []) : [];
  const tableIds = seated ? before : (input.tableIds ?? tableOptions(ctx, { startAt, guests: input.guests, minutes, except: id }).suggested);
  const { occupied, over } = seated ? { occupied: null, over: null } : checkTables(ctx, tableIds, startAt, endAt, input.force, id);
  const row = {
    name: input.name, phone: phone?.display ?? '', normalized: phone?.normalized ?? '', customerId: phone ? findByPhone(ctx, input.phone) : null, guests: input.guests, startAt, endAt, note: input.note, updatedAt: ctx.now,
  };
  ctx.db.insert(reservations).values({ id, ...row, status: 'confirmed', source: input.source, createdBy: ctx.user?.id ?? null, createdAt: ctx.now }).onConflictDoUpdate({ target: reservations.id, set: row }).run();
  if (!seated) setTables(ctx, id, tableIds);
  ctx.audit(old ? 'reservation.update' : 'reservation.create', 'reservation', id, { name: input.name, guests: input.guests, at: spokenTime(ctx, startAt), ...(over ? { overbooked: over } : {}) });
  ctx.emit('reservations', id);
  if (!old) ctx.app.rules.fire(ctx, 'reservation_created', { ref: id, vars: { name: input.name, guests: input.guests, at: spokenTime(ctx, startAt) } });
  return { id, tableIds, occupied };
}

/** Çizelgede sürükleme. */
export function moveReservation(ctx: Ctx, id: string, input: z.output<typeof zMoveReservation>): SavedReservation {
  const r = getRow(ctx, id);
  editable(r);
  const span = input.minutes * MIN;
  if (r.status === 'seated') {
    ctx.db.update(reservations).set({ endAt: r.startAt + span, updatedAt: ctx.now }).where(eq(reservations.id, id)).run();
    ctx.emit('reservations', id);
    return { id, tableIds: input.tableIds, occupied: null };
  }
  if (input.startAt !== r.startAt) notPast(ctx, input.startAt);
  const { occupied, over } = checkTables(ctx, input.tableIds, input.startAt, input.startAt + span, input.force, id);
  ctx.db.update(reservations).set({ startAt: input.startAt, endAt: input.startAt + span, updatedAt: ctx.now }).where(eq(reservations.id, id)).run();
  setTables(ctx, id, input.tableIds);
  ctx.audit('reservation.update', 'reservation', id, { name: r.name, guests: r.guests, at: spokenTime(ctx, input.startAt), ...(over ? { overbooked: over } : {}) });
  ctx.emit('reservations', id);
  return { id, tableIds: input.tableIds, occupied };
}

/** Gelmedi, iptal ve bunların (veya oturtmanın) geri alınması. */
export function setStatus(ctx: Ctx, id: string, input: z.output<typeof zReservationStatus>): void {
  const r = getRow(ctx, id);
  if (r.status === input.status) return;
  if (!canMoveReservation(r.status, input.status)) throw conflict('RESERVATION_CLOSED');
  if (r.status === 'seated') unseat(ctx, r);
  else if (input.status === 'confirmed' && r.status !== 'requested') {
    // Boşa çıkan masa bu arada başkasına verilmiş olabilir.
    checkTables(ctx, tablesOf(ctx, [r], activeTables(ctx)).get(id) ?? [], r.startAt, r.endAt, input.force, id);
  }
  ctx.db.update(reservations).set({ status: input.status, cancelReason: input.status === 'cancelled' ? input.reason : '', updatedAt: ctx.now }).where(eq(reservations.id, id)).run();
  const action = r.status === 'requested' ? 'approve' : 'restore';
  ctx.audit(`reservation.${input.status === 'cancelled' ? 'cancel' : input.status === 'no_show' ? 'no_show' : action}`, 'reservation', id, { name: r.name, guests: r.guests, at: spokenTime(ctx, r.startAt), ...(input.reason ? { reason: input.reason } : {}) });
  ctx.emit('reservations', id);
}
/** Oturtmayı geri alır: boş adisyon kapanır. Ürün girildiyse misafir gerçekten oturmuştur. */
function unseat(ctx: Ctx, r: ReservationRow): void {
  const o = r.orderId ? ctx.db.select().from(orders).where(eq(orders.id, r.orderId)).get() : undefined;
  if (o && (o.status === 'merged' || ctx.db.select({ id: orderLines.id }).from(orderLines).where(eq(orderLines.orderId, o.id)).get())) throw conflict('RESERVATION_HAS_ORDER');
  ctx.db.update(reservations).set({ status: 'confirmed', orderId: null, seatedAt: null, seatedBy: null }).where(eq(reservations.id, r.id)).run();
  if (o?.status === 'open') {
    ctx.app.fiscal.assertFree(o.id);
    closeOrder(ctx, o, 'cancelled');
  }
}

/** Misafiri oturtur: masaya adisyon açar, birden çok masayı birleştirir. */
export function seat(ctx: Ctx, id: string, input: z.output<typeof zSeat>): Seated {
  const r = getRow(ctx, id);
  if (r.status === 'seated' && r.orderId) return { orderId: rootOrder(ctx, r.orderId)?.id ?? r.orderId };
  if (!canMoveReservation(r.status, 'seated') || r.status === 'completed') throw conflict('RESERVATION_CLOSED');
  if (today(ctx.app, r.startAt) !== ctx.businessDate) throw conflict('RESERVATION_NOT_TODAY');
  const planned = tablesOf(ctx, [r], activeTables(ctx)).get(id) ?? [];
  const chosen = input.tableIds ?? planned;
  if (!chosen.length) throw new AppError('TABLE_REQUIRED');
  const elsewhere = chosen.filter((x) => !planned.includes(x));
  if (elsewhere.length) checkTables(ctx, elsewhere, ctx.now, ctx.now + (r.endAt - r.startAt), input.force, id);
  if (input.tableIds) setTables(ctx, id, chosen);
  place(ctx, r, chosen, input.orderId);
  return { orderId: input.orderId };
}
/** Kaydı "oturdu" yapıp adisyonunu açar. Dolu masaya oturtulmaz: başkasının adisyonuna karışır. */
export function place(ctx: Ctx, r: Pick<ReservationRow, 'id' | 'name' | 'guests' | 'note' | 'customerId'>, tableIds: string[], orderId: string): void {
  for (const t of tableIds) {
    const root = rootTable(ctx, t);
    if (openOrderAt(ctx, root.id)) throw conflict('TABLE_HAS_ORDER', { table: root.name });
  }
  ctx.db.update(reservations).set({ status: 'seated', orderId, seatedAt: ctx.now, seatedBy: ctx.user?.id ?? null, updatedAt: ctx.now }).where(eq(reservations.id, r.id)).run();
  const known = r.customerId ? ctx.db.select({ id: customers.id }).from(customers).where(and(eq(customers.id, r.customerId), isNull(customers.erasedAt))).get() : undefined;
  seating.add(ctx);
  const o = openOrder(ctx, { id: orderId, type: 'dine_in', tableId: tableIds[0] as string, guests: r.guests, note: r.note, ...(known ? { customerId: known.id } : {}) });
  if (tableIds.length > 1) joinTables(ctx, o, tableIds.slice(1));
  ctx.audit('reservation.seat', 'reservation', r.id, { name: r.name, guests: r.guests, table: o.tableName });
  ctx.emit('reservations', r.id);
}

/** Aynı müşterinin veya telefonun geçmişi. */
function history(ctx: Pick<Ctx, 'db'>, who: { customerId: string | null; normalized: string }[]) {
  const ids = [...new Set(who.flatMap((w) => (w.customerId ? [w.customerId] : [])))];
  const phones = [...new Set(who.flatMap((w) => (w.normalized ? [w.normalized] : [])))];
  const past = ids.length || phones.length
    ? ctx.db.select({ id: reservations.id, customerId: reservations.customerId, normalized: reservations.normalized, status: reservations.status }).from(reservations)
      .where(and(inArray(reservations.status, ['no_show', 'completed']), or(...(ids.length ? [inArray(reservations.customerId, ids)] : []), ...(phones.length ? [inArray(reservations.normalized, phones)] : [])))).all()
    : [];
  return (w: { id?: string; customerId: string | null; normalized: string }) => {
    const mine = past.filter((p) => p.id !== w.id && ((w.customerId && p.customerId === w.customerId) || (w.normalized && p.normalized === w.normalized)));
    return { noShows: mine.filter((p) => p.status === 'no_show').length, visits: mine.filter((p) => p.status === 'completed').length };
  };
}
export function views(ctx: Ctx, rows: ReservationRow[]): ReservationView[] {
  const places = tablesOf(ctx, rows, activeTables(ctx));
  const past = history(ctx, rows);
  const names = new Map(ctx.db.select({ id: users.id, name: users.name }).from(users).all().map((u) => [u.id, u.name]));
  const ids = rows.flatMap((r) => (r.customerId ? [r.customerId] : []));
  const blocked = new Set(ids.length ? ctx.db.select({ id: customers.id }).from(customers).where(and(inArray(customers.id, ids), eq(customers.blocked, true))).all().map((c) => c.id) : []);
  return rows.map((r) => {
    const span = busySpan(r, ctx.now);
    return {
      id: r.id, name: r.name, phone: r.phone, customerId: r.customerId, guests: r.guests, startAt: r.startAt, endAt: r.endAt, status: r.status, note: r.note, source: r.source, tableIds: places.get(r.id) ?? [], busyFrom: span.from, busyTo: span.to,
      orderId: r.status === 'seated' ? (rootOrder(ctx, r.orderId)?.id ?? null) : null, seatedAt: r.seatedAt, cancelReason: r.cancelReason, createdAt: r.createdAt, createdBy: (r.createdBy && names.get(r.createdBy)) || null, ...past(r), blocked: !!r.customerId && blocked.has(r.customerId),
    };
  });
}
export const reservationView = (ctx: Ctx, id: string): ReservationView => views(ctx, [getRow(ctx, id)])[0] as ReservationView;

export function dayView(ctx: Ctx, date: string): ReservationDay {
  const { from, to } = dayRange(ctx.app, date);
  const rows = ctx.db.select().from(reservations).where(and(gte(reservations.startAt, from), lt(reservations.startAt, to))).orderBy(asc(reservations.startAt), asc(reservations.createdAt)).all();
  return { date, from, to, reservations: views(ctx, rows) };
}

/** Telefon yazılınca tanınan kişi: önce müşteri kaydı, yoksa aynı numaranın son rezervasyonu. */
export function knownGuest(ctx: Ctx, phone: string): KnownGuest | null {
  const { normalized } = normalizePhone(ctx.app, phone);
  if (normalized.length < 3) return null;
  const customerId = findByPhone(ctx, phone);
  const c = customerId ? ctx.db.select().from(customers).where(eq(customers.id, customerId)).get() : undefined;
  const last = c ? undefined : ctx.db.select({ name: reservations.name }).from(reservations).where(eq(reservations.normalized, normalized)).orderBy(desc(reservations.startAt)).get();
  if (!c && !last) return null;
  return { customerId, name: c?.name ?? last?.name ?? '', note: c?.note ?? '', blocked: c?.blocked ?? false, ...history(ctx, [{ customerId, normalized }])({ customerId, normalized }) };
}
