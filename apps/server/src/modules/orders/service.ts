import type { LineModifier, OrderSummary, OrderView, zLineInput, zMove, zOpenOrder } from '@ubipos/contracts';
import { blendShares, newId, type OrderType, promoPrice, sum, taxShares } from '@ubipos/core';
import { and, asc, desc, eq, inArray, isNull, ne, or, sql } from 'drizzle-orm';
import type { z } from 'zod';
import { type App, countryOf, type Ctx } from '../../kernel/app.ts';
import { AppError, conflict, must } from '../../kernel/errors.ts';
import { users } from '../auth/schema.ts';
import { bills, payments } from '../billing/schema.ts';
import { categories, modifierGroups, modifiers, portions, productModifierGroups, products, stations } from '../catalog/schema.ts';
import { customers } from '../customers/schema.ts';
import { deliveries } from '../delivery/schema.ts';
import { tables } from '../floor/schema.ts';
import { serviceCalls } from '../guest/schema.ts';
import { kitchenTickets } from '../kitchen/schema.ts';
import { createTicket, fireHeld, orderTitle, ticketItem, voidOnTicket } from '../kitchen/service.ts';
import { completeReservation, releaseReservation, reopenReservation } from '../reservations/hooks.ts';
import { stockHooks } from '../stock/hooks.ts';
import { lineEvents, orderLines, orders } from './schema.ts';
import { billInput, dueTotals, type LineRow, openQty, type OrderRow, priceFor, unitWithModifiers } from './totals.ts';

export const linesOf = (ctx: Pick<Ctx, 'db'>, orderId: string): LineRow[] => ctx.db.select().from(orderLines).where(eq(orderLines.orderId, orderId)).orderBy(asc(orderLines.createdAt), asc(orderLines.id)).all();
export const getOrder = (ctx: Pick<Ctx, 'db'>, id: string): OrderRow => must(ctx.db.select().from(orders).where(eq(orders.id, id)).get(), 'order');

/** Açık siparişi yazmak için alır: kapalıysa veya başka garsonun masasıysa durur. */
export function openForEdit(ctx: Ctx, id: string): OrderRow {
  const o = getOrder(ctx, id);
  if (o.status !== 'open') throw conflict('ORDER_CLOSED');
  ctx.app.fiscal.assertFree(o.id);
  if (ctx.user && ctx.app.settings.get('orders').lockTableToWaiter && o.waiterId && o.waiterId !== ctx.user.id) ctx.require('orders.all_tables');
  return o;
}
export function touch(ctx: Ctx, o: Pick<OrderRow, 'id'>, set: Partial<OrderRow> = {}): void {
  ctx.db.update(orders).set({ ...set, version: sql`${orders.version} + 1` as unknown as number }).where(eq(orders.id, o.id)).run();
  ctx.emit('orders', o.id);
  ctx.emit('floor');
}

/** Masanın bağlı olduğu ana masa (birleştirilmişse). */
export function rootTable(ctx: Pick<Ctx, 'db'>, id: string) {
  const t = must(ctx.db.select().from(tables).where(and(eq(tables.id, id), isNull(tables.archivedAt))).get(), 'table');
  return t.joinedToId ? must(ctx.db.select().from(tables).where(eq(tables.id, t.joinedToId)).get(), 'table') : t;
}
export const openOrderAt = (ctx: Pick<Ctx, 'db'>, tableId: string) => ctx.db.select().from(orders).where(and(eq(orders.tableId, tableId), eq(orders.status, 'open'))).get();

export function openOrder(ctx: Ctx, input: z.output<typeof zOpenOrder>, source: OrderRow['source'] = 'staff'): OrderRow {
  let tableId: string | null = null;
  let tableName: string | null = null;
  if (input.type === 'dine_in') {
    if (!input.tableId) throw new AppError('TABLE_REQUIRED');
    const t = rootTable(ctx, input.tableId);
    // İki garson aynı anda açarsa ikisi de aynı adisyona düşer.
    const existing = openOrderAt(ctx, t.id);
    if (existing) return existing;
    tableId = t.id;
    tableName = t.name;
  }
  const again = ctx.db.select().from(orders).where(eq(orders.id, input.id)).get();
  if (again) return again;
  const customer = input.customerId ? must(ctx.db.select().from(customers).where(eq(customers.id, input.customerId)).get(), 'customer') : null;
  const o = ctx.db.insert(orders).values({
    id: input.id, number: ctx.next(`order:${ctx.businessDate}`), businessDate: ctx.businessDate, type: input.type, source, tableId, tableName, customerId: customer?.id ?? null,
    waiterId: ctx.user?.id ?? null, guests: input.guests, note: input.note, discount: customer?.discountBp ? { kind: 'percent', bp: customer.discountBp } : null, openedAt: ctx.now,
  }).returning().get();
  if (tableId) releaseReservation(ctx, tableId, o.id);
  ctx.audit('order.open', 'order', o.id, { number: o.number, table: tableName, type: o.type });
  ctx.emit('orders', o.id);
  ctx.emit('floor');
  return o;
}

type ParsedLine = z.output<typeof zLineInput>;
export interface ResolvedLine {
  product: typeof products.$inferSelect;
  portion: typeof portions.$inferSelect;
  modifiers: LineModifier[];
  stationId: string | null;
  unitPrice: number;
  listPrice: number | null;
  taxShares: LineRow['taxShares'];
}

/** Ürün, porsiyon ve seçenekleri doğrular; fiyatı ve vergiyi sunucu belirler, cihazdan gelen tutara güvenilmez. */
export function resolveLine(ctx: Ctx, input: Pick<ParsedLine, 'productId' | 'portionId' | 'modifiers' | 'price'>, type: OrderType): ResolvedLine {
  const { db } = ctx;
  const product = must(db.select().from(products).where(and(eq(products.id, input.productId), isNull(products.archivedAt))).get(), 'product');
  if (product.soldOut) throw conflict('SOLD_OUT', { product: product.name });
  const ps = db.select().from(portions).where(and(eq(portions.productId, product.id), isNull(portions.archivedAt))).orderBy(asc(portions.sort)).all();
  const portion = must(input.portionId ? ps.find((p) => p.id === input.portionId) : (ps.find((p) => p.isDefault) ?? ps[0]), 'portion');
  const groups = db.select({ g: modifierGroups }).from(productModifierGroups).innerJoin(modifierGroups, eq(modifierGroups.id, productModifierGroups.groupId)).where(and(eq(productModifierGroups.productId, product.id), isNull(modifierGroups.archivedAt))).all().map((x) => x.g);
  const options = groups.length ? db.select().from(modifiers).where(and(inArray(modifiers.groupId, groups.map((g) => g.id)), isNull(modifiers.archivedAt))).all() : [];
  const chosen: LineModifier[] = input.modifiers.map((m) => {
    const opt = must(options.find((x) => x.id === m.id), 'modifier');
    return { id: opt.id, groupId: opt.groupId, name: opt.name, price: opt.price, qty: m.qty };
  });
  for (const g of groups) {
    let n = sum(chosen.filter((c) => c.groupId === g.id).map((c) => c.qty));
    if (n < g.min) {
      // Zorunlu seçim yapılmadıysa varsayılanlar kullanılır; varsayılan da yoksa sorulur.
      for (const d of options.filter((x) => x.groupId === g.id && x.isDefault)) {
        if (n >= g.min || chosen.some((c) => c.id === d.id)) continue;
        chosen.push({ id: d.id, groupId: g.id, name: d.name, price: d.price, qty: 1 });
        n += 1;
      }
    }
    if (n < g.min) throw new AppError('MODIFIER_REQUIRED', 400, { params: { group: g.name, product: product.name } });
    if (n > g.max) throw new AppError('MODIFIER_TOO_MANY', 400, { params: { group: g.name, max: g.max } });
  }
  const category = db.select().from(categories).where(eq(categories.id, product.categoryId)).get();
  const stationId = product.stationId ?? category?.stationId ?? db.select({ id: stations.id }).from(stations).where(isNull(stations.archivedAt)).orderBy(asc(stations.sort)).get()?.id ?? null;
  const list = priceFor(portion, type);
  const promo = product.openPrice ? 0 : ctx.app.rules.discountFor(product.categoryId, ctx.now);
  const unitPrice = product.openPrice && input.price !== undefined ? input.price : promoPrice(list, promo);
  const profile = countryOf(ctx.app);
  return {
    product, portion, modifiers: chosen, stationId, unitPrice, listPrice: promo ? list : null,
    taxShares: taxShares(profile, product.taxSplit ?? [{ taxClass: product.taxClass, shareBp: 10_000 }], ctx.businessDate, ctx.app.settings.get('venue').venueType),
  };
}

const sameMods = (a: LineModifier[], b: LineModifier[]) => a.length === b.length && a.every((x) => b.some((y) => y.id === x.id && y.qty === x.qty));

/** `merge: false`: satırlar kendi kimliğiyle eklenir, bekleyen aynı ürüne eklenmez (misafir siparişi). */
export function addLines(ctx: Ctx, o: OrderRow, inputs: ParsedLine[], opts: { merge?: boolean } = {}): void {
  const existing = linesOf(ctx, o.id);
  inputs.forEach((input, i) => {
    if (existing.some((l) => l.id === input.id)) return;
    const r = resolveLine(ctx, input, o.type);
    const multiPortion = ctx.db.select({ n: sql<number>`count(*)` }).from(portions).where(and(eq(portions.productId, r.product.id), isNull(portions.archivedAt))).get()?.n ?? 1;
    const course = input.course ?? r.product.defaultCourse ?? 1;
    // Aynı ürüne arka arkaya basmak yeni satır değil, adet artırır.
    const twin = opts.merge === false ? undefined : existing.find((l) => l.status === 'draft' && l.productId === r.product.id && l.portionId === r.portion.id && l.note === input.note && l.unitPrice === r.unitPrice && l.course === course && l.discount === 0 && !l.comped && l.createdBy === (ctx.user?.id ?? null) && sameMods(l.modifiers, r.modifiers));
    if (twin) {
      twin.qty += input.qty;
      ctx.db.update(orderLines).set({ qty: twin.qty }).where(eq(orderLines.id, twin.id)).run();
      return;
    }
    const row = ctx.db.insert(orderLines).values({
      id: input.id, orderId: o.id, productId: r.product.id, portionId: r.portion.id, categoryId: r.product.categoryId, stationId: r.stationId, name: r.product.name,
      portionName: multiPortion > 1 ? r.portion.name : null, portionFactor: r.portion.factor, unitPrice: r.unitPrice, listPrice: r.listPrice, qty: input.qty, modifiers: r.modifiers, taxShares: r.taxShares,
      note: input.note, course, createdBy: ctx.user?.id ?? null, createdAt: ctx.now + i,
    }).returning().get();
    existing.push(row);
  });
  touch(ctx, o, o.billRequestedAt ? { billRequestedAt: null } : {});
}

export function sendLines(ctx: Ctx, o: OrderRow, opts: { lineIds?: string[] | undefined; hold: boolean; ownFirst?: boolean }): number {
  const all = linesOf(ctx, o.id).filter((l) => l.status === 'draft' && (!opts.lineIds || opts.lineIds.includes(l.id)));
  // Aynı masaya yazan başka garsonun bitmemiş satırları birlikte gitmez; kendi satırı olmayan kişi bekleyenlerin hepsini gönderebilir.
  const own = opts.ownFirst ? all.filter((l) => !l.productId || !l.createdBy || l.createdBy === ctx.user?.id) : [];
  const drafts = own.some((l) => l.productId) ? own : all;
  if (!drafts.length) return 0;
  const byTicket = Map.groupBy(drafts.filter((l) => l.stationId), (l) => `${l.stationId}|${l.course}`);
  for (const [key, ls] of [...byTicket].sort(([a], [b]) => (a.split('|')[1] ?? '').localeCompare(b.split('|')[1] ?? ''))) {
    const [stationId, course] = key.split('|') as [string, string];
    createTicket(ctx, o, { stationId, kind: 'order', course: Number(course), held: opts.hold, items: ls.map((l) => ticketItem(l)) });
  }
  // Ürünü olmayan satır teslimat ücretidir: mutfağa gitmez, vergisi malların oranlarına bölünür.
  const [goods, fees] = [drafts.filter((l) => l.productId), drafts.filter((l) => !l.productId)];
  ctx.db.update(orderLines).set({ status: opts.hold ? 'held' : 'sent', kitchen: opts.hold ? 'held' : 'new', sentAt: opts.hold ? null : ctx.now }).where(inArray(orderLines.id, goods.map((l) => l.id))).run();
  for (const l of fees) {
    l.taxShares = blendShares(linesOf(ctx, o.id).filter((x) => x.productId && openQty(x) > 0).map((x) => ({ gross: Math.round((unitWithModifiers(x) * openQty(x)) / 1000), shares: x.taxShares })), l.taxShares);
    ctx.db.update(orderLines).set({ status: 'sent', sentAt: ctx.now, taxShares: l.taxShares }).where(eq(orderLines.id, l.id)).run();
  }
  stockHooks.consume(ctx, goods);
  ctx.app.fiscal.linesSent(ctx, o, drafts);
  touch(ctx, o);
  return drafts.length;
}

export function fire(ctx: Ctx, o: OrderRow, course?: number): void {
  if (!fireHeld(ctx, o, course)) throw conflict('NOTHING_HELD');
  ctx.audit('order.fire', 'order', o.id, { course: course ?? null });
  touch(ctx, o);
}

/** Satırın bir kısmını ayrı satıra ayırır (ikram, masa değiştirme). Toplam değişmez. */
export function splitLine(ctx: Ctx, line: LineRow, qty: number): LineRow {
  if (qty >= openQty(line)) return line;
  const base = line.qty - line.voidedQty;
  const discount = Math.round((line.discount * qty) / base);
  ctx.db.update(orderLines).set({ qty: line.qty - qty, discount: line.discount - discount }).where(eq(orderLines.id, line.id)).run();
  return ctx.db.insert(orderLines).values({ ...line, id: newId(), qty, voidedQty: 0, billedQty: 0, discount, splitFromId: line.splitFromId ?? line.id }).returning().get();
}

function event(ctx: Ctx, l: LineRow, kind: (typeof lineEvents.$inferInsert)['kind'], qty: number, amount: number, reason: string): void {
  ctx.db.insert(lineEvents).values({ id: newId(), orderId: l.orderId, lineId: l.id, kind, qty, amount, reason, userId: ctx.user?.id ?? null, approverId: ctx.approver?.id ?? null, at: ctx.now, businessDate: ctx.businessDate }).run();
}
export function getLine(ctx: Ctx, o: OrderRow, id: string): LineRow {
  return must(ctx.db.select().from(orderLines).where(and(eq(orderLines.id, id), eq(orderLines.orderId, o.id))).get(), 'line');
}

export function voidLine(ctx: Ctx, o: OrderRow, id: string, reason: string, qty?: number): void {
  const l = getLine(ctx, o, id);
  if (l.status === 'draft') {
    ctx.db.delete(orderLines).where(eq(orderLines.id, l.id)).run();
    touch(ctx, o);
    return;
  }
  ctx.require('orders.void');
  const n = Math.min(qty ?? openQty(l), openQty(l));
  if (n <= 0) throw conflict('LINE_CLOSED');
  const amount = Math.round((unitWithModifiers(l) * n) / 1000);
  const base = l.qty - l.voidedQty;
  ctx.db.update(orderLines).set({ voidedQty: l.voidedQty + n, discount: Math.round((l.discount * (base - n)) / base) }).where(eq(orderLines.id, l.id)).run();
  event(ctx, l, 'void', n, amount, reason);
  ctx.audit('line.void', 'order', o.id, { line: l.name, qty: n, amount, reason });
  voidOnTicket(ctx, o, l, n, reason);
  if (l.productId) stockHooks.release(ctx, l, n);
  ctx.app.fiscal.lineVoided(ctx, o, l, n);
  touch(ctx, o);
}

export function compLine(ctx: Ctx, o: OrderRow, id: string, on: boolean, reason: string, qty?: number): void {
  ctx.require('orders.comp');
  const l = getLine(ctx, o, id);
  if (openQty(l) <= 0) throw conflict('LINE_CLOSED');
  const part = on && qty && qty < openQty(l) ? splitLine(ctx, l, qty) : l;
  ctx.db.update(orderLines).set({ comped: on, discount: 0 }).where(eq(orderLines.id, part.id)).run();
  const amount = Math.round((unitWithModifiers(part) * openQty(part)) / 1000);
  event(ctx, part, on ? 'comp' : 'uncomp', openQty(part), amount, reason);
  ctx.audit(on ? 'line.comp' : 'line.uncomp', 'order', o.id, { line: l.name, qty: openQty(part), amount, reason });
  touch(ctx, o);
}

export function discountLine(ctx: Ctx, o: OrderRow, id: string, amount: number, reason: string): void {
  ctx.require('orders.discount');
  const l = getLine(ctx, o, id);
  ctx.db.update(orderLines).set({ discount: amount }).where(eq(orderLines.id, l.id)).run();
  event(ctx, l, 'discount', openQty(l), amount, reason);
  ctx.audit('line.discount', 'order', o.id, { line: l.name, amount, reason });
  touch(ctx, o);
}

/** Siparişi kapatır ve masayı boşaltır. */
export function closeOrder(ctx: Ctx, o: OrderRow, status: 'closed' | 'cancelled'): void {
  if (o.tableId) {
    ctx.db.update(tables).set({ joinedToId: null }).where(eq(tables.joinedToId, o.tableId)).run();
    ctx.db.update(serviceCalls).set({ answeredAt: ctx.now }).where(and(eq(serviceCalls.tableId, o.tableId), isNull(serviceCalls.answeredAt))).run();
    ctx.emit('guest');
  }
  completeReservation(ctx, o.id);
  touch(ctx, o, { status, closedAt: ctx.now });
}

export function cancelOrder(ctx: Ctx, o: OrderRow, reason: string): void {
  const ls = linesOf(ctx, o.id);
  if (ls.some((l) => l.billedQty > 0) || ctx.db.select().from(bills).where(and(eq(bills.orderId, o.id), eq(bills.status, 'open'))).get()?.paid) throw conflict('ORDER_HAS_PAYMENT');
  for (const l of ls) if (l.status === 'draft' || openQty(l) > 0) voidLine(ctx, o, l.id, reason);
  ctx.audit('order.cancel', 'order', o.id, { number: o.number, table: o.tableName, reason });
  if (!ls.length) reopenReservation(ctx, o.id);
  closeOrder(ctx, o, 'cancelled');
}

function moveLines(ctx: Ctx, from: OrderRow, to: OrderRow, ls: LineRow[], origin: string | null): void {
  for (const l of ls) {
    ctx.db.update(orderLines).set({ orderId: to.id, ...(origin ? { originOrderId: l.originOrderId ?? origin } : {}) }).where(eq(orderLines.id, l.id)).run();
  }
  void from;
}
function announceMove(ctx: Ctx, o: OrderRow, from: string, to: string): void {
  // Hazırlanan yemek varsa mutfak yeni masayı öğrenir; sipariş yeniden gönderilmez.
  const active = ctx.db.select().from(kitchenTickets).where(and(eq(kitchenTickets.orderId, o.id), eq(kitchenTickets.kind, 'order'), inArray(kitchenTickets.status, ['held', 'new', 'preparing', 'ready']))).all();
  const { title } = orderTitle(ctx, o);
  for (const t of active) ctx.db.update(kitchenTickets).set({ title }).where(eq(kitchenTickets.id, t.id)).run();
  for (const stationId of new Set(active.filter((t) => t.status !== 'held').map((t) => t.stationId))) {
    createTicket(ctx, o, { stationId, kind: 'move', course: 1, items: [], subtitle: `${from} → ${to}` });
  }
}

export function mergeInto(ctx: Ctx, from: OrderRow, to: OrderRow): void {
  for (const o of [from, to]) ctx.app.fiscal.assertFree(o.id);
  if (ctx.db.select().from(bills).where(and(eq(bills.orderId, from.id), eq(bills.status, 'open'))).get()?.paid) throw conflict('ORDER_HAS_PAYMENT');
  moveLines(ctx, from, to, linesOf(ctx, from.id).filter((l) => l.billedQty === 0), from.id);
  ctx.db.update(kitchenTickets).set({ title: to.tableName ?? `#${to.number}` }).where(and(eq(kitchenTickets.orderId, from.id), inArray(kitchenTickets.status, ['held', 'new', 'preparing', 'ready']))).run();
  ctx.db.update(orders).set({ status: 'merged', mergedIntoId: to.id, closedAt: ctx.now }).where(eq(orders.id, from.id)).run();
  touch(ctx, to, { guests: to.guests + from.guests });
  ctx.audit('order.merge', 'order', to.id, { from: from.tableName, to: to.tableName });
  ctx.emit('orders', from.id);
  ctx.emit('kitchen');
}

export function moveOrder(ctx: Ctx, o: OrderRow, input: z.output<typeof zMove>): OrderRow {
  ctx.require('orders.move');
  const target = rootTable(ctx, input.tableId);
  if (target.id === o.tableId) throw conflict('SAME_TABLE');
  const other = openOrderAt(ctx, target.id);
  const all = linesOf(ctx, o.id);
  const whole = !input.lines?.length || (input.lines.length === all.filter((l) => openQty(l) > 0).length && input.lines.every((x) => {
    const l = all.find((y) => y.id === x.id);
    return l && (x.qty === undefined || x.qty >= openQty(l));
  }));
  if (whole) {
    if (other) {
      if (input.ifOccupied === 'ask') throw conflict('TABLE_OCCUPIED', { table: target.name });
      mergeInto(ctx, o, other);
      if (o.tableId) ctx.db.update(tables).set({ joinedToId: null }).where(eq(tables.joinedToId, o.tableId)).run();
      ctx.emit('floor');
      return getOrder(ctx, other.id);
    }
    if (o.tableId) ctx.db.update(tables).set({ joinedToId: null }).where(eq(tables.joinedToId, o.tableId)).run();
    touch(ctx, o, { tableId: target.id, tableName: target.name, type: 'dine_in' });
    const next = getOrder(ctx, o.id);
    announceMove(ctx, next, o.tableName ?? `#${o.number}`, target.name);
    ctx.audit('order.move', 'order', o.id, { from: o.tableName, to: target.name });
    return next;
  }
  const to = other ?? openOrder(ctx, { id: newId(), type: 'dine_in', tableId: target.id, guests: 0, note: '' });
  ctx.app.fiscal.assertFree(to.id);
  const picked = (input.lines ?? []).map((x) => {
    const l = must(all.find((y) => y.id === x.id), 'line');
    if (openQty(l) <= 0) throw conflict('LINE_CLOSED');
    // Tutarın bir kısmı ödenmiş satırın ödenen kısmı yerinde kalır.
    return splitLine(ctx, l, Math.min(x.qty ?? openQty(l), openQty(l)));
  });
  moveLines(ctx, o, to, picked, null);
  for (const l of picked) event(ctx, { ...l, orderId: to.id }, 'move', openQty(l), 0, `${o.tableName ?? o.number} → ${target.name}`);
  ctx.audit('line.move', 'order', o.id, { from: o.tableName, to: target.name, lines: picked.map((l) => l.name) });
  touch(ctx, o);
  touch(ctx, to);
  if (!linesOf(ctx, o.id).some((l) => openQty(l) > 0) && !linesOf(ctx, o.id).some((l) => l.billedQty > 0)) closeOrder(ctx, getOrder(ctx, o.id), 'cancelled');
  return getOrder(ctx, to.id);
}

/** Masaları tek adisyonda birleştirir; sonradan geri ayrılabilir. */
export function joinTables(ctx: Ctx, o: OrderRow, tableIds: string[]): void {
  ctx.require('orders.move');
  if (!o.tableId) throw conflict('TABLE_REQUIRED');
  for (const id of tableIds) {
    if (id === o.tableId) continue;
    const t: typeof tables.$inferSelect = must(ctx.db.select().from(tables).where(eq(tables.id, id)).get(), 'table');
    if (t.joinedToId && t.joinedToId !== o.tableId) throw conflict('TABLE_JOINED', { table: t.name });
    const other = openOrderAt(ctx, id);
    if (other) mergeInto(ctx, other, getOrder(ctx, o.id));
    ctx.db.update(tables).set({ joinedToId: o.tableId }).where(or(eq(tables.id, id), eq(tables.joinedToId, id))).run();
  }
  ctx.audit('table.join', 'order', o.id, { table: o.tableName, count: tableIds.length });
  touch(ctx, o);
}
export function unjoinTable(ctx: Ctx, tableId: string): void {
  ctx.require('orders.move');
  const t = must(ctx.db.select().from(tables).where(eq(tables.id, tableId)).get(), 'table');
  if (!t.joinedToId) return;
  const main = openOrderAt(ctx, t.joinedToId);
  ctx.db.update(tables).set({ joinedToId: null }).where(eq(tables.id, tableId)).run();
  if (main) {
    ctx.app.fiscal.assertFree(main.id);
    // Birleşmeden önceki adisyon varsa kendi satırlarıyla geri açılır.
    const old = ctx.db.select().from(orders).where(and(eq(orders.tableId, tableId), eq(orders.status, 'merged'), eq(orders.mergedIntoId, main.id))).orderBy(desc(orders.closedAt)).get();
    const back = old ? linesOf(ctx, main.id).filter((l) => l.originOrderId === old.id && l.billedQty === 0) : [];
    if (old && back.length) {
      ctx.db.update(orders).set({ status: 'open', closedAt: null, mergedIntoId: null }).where(eq(orders.id, old.id)).run();
      ctx.db.update(orderLines).set({ orderId: old.id, originOrderId: null }).where(inArray(orderLines.id, back.map((l) => l.id))).run();
      ctx.db.update(kitchenTickets).set({ title: t.name }).where(and(eq(kitchenTickets.orderId, old.id), ne(kitchenTickets.status, 'served'))).run();
      touch(ctx, old);
      ctx.emit('kitchen');
    }
    touch(ctx, main, old ? { guests: Math.max(0, main.guests - old.guests) } : {});
  }
  ctx.audit('table.unjoin', 'table', tableId, { table: t.name });
  ctx.emit('floor');
}

export function orderView(app: App, id: string): OrderView {
  const db = app;
  const o = getOrder(db, id);
  const ls = linesOf(db, id);
  const open = app.db.select().from(bills).where(and(eq(bills.orderId, id), eq(bills.status, 'open'))).get();
  const paidRows = open ? app.db.select().from(payments).where(eq(payments.billId, open.id)).all() : [];
  const waiter = o.waiterId ? app.db.select({ id: users.id, name: users.name }).from(users).where(eq(users.id, o.waiterId)).get() : null;
  const customer = o.customerId ? app.db.select({ id: customers.id, name: customers.name }).from(customers).where(eq(customers.id, o.customerId)).get() : null;
  const due = dueTotals(o, ls);
  const paid = sum(paidRows.map((p) => p.amount));
  return {
    id: o.id, number: o.number, type: o.type, status: o.status, source: o.source, tableId: o.tableId, tableName: o.tableName, customer: customer ?? null, waiter: waiter ?? null, guests: o.guests, note: o.note,
    discount: o.discount, discountReason: o.discountReason, billRequestedAt: o.billRequestedAt, openedAt: o.openedAt, version: o.version,
    lines: ls.map((l) => ({
      id: l.id, productId: l.productId, portionId: l.portionId, name: l.name, portionName: l.portionName, unitPrice: l.unitPrice, listPrice: l.listPrice, qty: l.qty, voidedQty: l.voidedQty, billedQty: l.billedQty, comped: l.comped, discount: l.discount,
      modifiers: l.modifiers, note: l.note, course: l.course, status: l.status, sentAt: l.sentAt, createdBy: l.createdBy, createdAt: l.createdAt, kitchen: l.kitchen,
    })),
    due, paid, remaining: due.total - paid, openBillId: open?.id ?? null, payments: paidRows.map((p) => ({ id: p.id, methodName: p.methodName, amount: p.amount, at: p.at })),
    heldCourses: [...new Set(ls.filter((l) => l.status === 'held').map((l) => l.course))].sort(),
  };
}

/** Masası olmayan açık siparişler: gel-al, paket ve hızlı satış. */
export function openOrders(app: App): OrderSummary[] {
  const list = app.db.select({ o: orders, waiter: users.name, d: deliveries, customer: customers.name }).from(orders).leftJoin(users, eq(users.id, orders.waiterId)).leftJoin(deliveries, eq(deliveries.orderId, orders.id))
    .leftJoin(customers, eq(customers.id, orders.customerId)).where(eq(orders.status, 'open')).orderBy(asc(orders.openedAt)).all();
  return list.map(({ o, waiter, d, customer }) => ({
    id: o.id, number: o.number, type: o.type, title: o.tableName ?? (d?.customerName || customer || `#${o.number}`), total: dueTotals(o, linesOf(app, o.id)).total, openedAt: o.openedAt, waiterName: waiter, deliveryStatus: d?.status ?? null,
  }));
}
export { billInput };
