import { index, integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';
import { id, json, ref, time } from '../../db/columns.ts';

/** Yazarkasaya veya TSE'ye giden her kayıt; silinmez, yalnız sonucu işlenir. */
export const fiscalRecords = sqliteTable('fiscal_records', {
  id: id(),
  adapter: text().notNull(),
  kind: text({ enum: ['order_open', 'order_lines', 'sale', 'refund', 'day_close', 'transfer', 'cash'] }).notNull(),
  status: text({ enum: ['pending', 'ok', 'failed', 'offline'] }).notNull(),
  orderId: ref(),
  billId: ref(),
  /** Cihazın verdiği belge veya işlem numarası. */
  documentNo: text(),
  processType: text(),
  processData: text(),
  signature: json<Record<string, unknown>>(),
  request: json<unknown>(),
  response: json<unknown>(),
  error: text(),
  startedAt: time().notNull(),
  finishedAt: time(),
  businessDate: text().notNull(),
  attempts: integer().notNull().default(0),
}, (t) => [index('fiscal_order').on(t.orderId), index('fiscal_bill').on(t.billId), index('fiscal_status').on(t.status), index('fiscal_date').on(t.businessDate)]);

/** Mali cihaz kesintileri: başlangıç, bitiş ve neden kayıt altında tutulur. */
export const fiscalOutages = sqliteTable('fiscal_outages', {
  id: id(),
  adapter: text().notNull(),
  reason: text().notNull(),
  startedAt: time().notNull(),
  endedAt: time(),
});
