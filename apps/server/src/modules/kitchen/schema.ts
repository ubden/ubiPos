import type { TicketItem } from '@ubipos/contracts';
import { TICKET_STATUSES } from '@ubipos/core';
import { index, integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';
import { id, json, ref, time } from '../../db/columns.ts';

/** Mutfağa giden her gönderim yeni bir fiştir; eskisi değiştirilmez. Ekran ve yazıcı aynı fişten beslenir. */
export const kitchenTickets = sqliteTable('kitchen_tickets', {
  id: id(),
  number: integer().notNull(),
  businessDate: text().notNull(),
  orderId: ref().notNull(),
  stationId: ref().notNull(),
  kind: text({ enum: ['order', 'void', 'move'] }).notNull().default('order'),
  course: integer().notNull().default(1),
  status: text({ enum: TICKET_STATUSES }).notNull(),
  title: text().notNull(),
  subtitle: text().notNull().default(''),
  items: json<TicketItem[]>().notNull(),
  createdBy: ref(),
  createdAt: time().notNull(),
  firedAt: time(),
  readyAt: time(),
  servedAt: time(),
}, (t) => [index('tickets_status').on(t.status, t.stationId), index('tickets_order').on(t.orderId), index('tickets_date').on(t.businessDate)]);
