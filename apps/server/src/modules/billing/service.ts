import type { BillSummary, BillView, Quote, zPayment, zRefund, zSettle } from '@ubipos/contracts';
import { type BillTotals, computeBill, type Discount, mulDiv, newId, sum, taxBreakdown } from '@ubipos/core';
import { and, asc, desc, eq, gt, inArray, like, or } from 'drizzle-orm';
import type { z } from 'zod';
import { countryOf, type Ctx } from '../../kernel/app.ts';
import { AppError, conflict, must } from '../../kernel/errors.ts';
import { fiscalRecords } from '../../integrations/fiscal/schema.ts';
import { users } from '../auth/schema.ts';
import { currentSession } from '../cash/session.ts';
import { dayClosures } from '../cash/schema.ts';
import { balanceOf } from '../customers/service.ts';
import { customerLedger, customers } from '../customers/schema.ts';
import { courierSettled } from '../delivery/account.ts';
import { couriers } from '../delivery/schema.ts';
import { fireHeld } from '../kitchen/service.ts';
import { orderLines, orders } from '../orders/schema.ts';
import { closeOrder, getOrder, linesOf, sendLines, touch } from '../orders/service.ts';
import { billInput, dueTotals, type LineRow, openQty, type OrderRow, unitWithModifiers } from '../orders/totals.ts';
import { kickDrawer } from './print.ts';
import { billLines, bills, paymentMethods, payments } from './schema.ts';

export type BillRow = typeof bills.$inferSelect;
type Selection = z.output<typeof zSettle>['selection'];
type PaymentInput = z.output<typeof zPayment>;

export interface Plan {
  order: OrderRow;
  lines: { row: LineRow; qty: number; total: BillTotals['lines'][number] }[];
  totals: BillTotals;
  /** Tutar olarak verilen indirimin bu hesaba düşen kısmı. */
  discountUsed: number;
  openBill: BillRow | null;
  paid: number;
  remaining: number;
}

/** Ödenecek tutarı hesaplar. Seçim yoksa kalanın tamamı; varsa yalnız seçilen satırlar ayrı hesap olur. */
export function planBill(ctx: Pick<Ctx, 'db'>, o: OrderRow, selection?: Selection): Plan {
  const due = linesOf(ctx, o.id).filter((l) => openQty(l) > 0);
  const openBill = ctx.db.select().from(bills).where(and(eq(bills.orderId, o.id), eq(bills.status, 'open'))).get() ?? null;
  const picked = selection ? selection.map((s) => {
    const row = must(due.find((l) => l.id === s.lineId), 'line');
    if (s.qty > openQty(row)) throw conflict('LINE_CLOSED');
    return { row, qty: s.qty };
  }) : due.map((row) => ({ row, qty: openQty(row) }));
  if (new Set(picked.map((p) => p.row.id)).size !== picked.length) throw new AppError('BAD_SELECTION');
  const whole = picked.length === due.length && picked.every((p) => p.qty === openQty(p.row));
  let discount: Discount | null = o.discount;
  let discountUsed = 0;
  if (o.discount?.kind === 'amount') {
    // Sabit tutarlı indirim, seçilen satırların payı kadar kullanılır; kalanı diğer hesaba kalır.
    const all = computeBill(due.map((l) => billInput(l)), null).total;
    const mine = computeBill(picked.map((p) => billInput(p.row, p.qty)), null).total;
    discountUsed = whole ? o.discount.amount : all > 0 ? mulDiv(Math.min(o.discount.amount, all), mine, all) : 0;
    discount = discountUsed ? { kind: 'amount', amount: discountUsed } : null;
  }
  const totals = computeBill(picked.map((p) => billInput(p.row, p.qty)), discount);
  const paid = selection && !whole ? 0 : (openBill?.paid ?? 0);
  return { order: o, lines: picked.map((p, i) => ({ ...p, total: totals.lines[i] as BillTotals['lines'][number] })), totals, discountUsed, openBill, paid, remaining: totals.total - paid };
}
export const quote = (ctx: Ctx, orderId: string, selection?: Selection): Quote => {
  const p = planBill(ctx, getOrder(ctx, orderId), selection);
  return { totals: p.totals, paid: p.paid, remaining: p.remaining };
};

function insertPayment(ctx: Ctx, bill: Pick<BillRow, 'id' | 'customerId' | 'number'>, p: PaymentInput, sessionId: string | null): { kind: string; opensDrawer: boolean } {
  const m = must(ctx.db.select().from(paymentMethods).where(eq(paymentMethods.id, p.methodId)).get(), 'payment_method');
  if (!m.active) throw conflict('METHOD_DISABLED');
  if (p.courierId) must(ctx.db.select({ id: couriers.id }).from(couriers).where(eq(couriers.id, p.courierId)).get(), 'courier');
  // Kapıda alınan nakit çekmecede değildir: kurye hesabı kapanana kadar hiçbir kasa oturumuna yazılmaz.
  const held = !!p.courierId && m.kind === 'cash';
  let change = 0;
  if (p.tendered !== undefined && m.kind === 'cash') {
    change = p.tendered - p.amount - p.tip;
    if (change < 0) throw new AppError('TENDERED_LOW');
  }
  if (m.kind === 'account') {
    if (!bill.customerId) throw new AppError('CUSTOMER_REQUIRED');
    const c = must(ctx.db.select().from(customers).where(eq(customers.id, bill.customerId)).get(), 'customer');
    if (c.creditLimit === null || c.blocked) throw conflict('ACCOUNT_CLOSED', { name: c.name });
    const after = balanceOf(ctx, c.id) + p.amount + p.tip;
    if (after > c.creditLimit) ctx.require('customers.account');
    ctx.db.insert(customerLedger).values({ id: newId(), customerId: c.id, kind: 'charge', amount: p.amount + p.tip, billId: bill.id, methodId: m.id, sessionId, note: `#${bill.number}`, userId: ctx.user?.id ?? null, at: ctx.now, businessDate: ctx.businessDate }).run();
    ctx.emit('customers', c.id);
  }
  ctx.db.insert(payments).values({
    id: p.id, billId: bill.id, methodId: m.id, kind: m.kind, methodName: m.name, amount: p.amount, tendered: p.tendered ?? null, change, tip: p.tip, tipFor: p.tipFor, userId: ctx.user?.id ?? null, sessionId: held ? null : sessionId, businessDate: ctx.businessDate, at: ctx.now, reference: p.reference ?? null, courierId: p.courierId ?? null,
  }).run();
  return held ? { kind: m.kind, opensDrawer: false } : m;
}

export interface SettleResult { billId: string; closed: boolean; orderClosed: boolean; change: number; remaining: number }

/** Gönderilmemiş satırlar ödemeden önce mutfağa gider: parası alınan hiçbir şey unutulmaz. */
export function sendDrafts(ctx: Ctx, o: OrderRow, selection?: Selection): void {
  const wanted = selection ? new Set(selection.map((s) => s.lineId)) : null;
  const drafts = linesOf(ctx, o.id).filter((l) => l.status === 'draft' && (!wanted || wanted.has(l.id)));
  if (drafts.length) sendLines(ctx, o, { lineIds: drafts.map((l) => l.id), hold: false });
}

/** Ödeme koşullarını denetler; mali cihaza gitmeden önce ve kayıt anında aynı denetim yapılır. */
export function checkSettle(ctx: Ctx, o: OrderRow, input: z.output<typeof zSettle>): Plan & { closes: boolean; given: number } {
  if (o.status !== 'open') throw conflict('ORDER_CLOSED');
  const plan = planBill(ctx, o, input.selection);
  if (!plan.lines.length) throw conflict('NOTHING_TO_PAY');
  if (plan.remaining !== input.expectedTotal) throw conflict('TOTAL_CHANGED', { total: plan.remaining });
  const given = sum(input.payments.map((p) => p.amount));
  if (given > plan.remaining) throw new AppError('OVERPAID');
  const closes = given === plan.remaining;
  if (!closes) {
    if (!input.allowPartial || input.selection || !input.payments.length) throw new AppError('UNDERPAID', 400, { params: { missing: plan.remaining - given } });
    if (!countryOf(ctx.app).partialPayments) throw conflict('PARTIAL_NOT_ALLOWED');
  }
  return { ...plan, closes, given };
}

export function settle(ctx: Ctx, orderId: string, input: z.output<typeof zSettle>): SettleResult {
  const { db } = ctx;
  const known = db.select().from(bills).where(eq(bills.id, input.billId)).get();
  const replay = input.payments.length > 0 && db.select({ id: payments.id }).from(payments).where(inArray(payments.id, input.payments.map((p) => p.id))).get();
  if ((known && known.status !== 'open') || replay) {
    const b = known ?? must(db.select().from(bills).where(eq(bills.orderId, orderId)).orderBy(desc(bills.createdAt)).get(), 'bill');
    return { billId: b.id, closed: b.status !== 'open', orderClosed: getOrder(ctx, orderId).status !== 'open', change: 0, remaining: 0 };
  }
  let o = getOrder(ctx, orderId);
  if (input.customerId && input.customerId !== o.customerId) {
    db.update(orders).set({ customerId: must(db.select({ id: customers.id }).from(customers).where(eq(customers.id, input.customerId)).get(), 'customer').id }).where(eq(orders.id, o.id)).run();
    o = getOrder(ctx, orderId);
  }
  sendDrafts(ctx, o, input.selection);
  const plan = checkSettle(ctx, o, input);
  const session = currentSession(ctx);
  const separate = !!input.selection && plan.lines.length > 0 && plan.paid === 0 && !!plan.openBill;
  const continuing = separate ? null : plan.openBill;
  const base = {
    orderId: o.id, businessDate: ctx.businessDate, customerId: o.customerId, userId: ctx.user?.id ?? null, waiterId: o.waiterId, registerId: session?.registerId ?? ctx.device?.registerId ?? null, sessionId: session?.id ?? null, training: ctx.app.fiscal.training,
    subtotal: plan.totals.subtotal, discount: plan.totals.lineDiscounts + plan.totals.billDiscount, comps: plan.totals.comps, total: plan.totals.total, taxes: plan.totals.taxes,
  };
  const bill = continuing ? db.update(bills).set(base).where(eq(bills.id, continuing.id)).returning().get()
    : db.insert(bills).values({ id: input.billId, number: ctx.next('bill'), status: 'open', createdAt: ctx.now, ...base }).returning().get();
  let drawer = false;
  for (const p of input.payments) drawer = insertPayment(ctx, bill, p, session?.id ?? null).opensDrawer || drawer;
  const rows = db.select().from(payments).where(eq(payments.billId, bill.id)).all();
  const paid = sum(rows.map((p) => p.amount));
  const change = sum(rows.filter((p) => input.payments.some((x) => x.id === p.id)).map((p) => p.change));
  db.update(bills).set({ paid, tips: sum(rows.map((p) => p.tip)) }).where(eq(bills.id, bill.id)).run();
  ctx.emit('billing', bill.id);
  if (session) ctx.emit('cash');

  if (!plan.closes) {
    if (drawer) kickDrawer(ctx);
    ctx.audit('bill.partial', 'bill', bill.id, { number: bill.number, amount: plan.given });
    touch(ctx, o);
    return { billId: bill.id, closed: false, orderClosed: false, change, remaining: plan.remaining - plan.given };
  }

  for (const { row, qty, total } of plan.lines) {
    db.insert(billLines).values({
      id: newId(), billId: bill.id, orderLineId: row.id, productId: row.productId, categoryId: row.categoryId, name: row.name, portionName: row.portionName, qty, unitPrice: unitWithModifiers(row),
      list: total.list, discount: total.lineDiscount + total.billDiscount, comp: total.comp, total: total.total, taxShares: row.taxShares,
    }).run();
    db.update(orderLines).set({ billedQty: row.billedQty + qty }).where(eq(orderLines.id, row.id)).run();
  }
  const left = linesOf(ctx, o.id).filter((l) => openQty(l) > 0);
  if (o.discount?.kind === 'amount') {
    const rest = o.discount.amount - plan.discountUsed;
    db.update(orders).set({ discount: rest > 0 && left.length ? { kind: 'amount', amount: rest } : null }).where(eq(orders.id, o.id)).run();
  }
  if (separate && plan.openBill && dueTotals(getOrder(ctx, o.id), left).total < plan.openBill.paid) throw conflict('PAID_EXCEEDS');
  // Kişi sayısı bir kez sayılır: siparişi kapatan hesapta.
  const closed = db.update(bills).set({ status: 'paid', closedAt: ctx.now, guestCount: left.length ? 0 : o.guests }).where(eq(bills.id, bill.id)).returning().get();
  if (o.customerId) db.update(customers).set({ lastOrderAt: ctx.now }).where(eq(customers.id, o.customerId)).run();
  if (left.length) touch(ctx, o);
  else {
    // Bekletilen servis varsa ödenmiştir; mutfağa hemen gider.
    fireHeld(ctx, o);
    closeOrder(ctx, o, 'closed');
  }
  ctx.audit('bill.paid', 'bill', closed.id, { number: closed.number, total: closed.total, table: o.tableName });
  ctx.app.fiscal.billClosed(ctx, closed, { print: input.printReceipt, openDrawer: drawer });
  return { billId: bill.id, closed: true, orderClosed: !left.length, change, remaining: 0 };
}

const dayClosed = (ctx: Ctx, at: number): boolean => !!ctx.db.select({ id: dayClosures.id }).from(dayClosures).where(gt(dayClosures.toAt, at)).get();

/** Yanlış girilen ödemeyi düzeltir: eski kayıt silinmez, eksi kayıtla kapanır. */
export function reversePayment(ctx: Ctx, billId: string, paymentId: string, to: { id: string; methodId: string } | null, reason: string): void {
  const b = must(ctx.db.select().from(bills).where(eq(bills.id, billId)).get(), 'bill');
  const p = must(ctx.db.select().from(payments).where(and(eq(payments.id, paymentId), eq(payments.billId, billId))).get(), 'payment');
  if (ctx.db.select().from(payments).where(eq(payments.reference, `rev:${p.id}`)).get() || p.amount < 0) throw conflict('PAYMENT_REVERSED');
  if (b.status !== 'open' && !to) throw conflict('BILL_CLOSED');
  if (b.status !== 'open' && (b.kind === 'refund' || dayClosed(ctx, p.at) || ctx.app.fiscal.locksBills)) throw conflict('BILL_LOCKED');
  const session = currentSession(ctx);
  // Kuryenin hesabı kapanmadıysa düzeltme onun borcunu değiştirir; kapandıysa para kasadadır.
  const courierId = p.courierId && !courierSettled(ctx, b.orderId) ? p.courierId : null;
  ctx.db.insert(payments).values({ ...p, id: newId(), amount: -p.amount, tip: -p.tip, change: 0, tendered: null, reference: `rev:${p.id}`, at: ctx.now, businessDate: ctx.businessDate, userId: ctx.user?.id ?? null, sessionId: courierId && p.kind === 'cash' ? null : (session?.id ?? null), courierId }).run();
  if (p.kind === 'account' && b.customerId) {
    ctx.db.insert(customerLedger).values({ id: newId(), customerId: b.customerId, kind: 'adjust', amount: -(p.amount + p.tip), billId: b.id, methodId: p.methodId, sessionId: null, note: `#${b.number}`, userId: ctx.user?.id ?? null, at: ctx.now, businessDate: ctx.businessDate }).run();
  }
  if (to) insertPayment(ctx, b, { id: to.id, methodId: to.methodId, amount: p.amount, tip: p.tip, tipFor: p.tipFor, ...(courierId ? { courierId } : {}) }, session?.id ?? null);
  const rows = ctx.db.select().from(payments).where(eq(payments.billId, b.id)).all();
  ctx.db.update(bills).set({ paid: sum(rows.map((x) => x.amount)), tips: sum(rows.map((x) => x.tip)) }).where(eq(bills.id, b.id)).run();
  ctx.audit(to ? 'payment.change' : 'payment.reverse', 'bill', b.id, { number: b.number, amount: p.amount, from: p.methodName, reason });
  ctx.emit('billing', b.id);
  ctx.emit('orders', b.orderId);
  ctx.emit('floor');
  ctx.emit('cash');
  if (p.courierId) ctx.emit('delivery', b.orderId);
}

export interface RefundPlan { bill: BillRow; lines: { row: typeof billLines.$inferSelect; qty: number; total: number }[]; total: number; taxes: BillRow['taxes']; full: boolean }
export function planRefund(ctx: Ctx, billId: string, wanted?: { id: string; qty: number }[]): RefundPlan {
  const bill = must(ctx.db.select().from(bills).where(eq(bills.id, billId)).get(), 'bill');
  if (bill.kind !== 'sale' || bill.status !== 'paid') throw conflict('BILL_NOT_REFUNDABLE');
  const rows = ctx.db.select().from(billLines).where(eq(billLines.billId, billId)).all();
  const done = rows.length ? ctx.db.select().from(billLines).where(inArray(billLines.refundOfId, rows.map((r) => r.id))).all() : [];
  const back = (id: string) => -sum(done.filter((d) => d.refundOfId === id).map((d) => d.qty));
  const lines = (wanted ?? rows.map((r) => ({ id: r.id, qty: r.qty - back(r.id) }))).filter((w) => w.qty > 0).map((w) => {
    const row = must(rows.find((r) => r.id === w.id), 'line');
    const before = back(row.id);
    if (before + w.qty > row.qty) throw conflict('REFUND_TOO_MUCH');
    // Birikimli yuvarlama: parça parça iadelerin toplamı satır tutarını aşamaz.
    return { row, qty: w.qty, total: mulDiv(row.total, before + w.qty, row.qty) - mulDiv(row.total, before, row.qty) };
  });
  if (!lines.length) throw conflict('NOTHING_TO_REFUND');
  const full = rows.every((r) => back(r.id) + (lines.find((l) => l.row.id === r.id)?.qty ?? 0) >= r.qty);
  return { bill, lines, total: sum(lines.map((l) => l.total)), taxes: taxBreakdown(lines.map((l) => ({ gross: l.total, shares: l.row.taxShares }))), full };
}
const minus = (v: number) => (v === 0 ? 0 : -v);

/** İade ayrı ve eksi tutarlı bir hesaptır; eski hesap değişmez. */
export function refund(ctx: Ctx, billId: string, input: z.output<typeof zRefund>): BillRow {
  const known = ctx.db.select().from(bills).where(eq(bills.id, input.id)).get();
  if (known) return known;
  const p = planRefund(ctx, billId, input.lines);
  const m = must(ctx.db.select().from(paymentMethods).where(eq(paymentMethods.id, input.methodId)).get(), 'payment_method');
  const session = currentSession(ctx);
  const b = ctx.db.insert(bills).values({
    id: input.id, orderId: p.bill.orderId, number: ctx.next('bill'), businessDate: ctx.businessDate, status: 'paid', kind: 'refund', refundOfId: p.bill.id, subtotal: minus(p.total), discount: 0, comps: 0, total: minus(p.total), paid: minus(p.total), tips: 0,
    taxes: p.taxes.map((t) => ({ rateBp: t.rateBp, gross: minus(t.gross), net: minus(t.net), tax: minus(t.tax) })), customerId: p.bill.customerId, userId: ctx.user?.id ?? null, waiterId: p.bill.waiterId, registerId: session?.registerId ?? null, sessionId: session?.id ?? null,
    createdAt: ctx.now, closedAt: ctx.now, reason: input.reason, training: ctx.app.fiscal.training,
  }).returning().get();
  for (const l of p.lines) {
    ctx.db.insert(billLines).values({ id: newId(), billId: b.id, orderLineId: l.row.orderLineId, refundOfId: l.row.id, productId: l.row.productId, categoryId: l.row.categoryId, name: l.row.name, portionName: l.row.portionName, qty: -l.qty, unitPrice: l.row.unitPrice, list: minus(l.total), discount: 0, comp: 0, total: minus(l.total), taxShares: l.row.taxShares }).run();
  }
  ctx.db.insert(payments).values({ id: newId(), billId: b.id, methodId: m.id, kind: m.kind, methodName: m.name, amount: minus(p.total), userId: ctx.user?.id ?? null, sessionId: session?.id ?? null, businessDate: ctx.businessDate, at: ctx.now }).run();
  if (m.kind === 'account') {
    if (!p.bill.customerId) throw new AppError('CUSTOMER_REQUIRED');
    ctx.db.insert(customerLedger).values({ id: newId(), customerId: p.bill.customerId, kind: 'adjust', amount: minus(p.total), billId: b.id, methodId: m.id, sessionId: session?.id ?? null, note: input.reason, userId: ctx.user?.id ?? null, at: ctx.now, businessDate: ctx.businessDate }).run();
    ctx.emit('customers', p.bill.customerId);
  }
  if (p.full) ctx.db.update(bills).set({ status: 'refunded' }).where(eq(bills.id, p.bill.id)).run();
  ctx.audit('bill.refund', 'bill', p.bill.id, { number: p.bill.number, total: p.total, reason: input.reason });
  ctx.emit('billing', b.id);
  ctx.emit('cash');
  ctx.app.fiscal.billClosed(ctx, b, { print: true, openDrawer: m.opensDrawer });
  return b;
}

export function billView(ctx: Ctx, id: string): BillView {
  const { db } = ctx;
  const b = must(db.select().from(bills).where(eq(bills.id, id)).get(), 'bill');
  const o = getOrder(ctx, b.orderId);
  const rows = db.select().from(billLines).where(eq(billLines.billId, id)).all();
  const back = rows.length ? db.select().from(billLines).where(inArray(billLines.refundOfId, rows.map((r) => r.id))).all() : [];
  const name = (uid: string | null) => (uid ? (db.select({ n: users.name }).from(users).where(eq(users.id, uid)).get()?.n ?? null) : null);
  const f = db.select().from(fiscalRecords).where(eq(fiscalRecords.billId, id)).orderBy(desc(fiscalRecords.startedAt)).get();
  return {
    id: b.id, orderId: b.orderId, number: b.number, businessDate: b.businessDate, status: b.status, kind: b.kind, refundOfId: b.refundOfId, orderNumber: o.number, orderType: o.type, tableName: o.tableName,
    customer: b.customerId ? (db.select({ id: customers.id, name: customers.name }).from(customers).where(eq(customers.id, b.customerId)).get() ?? null) : null, userName: name(b.userId), waiterName: name(b.waiterId),
    subtotal: b.subtotal, discount: b.discount, comps: b.comps, total: b.total, paid: b.paid, tips: b.tips, taxes: b.taxes, createdAt: b.createdAt, closedAt: b.closedAt, reason: b.reason, training: b.training,
    lines: rows.map((r) => ({ id: r.id, name: r.name, portionName: r.portionName, qty: r.qty, refundedQty: -sum(back.filter((x) => x.refundOfId === r.id).map((x) => x.qty)), unitPrice: r.unitPrice, list: r.list, total: r.total, comp: r.comp })),
    payments: db.select().from(payments).where(eq(payments.billId, id)).orderBy(asc(payments.at)).all().map((p) => ({ id: p.id, methodId: p.methodId, kind: p.kind, methodName: p.methodName, amount: p.amount, tendered: p.tendered, change: p.change, tip: p.tip, at: p.at })),
    refunds: db.select().from(bills).where(eq(bills.refundOfId, id)).all().map((r) => ({ id: r.id, number: r.number, total: r.total, at: r.createdAt })),
    fiscal: f ? { status: f.status, documentNo: f.documentNo, error: f.error } : null,
  };
}

export function billList(ctx: Ctx, f: { date?: string | undefined; q?: string | undefined }): BillSummary[] {
  const { db } = ctx;
  const q = f.q?.trim();
  const where = q ? or(...(/^\d+$/.test(q) ? [eq(bills.number, Number(q)), eq(orders.number, Number(q))] : []), like(orders.tableName, `%${q}%`), like(customers.name, `%${q}%`)) : eq(bills.businessDate, f.date ?? ctx.businessDate);
  const rows = db.select({ b: bills, o: { number: orders.number, type: orders.type, table: orders.tableName }, user: users.name }).from(bills).innerJoin(orders, eq(orders.id, bills.orderId)).leftJoin(users, eq(users.id, bills.userId)).leftJoin(customers, eq(customers.id, bills.customerId))
    .where(where).orderBy(desc(bills.createdAt)).limit(400).all();
  const ids = rows.map((r) => r.b.id);
  const ps = ids.length ? Map.groupBy(db.select().from(payments).where(inArray(payments.billId, ids)).all(), (p) => p.billId) : new Map<string, (typeof payments.$inferSelect)[]>();
  const fs = ids.length ? new Map(db.select().from(fiscalRecords).where(inArray(fiscalRecords.billId, ids)).orderBy(asc(fiscalRecords.startedAt)).all().map((x) => [x.billId, x.status])) : new Map();
  return rows.map(({ b, o, user }) => ({
    id: b.id, number: b.number, status: b.status, kind: b.kind, orderNumber: o.number, orderType: o.type, tableName: o.table, total: b.total, tips: b.tips, closedAt: b.closedAt, createdAt: b.createdAt, training: b.training,
    methods: [...Map.groupBy(ps.get(b.id) ?? [], (p) => p.methodName)].filter(([, g]) => sum(g.map((p) => p.amount)) !== 0).map(([n]) => n), userName: user, fiscalStatus: fs.get(b.id) ?? null,
  }));
}
