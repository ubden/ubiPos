import type { DaySummary } from '@ubipos/contracts';
import { index, integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';
import { bool, id, json, money, ref, time } from '../../db/columns.ts';

export const registers = sqliteTable('registers', {
  id: id(),
  name: text().notNull(),
  receiptPrinterId: ref(),
  sort: integer().notNull().default(0),
  archivedAt: time(),
});

export const cashSessions = sqliteTable('cash_sessions', {
  id: id(),
  registerId: ref().notNull().references(() => registers.id),
  openedBy: ref().notNull(),
  openedAt: time().notNull(),
  openingFloat: money().notNull(),
  closedBy: ref(),
  closedAt: time(),
  expected: money(),
  counted: money(),
  countDetail: json<Record<string, number>>(),
  note: text().notNull().default(''),
  businessDate: text().notNull(),
  closureId: ref(),
}, (t) => [index('sessions_open').on(t.closedAt, t.registerId)]);

export const cashMovements = sqliteTable('cash_movements', {
  id: id(),
  sessionId: ref().notNull().references(() => cashSessions.id),
  kind: text({ enum: ['expense', 'in', 'out', 'bank', 'courier'] }).notNull(),
  /** Kasaya giren artı, çıkan eksidir. */
  amount: money().notNull(),
  category: text().notNull().default(''),
  note: text().notNull().default(''),
  userId: ref(),
  at: time().notNull(),
  businessDate: text().notNull(),
}, (t) => [index('movements_session').on(t.sessionId), index('movements_date').on(t.businessDate)]);

/** Gün sonu; numarası boşluksuz artar ve kayıt değişmez. */
export const dayClosures = sqliteTable('day_closures', {
  id: id(),
  zNumber: integer().notNull().unique(),
  businessDate: text().notNull(),
  fromAt: time().notNull(),
  toAt: time().notNull(),
  summary: json<DaySummary>().notNull(),
  closedBy: ref(),
  createdAt: time().notNull(),
  training: bool().notNull().default(false),
});
