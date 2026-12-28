import type { PrintDocument } from '@ubipos/contracts';
import { index, integer, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';
import { bool, id, json, ref, time } from '../../db/columns.ts';

export const printers = sqliteTable('printers', {
  id: id(),
  name: text().notNull(),
  kind: text({ enum: ['network', 'windows', 'virtual'] }).notNull(),
  /** Ağ: "192.168.1.50:9100", Windows: yazıcı adı. */
  address: text().notNull().default(''),
  widthDots: integer().notNull().default(576),
  mode: text({ enum: ['raster', 'text'] }).notNull().default('raster'),
  /** Metin kipinde ESC t numarası ve kod sayfası. */
  codePageId: integer(),
  codePage: text(),
  cutter: bool().notNull().default(true),
  buzzer: bool().notNull().default(false),
  drawer: bool().notNull().default(false),
  /** DLE EOT durum sorgusunu yanıtlıyor mu; ucuz modeller yanıtlamayabilir. */
  reportsStatus: bool().notNull().default(false),
  fallbackId: ref(),
  copies: integer().notNull().default(1),
  archivedAt: time(),
});

export const PRINT_STATES = ['queued', 'sending', 'sent', 'unknown', 'failed', 'cancelled'] as const;
export const printJobs = sqliteTable('print_jobs', {
  id: id(),
  printerId: ref().notNull().references(() => printers.id),
  /** Gönderildiği asıl yazıcı; yedeğe yönlenince ikisi farklı olur. */
  originalPrinterId: ref().notNull(),
  kind: text().notNull(),
  dedupeKey: text().notNull(),
  document: json<PrintDocument>().notNull(),
  state: text({ enum: PRINT_STATES }).notNull().default('queued'),
  attempts: integer().notNull().default(0),
  nextTryAt: time().notNull(),
  error: text(),
  isCopy: bool().notNull().default(false),
  orderId: ref(),
  createdAt: time().notNull(),
  sentAt: time(),
}, (t) => [uniqueIndex('print_dedupe').on(t.dedupeKey), index('print_state').on(t.state, t.nextTryAt), index('print_created').on(t.createdAt)]);
