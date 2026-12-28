import { DELIVERY_STATUSES } from '@ubipos/core';
import { index, sqliteTable, text } from 'drizzle-orm/sqlite-core';
import { bool, id, money, ref, time } from '../../db/columns.ts';

export const couriers = sqliteTable('couriers', {
  id: id(),
  name: text().notNull(),
  phone: text().notNull().default(''),
  userId: ref(),
  active: bool().notNull().default(true),
});

export const deliveries = sqliteTable('deliveries', {
  orderId: text().primaryKey(),
  status: text({ enum: DELIVERY_STATUSES }).notNull().default('new'),
  customerName: text().notNull().default(''),
  phone: text().notNull().default(''),
  address: text().notNull().default(''),
  district: text().notNull().default(''),
  directions: text().notNull().default(''),
  courierId: ref().references(() => couriers.id),
  platform: text().notNull().default(''),
  platformRef: text().notNull().default(''),
  expectedMethodId: ref(),
  fee: money().notNull().default(0),
  /** Ücretin adisyondaki satırı. */
  feeLineId: ref(),
  promisedAt: time(),
  assignedAt: time(),
  leftAt: time(),
  deliveredAt: time(),
  returnReason: text().notNull().default(''),
  settlementId: ref(),
  createdAt: time().notNull(),
}, (t) => [index('deliveries_status').on(t.status), index('deliveries_courier').on(t.courierId, t.settlementId)]);

/** Kuryenin topladığı parayı kasaya teslim etmesi. */
export const courierSettlements = sqliteTable('courier_settlements', {
  id: id(),
  courierId: ref().notNull().references(() => couriers.id),
  expected: money().notNull(),
  received: money().notNull(),
  sessionId: ref(),
  userId: ref(),
  note: text().notNull().default(''),
  at: time().notNull(),
  businessDate: text().notNull(),
});
