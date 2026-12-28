import { index, integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';
import { id, json, time } from '../../db/columns.ts';

export interface MailAttachment { filename: string; base64: string }
/** Gönderilecek e-postalar; internet yokken bekler, sonra gider. */
export const mails = sqliteTable('mails', {
  id: id(),
  to: json<string[]>().notNull(),
  subject: text().notNull(),
  text: text().notNull(),
  html: text().notNull().default(''),
  attachments: json<MailAttachment[]>().notNull().default([]),
  state: text({ enum: ['queued', 'sent', 'failed'] }).notNull().default('queued'),
  attempts: integer().notNull().default(0),
  nextTryAt: time().notNull(),
  error: text(),
  createdAt: time().notNull(),
  sentAt: time(),
}, (t) => [index('mails_state').on(t.state, t.nextTryAt)]);
