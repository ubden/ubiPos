import { sqliteTable, text } from 'drizzle-orm/sqlite-core';
import { ref, time } from '../../db/columns.ts';

export const pushSubscriptions = sqliteTable('push_subscriptions', {
  endpoint: text().primaryKey(),
  p256dh: text().notNull(),
  auth: text().notNull(),
  userId: ref().notNull(),
  deviceId: ref().notNull(),
  createdAt: time().notNull(),
  failedAt: time(),
});
