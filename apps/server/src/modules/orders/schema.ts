import type { LineModifier } from '@ubipos/contracts';
import { ORDER_STATUSES, ORDER_TYPES, TICKET_STATUSES, type TaxShare } from '@ubipos/core';
import { sql } from 'drizzle-orm';
import { index, integer, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';
import { bool, id, json, milli, money, ref, time } from '../../db/columns.ts';

export const orders = sqliteTable('orders', {
  id: id(),
  /** Gün içi sıra numarası; mutfakta ve pakette söylenen numara. */
  number: integer().notNull(),
  businessDate: text().notNull(),
  type: text({ enum: ORDER_TYPES }).notNull(),
  status: text({ enum: ORDER_STATUSES }).notNull().default('open'),
  source: text({ enum: ['staff', 'guest', 'platform'] }).notNull().default('staff'),
  tableId: ref(),
  tableName: text(),
  customerId: ref(),
  waiterId: ref(),
  guests: integer().notNull().default(0),
  note: text().notNull().default(''),
  discount: json<{ kind: 'percent'; bp: number } | { kind: 'amount'; amount: number }>(),
  discountReason: text(),
  mergedIntoId: ref(),
  billRequestedAt: time(),
  openedAt: time().notNull(),
  closedAt: time(),
  /** Her değişiklikte artar; ekranlar eski görüntüyü fark eder. */
  version: integer().notNull().default(1),
}, (t) => [
  index('orders_open').on(t.status, t.tableId),
  uniqueIndex('orders_one_open_per_table').on(t.tableId).where(sql`status = 'open' and table_id is not null`),
  index('orders_date').on(t.businessDate, t.status),
  index('orders_customer').on(t.customerId),
  index('orders_discounted').on(t.id).where(sql`discount is not null`),
]);

export const orderLines = sqliteTable('order_lines', {
  id: id(),
  orderId: ref().notNull().references(() => orders.id),
  productId: ref(),
  portionId: ref(),
  categoryId: ref(),
  stationId: ref(),
  /** Ürün sonradan değişse bile adisyon değişmez: ad ve fiyat satıra kopyalanır. */
  name: text().notNull(),
  portionName: text(),
  portionFactor: milli().notNull().default(1000),
  unitPrice: money().notNull(),
  /** Saatli indirim uygulandıysa indirimsiz fiyat. */
  listPrice: money(),
  qty: milli().notNull(),
  voidedQty: milli().notNull().default(0),
  billedQty: milli().notNull().default(0),
  comped: bool().notNull().default(false),
  discount: money().notNull().default(0),
  modifiers: json<LineModifier[]>().notNull(),
  taxShares: json<TaxShare[]>().notNull(),
  note: text().notNull().default(''),
  course: integer().notNull().default(1),
  status: text({ enum: ['draft', 'held', 'sent'] }).notNull().default('draft'),
  /** Mutfak fişinin durumu; masa ve garson ekranı fişe bakmadan görür. */
  kitchen: text({ enum: TICKET_STATUSES }),
  sentAt: time(),
  createdBy: ref(),
  createdAt: time().notNull(),
  /** Masa birleştirmede satırın geldiği sipariş; geri ayırmak için. */
  originOrderId: ref(),
  splitFromId: ref(),
}, (t) => [
  index('lines_order').on(t.orderId),
  index('lines_product').on(t.productId),
  // Yalnız indirimli saatte satılan ve seçeneği olan satırlar; indirim ve kâr raporu bütün satırları taramaz.
  index('lines_promo').on(t.orderId, t.listPrice, t.unitPrice, t.billedQty, t.comped).where(sql`list_price is not null`),
  index('lines_modified').on(t.orderId, t.productId, t.categoryId, t.portionName, t.portionFactor, t.billedQty, t.modifiers).where(sql`modifiers <> '[]'`),
  // Mutfak fişi ilerleyince bölünmüş satırlar da bulunur; dizin olmazsa her dokunuş bütün satırları tarar.
  index('lines_split').on(t.splitFromId).where(sql`split_from_id is not null`),
  // İndirim raporu bölünmüş veya kendi indirimi olan satırı buradan tanır.
  index('lines_adjusted').on(t.id, t.splitFromId, t.discount, t.qty, t.voidedQty).where(sql`split_from_id is not null or discount <> 0`),
]);

/** Gönderilmiş satırda yapılan her düzeltme ayrı kayıttır. */
export const lineEvents = sqliteTable('line_events', {
  id: id(),
  orderId: ref().notNull().references(() => orders.id),
  lineId: ref().notNull().references(() => orderLines.id),
  kind: text({ enum: ['void', 'comp', 'uncomp', 'discount', 'move', 'price'] }).notNull(),
  qty: milli().notNull(),
  amount: money().notNull(),
  reason: text().notNull().default(''),
  userId: ref(),
  approverId: ref(),
  at: time().notNull(),
  businessDate: text().notNull(),
}, (t) => [index('line_events_date').on(t.businessDate, t.kind), index('line_events_order').on(t.orderId, t.kind, t.lineId, t.at)]);
