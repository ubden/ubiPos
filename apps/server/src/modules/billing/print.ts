import type { PrintBlock } from '@ubipos/contracts';
import { computeBill, newId, sum, taxShares } from '@ubipos/core';
import { and, asc, eq, isNull } from 'drizzle-orm';
import { countryOf, type Ctx } from '../../kernel/app.ts';
import { must } from '../../kernel/errors.ts';
import { billDocument, formatter, type Look } from '../../integrations/printing/documents.ts';
import { printers } from '../../integrations/printing/schema.ts';
import { users } from '../auth/schema.ts';
import { registers } from '../cash/schema.ts';
import { portions, products } from '../catalog/schema.ts';
import { customers } from '../customers/schema.ts';
import { deliveryParty } from '../delivery/party.ts';
import { orderLines, orders } from '../orders/schema.ts';
import { dueTotals, openQty, type OrderRow, unitWithModifiers } from '../orders/totals.ts';
import { billLines, bills, paymentMethods, payments } from './schema.ts';

/** Bu cihazın kasasına bağlı fiş yazıcısı; yoksa ilk kasanınki, o da yoksa ilk yazıcı. */
export function receiptPrinter(ctx: Ctx, wanted?: string | null): string | null {
  if (wanted) return wanted;
  const list = ctx.db.select().from(registers).where(isNull(registers.archivedAt)).orderBy(asc(registers.sort)).all();
  const reg = list.find((r) => r.id === ctx.device?.registerId) ?? list[0];
  return reg?.receiptPrinterId ?? ctx.db.select({ id: printers.id }).from(printers).where(isNull(printers.archivedAt)).get()?.id ?? null;
}
const userName = (ctx: Ctx, id: string | null) => (id ? (ctx.db.select({ name: users.name }).from(users).where(eq(users.id, id)).get()?.name ?? null) : null);

export function preBillDocument(ctx: Ctx, o: OrderRow) {
  const ls = ctx.db.select().from(orderLines).where(eq(orderLines.orderId, o.id)).orderBy(asc(orderLines.createdAt)).all().filter((l) => openQty(l) > 0);
  const totals = dueTotals(o, ls);
  const open = ctx.db.select().from(bills).where(and(eq(bills.orderId, o.id), eq(bills.status, 'open'))).get();
  // Aynı ürünün satırları hesapta tek satırda toplanır; misafir "3 çay" görür.
  const merged = new Map<string, Parameters<typeof billDocument>[2]['lines'][number]>();
  ls.forEach((l, i) => {
    const mods = l.modifiers.map((m) => (m.qty > 1 ? `${m.qty}× ${m.name}` : m.name));
    const key = [l.productId, l.portionId, l.name, unitWithModifiers(l), l.comped, mods.join('|')].join('~');
    const t = totals.lines[i];
    const row = merged.get(key);
    if (row) {
      row.qty += openQty(l);
      row.list += t?.list ?? 0;
      row.total += t?.total ?? 0;
    } else merged.set(key, { name: l.name, portion: l.portionName, qty: openQty(l), list: t?.list ?? 0, total: t?.total ?? 0, comped: l.comped, modifiers: mods });
  });
  return billDocument(ctx.app, formatter(ctx.app), {
    kind: 'pre_bill', billNo: null, orderNo: o.number, table: o.tableName, type: o.type, waiter: userName(ctx, o.waiterId), cashier: null, guests: o.guests, at: ctx.now,
    lines: [...merged.values()], totals, payments: [], paidBefore: open?.paid ?? 0, account: null, training: ctx.app.fiscal.training, customer: deliveryParty(ctx, o.id, totals.total - (open?.paid ?? 0)),
  });
}
export function printPreBill(ctx: Ctx, o: OrderRow, printerId?: string): boolean {
  const target = receiptPrinter(ctx, printerId);
  if (!target) return false;
  ctx.app.printing.enqueue(ctx, { printerId: target, kind: 'pre_bill', orderId: o.id, dedupeKey: `pre:${newId()}`, document: preBillDocument(ctx, o) });
  ctx.audit('order.pre_bill', 'order', o.id, { number: o.number, table: o.tableName });
  return true;
}

export function receiptDocument(ctx: Ctx, billId: string, opts: { openDrawer?: boolean; fiscal?: { blocks: PrintBlock[]; isFiscal: boolean } } = {}) {
  const b = must(ctx.db.select().from(bills).where(eq(bills.id, billId)).get(), 'bill');
  const o = must(ctx.db.select().from(orders).where(eq(orders.id, b.orderId)).get(), 'order');
  const ls = ctx.db.select({ b: billLines, l: orderLines }).from(billLines).leftJoin(orderLines, eq(orderLines.id, billLines.orderLineId)).where(eq(billLines.billId, b.id)).all();
  const ps = ctx.db.select().from(payments).where(eq(payments.billId, b.id)).orderBy(asc(payments.at)).all();
  const onAccount = ps.some((p) => p.kind === 'account') && b.customerId ? ctx.db.select({ name: customers.name }).from(customers).where(eq(customers.id, b.customerId)).get()?.name : null;
  const extra = opts.fiscal ?? ctx.app.fiscal.receiptBlocks(ctx, b.id);
  // Yöntemi düzeltilen ödeme artı ve eksi satır bırakır; fişte yalnızca sonuç görünür.
  const net = [...Map.groupBy(ps, (p) => p.methodId).values()].map((g) => ({ name: g[0]?.methodName ?? '', amount: sum(g.map((p) => p.amount)), tendered: g[0]?.tendered ?? null, change: sum(g.map((p) => p.change)), tip: sum(g.map((p) => p.tip)) })).filter((p) => p.amount !== 0 || p.tip !== 0);
  return billDocument(ctx.app, formatter(ctx.app), {
    kind: b.kind === 'refund' ? 'refund' : 'receipt', billNo: b.number, orderNo: o.number, table: o.tableName, type: o.type, waiter: userName(ctx, b.waiterId), cashier: userName(ctx, b.userId), guests: o.guests, at: b.closedAt ?? b.createdAt,
    lines: ls.map(({ b: x, l }) => ({ name: x.name, portion: x.portionName, qty: x.qty, list: x.list, total: x.total, comped: x.comp !== 0, modifiers: (l?.modifiers ?? []).map((m) => m.name) })),
    totals: { subtotal: b.subtotal, lineDiscounts: 0, billDiscount: b.discount, comps: b.comps, total: b.total, taxes: b.taxes },
    payments: net, paidBefore: 0, account: onAccount ?? null, training: b.training, fiscal: extra.blocks, isFiscal: extra.isFiscal, openDrawer: opts.openDrawer ?? false, customer: b.kind === 'sale' ? deliveryParty(ctx, o.id, null) : null,
  });
}
/** Şablon önizlemesi: menüdeki ilk ürünlerle örnek bir satış. */
export function sampleBill(ctx: Ctx, kind: 'receipt' | 'pre_bill', look: Look) {
  const items = ctx.db.select({ name: products.name, price: portions.price, taxClass: products.taxClass }).from(products).innerJoin(portions, eq(portions.productId, products.id))
    .where(and(isNull(products.archivedAt), isNull(portions.archivedAt), eq(portions.isDefault, true))).orderBy(asc(products.sort)).limit(3).all();
  const f = formatter(ctx.app);
  const rows = (items.length ? items : [{ name: f.t('test.title'), price: 10_000, taxClass: 'food' as const }]).map((p, i) => ({ ...p, qty: i === 0 ? 2000 : 1000 }));
  const totals = computeBill(rows.map((r, i) => ({ id: String(i), unitPrice: r.price, qty: r.qty, taxShares: taxShares(countryOf(ctx.app), [{ taxClass: r.taxClass, shareBp: 10_000 }], ctx.businessDate, look.venue.venueType) })));
  const cash = ctx.db.select({ name: paymentMethods.name }).from(paymentMethods).where(eq(paymentMethods.kind, 'cash')).get()?.name ?? '';
  return billDocument(ctx.app, f, {
    kind, billNo: kind === 'receipt' ? 128 : null, orderNo: 57, table: '4', type: 'dine_in', waiter: ctx.user?.name ?? null, cashier: null, guests: 2, at: ctx.now,
    lines: rows.map((r, i) => ({ name: r.name, portion: null, qty: r.qty, list: totals.lines[i]?.list ?? 0, total: totals.lines[i]?.total ?? 0, comped: false, modifiers: [] })),
    totals, payments: kind === 'receipt' ? [{ name: cash, amount: totals.total, tendered: totals.total, change: 0, tip: 0 }] : [], paidBefore: 0, account: null, training: false,
  }, look);
}
export function printBill(ctx: Ctx, billId: string, opts: { copy?: boolean; openDrawer?: boolean; printerId?: string | undefined } = {}): boolean {
  const target = receiptPrinter(ctx, opts.printerId);
  if (!target) return false;
  ctx.app.printing.enqueue(ctx, {
    printerId: target, kind: 'receipt', dedupeKey: opts.copy ? `bill:${billId}:${newId()}` : `bill:${billId}`, isCopy: opts.copy ?? false, document: receiptDocument(ctx, billId, { openDrawer: opts.openDrawer ?? false }),
  });
  return true;
}
/** Fiş basılmasa da nakit ödemede çekmece açılır. */
export function kickDrawer(ctx: Ctx): void {
  const target = receiptPrinter(ctx);
  if (target) ctx.app.printing.enqueue(ctx, { printerId: target, kind: 'drawer', dedupeKey: `drawer:${newId()}`, document: { title: 'drawer', lang: 'en', blocks: [], openDrawer: true } });
}
