import type { GuestOrderLine } from '@ubipos/contracts';
import { index, sqliteTable, text } from 'drizzle-orm/sqlite-core';
import { id, json, ref, time } from '../../db/columns.ts';

/** Misafirin telefondan gönderdiği sipariş; personel onaylayana kadar adisyona girmez. */
export const guestOrders = sqliteTable('guest_orders', {
  id: id(),
  tableId: ref().notNull(),
  guestToken: text().notNull(),
  status: text({ enum: ['pending', 'accepted', 'rejected'] }).notNull().default('pending'),
  lines: json<GuestOrderLine[]>().notNull(),
  note: text().notNull().default(''),
  orderId: ref(),
  createdAt: time().notNull(),
  decidedAt: time(),
  decidedBy: ref(),
  rejectReason: text().notNull().default(''),
}, (t) => [index('guest_orders_status').on(t.status, t.createdAt), index('guest_orders_guest').on(t.guestToken)]);

export const serviceCalls = sqliteTable('service_calls', {
  id: id(),
  tableId: ref().notNull(),
  kind: text({ enum: ['waiter', 'bill'] }).notNull(),
  note: text().notNull().default(''),
  createdAt: time().notNull(),
  answeredAt: time(),
  answeredBy: ref(),
}, (t) => [index('service_calls_open').on(t.answeredAt, t.createdAt)]);
