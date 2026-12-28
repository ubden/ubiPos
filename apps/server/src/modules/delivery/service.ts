import { type DeliveryBoard, type DeliveryCard, type DeliveryLookup, type NewDeliveryResult, PAID_ON_PLATFORM, type zAssign, type zCourier, type zDeliver, type zEditDelivery, type zNewDelivery, zCustomer } from '@ubipos/contracts';
import { canMoveDelivery, type DeliveryStatus, newId, sum, taxShares } from '@ubipos/core';
import { and, asc, desc, eq, gt, inArray, isNotNull, isNull, ne, or } from 'drizzle-orm';
import type { z } from 'zod';
import { handleCall } from '../../integrations/callerid/calls.ts';
import { countryOf, type Ctx, today } from '../../kernel/app.ts';
import { AppError, conflict, must } from '../../kernel/errors.ts';
import { translator } from '../../kernel/i18n.ts';
import { users } from '../auth/schema.ts';
import { preBillDocument, printBill, receiptPrinter } from '../billing/print.ts';
import { bills, paymentMethods, payments } from '../billing/schema.ts';
import { settle } from '../billing/service.ts';
import { customerAddresses, customers } from '../customers/schema.ts';
import { customerView, findByPhone, normalizePhone, saveCustomer } from '../customers/service.ts';
import { orderLines, orders } from '../orders/schema.ts';
import { addLines, getOrder, linesOf, openForEdit, openOrder, touch, voidLine } from '../orders/service.ts';
import { dueTotals, type LineRow, openQty, type OrderRow } from '../orders/totals.ts';
import { cashWith, getCourier, unsettled } from './account.ts';
import { dispatches, dispatchRoles } from './roles.ts';
import { couriers, deliveries } from './schema.ts';

type Row = typeof deliveries.$inferSelect;
type Target = z.output<typeof zEditDelivery>;
const HOUR = 3_600_000;
const FINAL: readonly DeliveryStatus[] = ['delivered', 'returned'];

const myCourier = (ctx: Ctx) => (ctx.user ? (ctx.db.select().from(couriers).where(and(eq(couriers.userId, ctx.user.id), eq(couriers.active, true))).get() ?? null) : null);

/** Mutfak fişlerinden türetilen durum; satış ekranından açılmış gel-al siparişi için. */
function kitchenStatus(ls: readonly LineRow[]): DeliveryStatus {
  const states = ls.filter((l) => l.kitchen && l.qty > l.voidedQty).map((l) => l.kitchen);
  if (!states.length) return 'new';
  if (states.every((s) => s === 'ready' || s === 'served')) return 'ready';
  return states.some((s) => s !== 'new' && s !== 'held') ? 'preparing' : 'new';
}

export function board(ctx: Ctx): DeliveryBoard {
  const { db } = ctx;
  const dispatch = dispatches(ctx);
  const me = myCourier(ctx);
  const own = dispatch ? [] : [eq(deliveries.courierId, me?.id ?? '')];
  const rows = db.select({ o: orders, d: deliveries, courier: couriers.name, method: paymentMethods, customer: customers.name }).from(orders).leftJoin(deliveries, eq(deliveries.orderId, orders.id))
    .leftJoin(couriers, eq(couriers.id, deliveries.courierId)).leftJoin(paymentMethods, eq(paymentMethods.id, deliveries.expectedMethodId)).leftJoin(customers, eq(customers.id, orders.customerId))
    .where(and(inArray(orders.type, ['delivery', 'takeaway']), or(eq(orders.status, 'open'), and(eq(orders.status, 'closed'), isNotNull(deliveries.orderId), gt(orders.openedAt, ctx.now - 36 * HOUR))), ...own)).orderBy(asc(orders.openedAt)).all()
    .filter(({ o, d }) => o.status === 'open' || !d || !FINAL.includes(d.status) || (d.deliveredAt !== null && today(ctx.app, d.deliveredAt) === ctx.businessDate));
  const ids = rows.map((r) => r.o.id);
  const lines = ids.length ? Map.groupBy(db.select().from(orderLines).where(inArray(orderLines.orderId, ids)).orderBy(asc(orderLines.createdAt)).all(), (l) => l.orderId) : new Map<string, LineRow[]>();
  const sold = ids.length ? Map.groupBy(db.select().from(bills).where(and(inArray(bills.orderId, ids), eq(bills.kind, 'sale'))).all(), (b) => b.orderId) : new Map<string, (typeof bills.$inferSelect)[]>();
  const paid = ids.length ? Map.groupBy(db.select({ orderId: bills.orderId, p: payments }).from(payments).innerJoin(bills, eq(bills.id, payments.billId)).where(and(inArray(bills.orderId, ids), eq(bills.kind, 'sale'))).all(), (x) => x.orderId) : new Map<string, { orderId: string; p: typeof payments.$inferSelect }[]>();
  const cards = rows.map(({ o, d, courier, method, customer }): DeliveryCard => {
    const ls = lines.get(o.id) ?? [];
    const bs = sold.get(o.id) ?? [];
    const ps = (paid.get(o.id) ?? []).map((x) => x.p);
    const due = o.status === 'open' ? dueTotals(o, ls).total : 0;
    const remaining = due - sum(bs.filter((b) => b.status === 'open').map((b) => b.paid));
    const items = new Map<string, number>();
    for (const l of ls) if (l.productId && l.qty > l.voidedQty) items.set(l.portionName ? `${l.name} (${l.portionName})` : l.name, (items.get(l.portionName ? `${l.name} (${l.portionName})` : l.name) ?? 0) + l.qty - l.voidedQty);
    return {
      id: o.id, number: o.number, type: o.type, status: d?.status ?? kitchenStatus(ls), customerId: o.customerId, customerName: d?.customerName || customer || '', phone: d?.phone ?? '', address: d?.address ?? '', district: d?.district ?? '', directions: d?.directions ?? '', note: o.note,
      platform: d?.platform ?? '', platformRef: d?.platformRef ?? '', courierId: d?.courierId ?? null, courierName: courier, expectedMethodId: d?.expectedMethodId ?? null, expectedMethod: method?.name ?? null, expectedKind: method?.kind ?? null, fee: d?.feeLineId && ls.some((l) => l.id === d.feeLineId && l.qty > l.voidedQty) ? d.fee : 0,
      total: due + sum(bs.filter((b) => b.status !== 'open').map((b) => b.total)), remaining, paid: o.status === 'closed', paidWith: [...Map.groupBy(ps, (p) => p.methodName)].filter(([, g]) => sum(g.map((p) => p.amount)) !== 0).map(([n]) => n),
      items: [...items].map(([name, qty]) => ({ name, qty })), drafts: ls.filter((l) => l.status === 'draft' && l.productId).length,
      openedAt: o.openedAt, promisedAt: d?.promisedAt ?? null, leftAt: d?.leftAt ?? null, deliveredAt: d?.deliveredAt ?? null, returnReason: d?.returnReason ?? '', locked: ps.some((p) => p.courierId),
    };
  });
  return { mode: dispatch ? 'dispatch' : 'courier', me: me ? { id: me.id, name: me.name, cash: cashWith(unsettled(ctx, me.id)) } : null, cards, feeAllowed: countryOf(ctx.app).deliveryFeeAllowed, couriers: dispatch ? courierList(ctx) : [] };
}

export function courierList(ctx: Ctx): DeliveryBoard['couriers'] {
  const out = Map.groupBy(ctx.db.select({ id: deliveries.courierId }).from(deliveries).innerJoin(orders, eq(orders.id, deliveries.orderId)).where(and(eq(deliveries.status, 'on_way'), inArray(orders.status, ['open', 'closed']))).all(), (x) => x.id);
  return ctx.db.select().from(couriers).orderBy(desc(couriers.active), asc(couriers.name)).all().map((c) => {
    const items = unsettled(ctx, c.id);
    return { id: c.id, name: c.name, phone: c.phone, userId: c.userId, active: c.active, out: out.get(c.id)?.length ?? 0, cash: cashWith(items), unsettled: items.length };
  });
}
export function saveCourier(ctx: Ctx, id: string, input: z.output<typeof zCourier>): void {
  if (!input.active && cashWith(unsettled(ctx, id))) throw conflict('COURIER_HAS_CASH', { name: input.name });
  if (input.userId) {
    must(ctx.db.select({ id: users.id }).from(users).where(eq(users.id, input.userId)).get(), 'user');
    const other = ctx.db.select({ name: couriers.name }).from(couriers).where(and(eq(couriers.userId, input.userId), ne(couriers.id, id))).get();
    if (other) throw conflict('COURIER_USER_TAKEN', { name: other.name });
  }
  ctx.db.insert(couriers).values({ id, ...input }).onConflictDoUpdate({ target: couriers.id, set: input }).run();
  ctx.audit('courier.save', 'courier', id, { name: input.name, active: input.active });
  ctx.emit('delivery');
}

/** Telefonu yazılan veya seçilen kişinin adresleri ve son siparişleri. */
export function lookup(ctx: Ctx, by: { phone?: string | undefined; customer?: string | undefined }): DeliveryLookup {
  const { db } = ctx;
  const id = by.customer ?? (by.phone ? findByPhone(ctx, by.phone) : null);
  const c = id ? customerView(ctx, id) : null;
  const recent = db.select({ fee: deliveries.fee, customerId: orders.customerId, platform: deliveries.platform }).from(deliveries).innerJoin(orders, eq(orders.id, deliveries.orderId)).where(and(eq(orders.type, 'delivery'), gt(deliveries.createdAt, ctx.now - 90 * 24 * HOUR))).orderBy(desc(deliveries.createdAt)).limit(400).all();
  return {
    phone: by.phone ? normalizePhone(ctx.app, by.phone).display : (c?.phones[0] ?? ''),
    customer: c ? { id: c.id, name: c.name, blocked: c.blocked, note: c.note, addresses: [...c.addresses].sort((a, b) => Number(b.isDefault) - Number(a.isDefault)) } : null,
    orders: (c?.orders ?? []).filter((o) => o.items).slice(0, 5) as DeliveryLookup['orders'],
    lastFee: (recent.find((r) => id && r.customerId === id && !r.platform) ?? recent.find((r) => !r.platform))?.fee ?? 0,
    platforms: [...new Set(recent.map((r) => r.platform).filter(Boolean))].slice(0, 8),
  };
}

/** Platformda ödenmiş siparişin ödeme türü; ilk kez gelen platform için kendiliğinden açılır. */
function platformMethod(ctx: Ctx, name: string): string {
  const all = ctx.db.select().from(paymentMethods).all();
  const same = all.find((m) => m.kind === 'platform' && m.name.toLocaleLowerCase('tr') === name.toLocaleLowerCase('tr'));
  if (same) {
    if (!same.active) ctx.db.update(paymentMethods).set({ active: true }).where(eq(paymentMethods.id, same.id)).run();
    return same.id;
  }
  const row = { id: newId(), name, kind: 'platform' as const, opensDrawer: false, active: true, sort: Math.max(0, ...all.map((m) => m.sort)) + 1 };
  ctx.db.insert(paymentMethods).values(row).run();
  ctx.audit('payment_method.save', 'payment_method', row.id, { name, kind: row.kind });
  ctx.emit('settings');
  return row.id;
}
function targetRow(ctx: Ctx, t: Target) {
  let method = t.expectedMethodId;
  if (method === PAID_ON_PLATFORM) method = t.platform ? platformMethod(ctx, t.platform) : null;
  else if (method) must(ctx.db.select({ id: paymentMethods.id }).from(paymentMethods).where(eq(paymentMethods.id, method)).get(), 'payment_method');
  return { customerName: t.customerName, phone: t.phone ? normalizePhone(ctx.app, t.phone).display : '', address: t.address, district: t.district, directions: t.directions, platform: t.platform, platformRef: t.platform ? t.platformRef : '', expectedMethodId: method, promisedAt: t.promisedAt };
}

/** Teslimat ücreti adisyonda ayrı satırdır. Gönderilmiş satır değişmez: eskisi iptal edilir, yenisi eklenir. */
function setFee(ctx: Ctx, o: OrderRow, fee: number): void {
  const d = must(ctx.db.select().from(deliveries).where(eq(deliveries.orderId, o.id)).get(), 'delivery');
  const old = d.feeLineId ? linesOf(ctx, o.id).find((l) => l.id === d.feeLineId && openQty(l) > 0) : undefined;
  if (fee === (old ? d.fee : 0)) return;
  if (fee && (o.type !== 'delivery' || !countryOf(ctx.app).deliveryFeeAllowed)) throw new AppError('FEE_NOT_ALLOWED');
  const now = openForEdit(ctx, o.id);
  if (old) voidLine(ctx, now, old.id, translator(ctx.lang, 'print')('delivery.feeChanged'));
  let feeLineId: string | null = null;
  if (fee) {
    feeLineId = newId();
    ctx.db.insert(orderLines).values({
      id: feeLineId, orderId: o.id, name: translator(ctx.app.settings.get('venue').language, 'print')('delivery.fee'), unitPrice: fee, qty: 1000, modifiers: [],
      taxShares: taxShares(countryOf(ctx.app), [{ taxClass: 'food', shareBp: 10_000 }], ctx.businessDate, ctx.app.settings.get('venue').venueType), createdBy: ctx.user?.id ?? null, createdAt: ctx.now,
    }).run();
  }
  ctx.db.update(deliveries).set({ fee, feeLineId }).where(eq(deliveries.orderId, o.id)).run();
  touch(ctx, now);
}

export function createDelivery(ctx: Ctx, id: string, input: z.output<typeof zNewDelivery>): NewDeliveryResult {
  ctx.require('orders.take');
  if (ctx.db.select({ id: deliveries.orderId }).from(deliveries).where(eq(deliveries.orderId, id)).get()) return { id, skipped: [] };
  if (input.type === 'delivery' && !input.address && !input.platform) throw new AppError('ADDRESS_REQUIRED');
  const customerId = bookEntry(ctx, input);
  const o = openOrder(ctx, { id, type: input.type, ...(customerId ? { customerId } : {}), guests: 0, note: input.note }, input.platform ? 'platform' : 'staff');
  ctx.db.insert(deliveries).values({ orderId: id, ...targetRow(ctx, input), createdAt: ctx.now }).run();
  setFee(ctx, o, input.fee);
  const skipped = input.repeatOf ? repeat(ctx, o, input.repeatOf) : [];
  if (input.callId) handleCall(ctx, input.callId, id);
  ctx.audit('delivery.create', 'order', id, { number: o.number, ...(input.platform ? { platform: input.platform } : {}) });
  ctx.emit('delivery', id);
  return { id, skipped };
}
/** Kişiyi ve adresi müşteri defterine ekler. Platformların verdiği geçici numaralar deftere girmez. */
function bookEntry(ctx: Ctx, input: z.output<typeof zNewDelivery>): string | null {
  const known = input.customerId ?? (input.phone && !input.platform ? findByPhone(ctx, input.phone) : null);
  const address = input.address && input.newAddressId ? { id: input.newAddressId, label: input.addressLabel, text: input.address, district: input.district, directions: input.directions, isDefault: false } : null;
  if (known) {
    const list = ctx.db.select().from(customerAddresses).where(eq(customerAddresses.customerId, known)).all();
    if (address && !input.platform && !list.some((a) => a.text === address.text && a.district === address.district)) {
      ctx.db.insert(customerAddresses).values({ ...address, customerId: known, isDefault: !list.length }).run();
      ctx.emit('customers', known);
    }
    return known;
  }
  if (!input.newCustomerId || !input.phone || input.platform) return null;
  saveCustomer(ctx, input.newCustomerId, zCustomer.parse({ name: input.customerName || normalizePhone(ctx.app, input.phone).display, phones: [input.phone], addresses: address ? [{ ...address, isDefault: true }] : [] }));
  return input.newCustomerId;
}
/** Eski siparişin ürünlerini bugünkü fiyatla ekler; satılamayanları atlar ve söyler. */
function repeat(ctx: Ctx, o: OrderRow, from: string): NewDeliveryResult['skipped'] {
  const skipped: NewDeliveryResult['skipped'] = [];
  linesOf(ctx, from).filter((l) => l.productId && l.qty > l.voidedQty).forEach((l) => {
    const line = { id: newId(), productId: l.productId as string, ...(l.portionId ? { portionId: l.portionId } : {}), qty: l.qty - l.voidedQty, modifiers: l.modifiers.map((m) => ({ id: m.id, qty: m.qty })), note: l.note };
    try {
      addLines(ctx, o, [line]);
    } catch (e) {
      if (!(e instanceof AppError)) throw e;
      skipped.push({ name: l.name, reason: e.code === 'SOLD_OUT' ? 'sold_out' : e.params?.entity === 'modifier' || e.code.startsWith('MODIFIER') ? 'options' : 'gone' });
    }
  });
  return skipped;
}

/** Satış ekranından açılmış gel-al siparişinin teslim kaydı ilk ihtiyaçta açılır. Kurye başkasının paketine dokunamaz. */
function getRow(ctx: Ctx, id: string): { o: OrderRow; d: Row } {
  const o = getOrder(ctx, id);
  let d = ctx.db.select().from(deliveries).where(eq(deliveries.orderId, id)).get();
  if (!dispatches(ctx) && (!d?.courierId || d.courierId !== myCourier(ctx)?.id)) throw new AppError('NOT_YOUR_DELIVERY', 403);
  if (!['delivery', 'takeaway'].includes(o.type) || !['open', 'closed'].includes(o.status)) throw conflict('ORDER_CLOSED');
  d ??= ctx.db.insert(deliveries).values({ orderId: id, status: kitchenStatus(linesOf(ctx, id)), createdAt: o.openedAt }).returning().get();
  return { o, d };
}

export function editDelivery(ctx: Ctx, id: string, input: Target): void {
  ctx.require('orders.take');
  const { o } = getRow(ctx, id);
  if (o.type === 'delivery' && !input.address && !input.platform) throw new AppError('ADDRESS_REQUIRED');
  ctx.db.update(deliveries).set(targetRow(ctx, input)).where(eq(deliveries.orderId, id)).run();
  if (o.status === 'open') setFee(ctx, o, input.fee);
  ctx.audit('delivery.edit', 'order', id, { number: o.number });
  if (o.status === 'open') touch(ctx, o);
  ctx.emit('delivery', id);
}

export function assign(ctx: Ctx, input: z.output<typeof zAssign>): void {
  ctx.require('orders.take');
  const c = input.courierId ? getCourier(ctx, input.courierId) : null;
  const numbers: number[] = [];
  for (const id of new Set(input.orderIds)) {
    const { o, d } = getRow(ctx, id);
    if (o.type !== 'delivery' || FINAL.includes(d.status)) throw conflict('DELIVERY_MOVED');
    const leaves = input.leave && d.status !== 'on_way';
    ctx.db.update(deliveries).set({ courierId: c?.id ?? null, assignedAt: c ? ctx.now : null, ...(leaves ? { status: 'on_way' as const, leftAt: ctx.now } : {}) }).where(eq(deliveries.orderId, id)).run();
    numbers.push(o.number);
    if (input.print) printSlip(ctx, id);
    ctx.emit('delivery', id);
  }
  ctx.audit('delivery.assign', 'courier', c?.id ?? null, { name: c?.name ?? null, orders: numbers, left: input.leave });
  if (c?.userId) {
    const t = translator(ctx.db.select({ l: users.language }).from(users).where(eq(users.id, c.userId)).get()?.l ?? ctx.app.settings.get('venue').language, 'delivery');
    ctx.after(() => ctx.app.push.notify({ userIds: [c.userId as string] }, { title: t('push.title', { count: numbers.length }), body: numbers.map((n) => `#${n}`).join(', '), tag: 'delivery', url: '/delivery' }));
  }
}

export function move(ctx: Ctx, id: string, to: DeliveryStatus): void {
  const { o, d } = getRow(ctx, id);
  if (d.status === to) return;
  if (!canMoveDelivery(d.status, to) || (to === 'on_way' && o.type !== 'delivery') || (!dispatches(ctx) && !['on_way', 'delivered'].includes(to))) throw conflict('DELIVERY_MOVED');
  // Kapıda para alındıysa hesap kapanmıştır; düzeltme iade veya ödeme değişikliğiyle yapılır.
  if (d.status === 'delivered' && ctx.db.select({ id: payments.id }).from(payments).innerJoin(bills, eq(bills.id, payments.billId)).where(and(eq(bills.orderId, id), isNotNull(payments.courierId))).get()) throw conflict('DELIVERY_PAID');
  ctx.db.update(deliveries).set({
    status: to, returnReason: '', deliveredAt: to === 'delivered' ? ctx.now : null, ...(to === 'on_way' ? { leftAt: d.leftAt ?? ctx.now } : to === 'delivered' ? {} : { leftAt: null }),
  }).where(eq(deliveries.orderId, id)).run();
  ctx.audit('delivery.move', 'order', id, { number: o.number, from: d.status, to });
  ctx.emit('delivery', id);
  ctx.emit('orders', id);
}

/** Teslim edildi. Kapıda ödeme alındıysa hesabı da kapatır; nakit kuryenin üstünde görünür. */
export async function deliver(ctx: Ctx, id: string, input: z.output<typeof zDeliver>): Promise<void> {
  const { o, d } = ctx.tx(() => getRow(ctx, id));
  const finish = () => move(ctx, id, 'delivered');
  const pay = input.payment;
  if (!pay || o.status === 'closed') return ctx.tx(finish);
  const own = !dispatches(ctx);
  const m = must(ctx.db.select().from(paymentMethods).where(eq(paymentMethods.id, pay.methodId)).get(), 'payment_method');
  if (!own) ctx.require('billing.pay');
  // Veresiye yazmak kuryenin işi değildir.
  if (own && m.kind === 'account') throw new AppError('BAD_METHOD');
  if (!canMoveDelivery(d.status, 'delivered')) throw conflict('DELIVERY_MOVED');
  const body = { billId: pay.billId, payments: [{ id: pay.id, methodId: pay.methodId, amount: pay.amount, tip: 0, tipFor: 'staff' as const, ...(o.type === 'delivery' && d.courierId ? { courierId: d.courierId } : {}) }], expectedTotal: pay.amount, allowPartial: false, printReceipt: input.receipt };
  await ctx.app.fiscal.settle(ctx, id, body, () => {
    const out = settle(ctx, id, body);
    finish();
    return out;
  });
  // Yazarkasalı kurulumda kaydı cihaz akışı yapar; teslim ayrıca işaretlenir.
  ctx.tx(finish);
}

export function returnDelivery(ctx: Ctx, id: string, reason: string): void {
  const { o, d } = getRow(ctx, id);
  if (!canMoveDelivery(d.status, 'returned')) throw conflict('DELIVERY_MOVED');
  ctx.db.update(deliveries).set({ status: 'returned', returnReason: reason, deliveredAt: ctx.now }).where(eq(deliveries.orderId, id)).run();
  ctx.audit('delivery.return', 'order', id, { number: o.number, reason });
  ctx.emit('delivery', id, { type: 'delivery_returned', data: { number: o.number, reason }, to: dispatchRoles(ctx) });
  ctx.emit('orders', id);
}

/** Paket fişi: açık siparişte hesap özeti, ödenmişte hesap dökümünün kopyası. İkisinde de adres ve ödeme durumu vardır. */
export function printSlip(ctx: Ctx, id: string): boolean {
  const { o } = getRow(ctx, id);
  if (o.status === 'closed') {
    const b = ctx.db.select({ id: bills.id }).from(bills).where(and(eq(bills.orderId, id), eq(bills.kind, 'sale'), isNull(bills.refundOfId))).orderBy(desc(bills.createdAt)).get();
    return b ? printBill(ctx, b.id, { copy: true }) : false;
  }
  const printerId = receiptPrinter(ctx);
  if (!printerId) return false;
  ctx.app.printing.enqueue(ctx, { printerId, kind: 'delivery', orderId: id, dedupeKey: `slip:${newId()}`, document: preBillDocument(ctx, o) });
  return true;
}
