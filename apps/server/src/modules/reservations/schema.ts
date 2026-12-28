import { RESERVATION_STATUSES } from '@ubipos/core';
import { index, integer, primaryKey, sqliteTable, text } from 'drizzle-orm/sqlite-core';
import { id, ref, time } from '../../db/columns.ts';

export const reservations = sqliteTable('reservations', {
  id: id(),
  name: text().notNull(),
  phone: text().notNull().default(''),
  normalized: text().notNull().default(''),
  customerId: ref(),
  guests: integer().notNull(),
  startAt: time().notNull(),
  endAt: time().notNull(),
  status: text({ enum: RESERVATION_STATUSES }).notNull(),
  note: text().notNull().default(''),
  source: text({ enum: ['staff', 'phone', 'guest'] }).notNull().default('staff'),
  orderId: ref(),
  /** Misafirin geldiği an. */
  seatedAt: time(),
  /** "Geldi" diyerek oturtan kişi; masaya doğrudan adisyon açıldıysa boştur. */
  seatedBy: ref(),
  cancelReason: text().notNull().default(''),
  createdBy: ref(),
  createdAt: time().notNull(),
  updatedAt: time().notNull(),
}, (t) => [index('reservations_start').on(t.startAt, t.status), index('reservations_order').on(t.orderId), index('reservations_phone').on(t.normalized)]);

export const reservationTables = sqliteTable('reservation_tables', {
  reservationId: ref().notNull().references(() => reservations.id),
  tableId: ref().notNull(),
}, (t) => [primaryKey({ columns: [t.reservationId, t.tableId] }), index('reservation_tables_table').on(t.tableId)]);

export const waitlist = sqliteTable('waitlist', {
  id: id(),
  name: text().notNull(),
  phone: text().notNull().default(''),
  guests: integer().notNull(),
  note: text().notNull().default(''),
  quotedMinutes: integer(),
  status: text({ enum: ['waiting', 'called', 'seated', 'left'] }).notNull().default('waiting'),
  createdAt: time().notNull(),
  updatedAt: time().notNull(),
});
