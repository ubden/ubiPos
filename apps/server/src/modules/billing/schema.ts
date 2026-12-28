import { BILL_STATUSES, type TaxPart, type TaxShare } from '@qr/core';
import { index, integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';
import { bool, id, json, milli, money, ref, time } from '../../db/columns.ts';

export const PAYMENT_KINDS = ['cash', 'card', 'meal_card', 'transfer', 'account', 'platform'] as const;
export const paymentMethods = sqliteTable('payment_methods', {
  id: id(),
  key: text().unique(),
  name: text().notNull(),
  kind: text({ enum: PAYMENT_KINDS }).notNull(),
  opensDrawer: bool().notNull().default(false),
  active: bool().notNull().default(true),
  sort: integer().notNull().default(0),
});

/** Bir siparişin bir veya daha çok hesabı olur; ürüne göre bölünen her hesap ayrı belgedir. */
export const bills = sqliteTable('bills', {
  id: id(),
  orderId: ref().notNull(),
  number: integer().notNull(),
  businessDate: text().notNull(),
  status: text({ enum: BILL_STATUSES }).notNull(),
  kind: text({ enum: ['sale', 'refund'] }).notNull().default('sale'),
  refundOfId: ref(),
  subtotal: money().notNull(),
  discount: money().notNull(),
  comps: money().notNull(),
  total: money().notNull(),
  paid: money().notNull().default(0),
  tips: money().notNull().default(0),
  taxes: json<TaxPart[]>().notNull(),
  guestCount: integer().notNull().default(0),
  customerId: ref(),
  userId: ref(),
  waiterId: ref(),
  registerId: ref(),
  sessionId: ref(),
  createdAt: time().notNull(),
  closedAt: time(),
  reason: text().notNull().default(''),
  /** Eğitim kipinde alınan hesap ciroya ve mali kayda girmez. */
  training: bool().notNull().default(false),
}, (t) => [index('bills_order').on(t.orderId), index('bills_date').on(t.businessDate, t.status), index('bills_session').on(t.sessionId)]);

export const billLines = sqliteTable('bill_lines', {
  id: id(),
  billId: ref().notNull().references(() => bills.id),
  orderLineId: ref(),
  /** İade satırında, iade edilen hesap satırı. */
  refundOfId: ref(),
  productId: ref(),
  categoryId: ref(),
  name: text().notNull(),
  portionName: text(),
  qty: milli().notNull(),
  unitPrice: money().notNull(),
  list: money().notNull(),
  discount: money().notNull(),
  comp: money().notNull(),
  total: money().notNull(),
  taxShares: json<TaxShare[]>().notNull(),
}, (t) => [index('bill_lines_bill').on(t.billId), index('bill_lines_product').on(t.productId)]);

export const payments = sqliteTable('payments', {
  id: id(),
  billId: ref().notNull().references(() => bills.id),
  methodId: ref().notNull(),
  kind: text({ enum: PAYMENT_KINDS }).notNull(),
  methodName: text().notNull(),
  amount: money().notNull(),
  tendered: money(),
  change: money().notNull().default(0),
  tip: money().notNull().default(0),
  tipFor: text({ enum: ['staff', 'owner'] }).notNull().default('staff'),
  userId: ref(),
  sessionId: ref(),
  businessDate: text().notNull(),
  at: time().notNull(),
  reference: text(),
  /** Parayı kapıda alan kurye; nakit, kurye hesabı kapanınca kasaya girer. */
  courierId: ref(),
}, (t) => [index('payments_bill').on(t.billId), index('payments_date').on(t.businessDate, t.kind), index('payments_session').on(t.sessionId), index('payments_courier').on(t.courierId)]);
