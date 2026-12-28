import { index, integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';
import { id, json, ref, time } from '../../db/columns.ts';

export const settings = sqliteTable('settings', {
  key: text().primaryKey(),
  value: json<unknown>().notNull(),
  updatedAt: time().notNull(),
});

/** Aynı komut iki kez gelirse ikinci kez işlenmez, ilk yanıt döner. */
export const idempotency = sqliteTable('idempotency', {
  key: text().primaryKey(),
  route: text().notNull(),
  response: json<unknown>(),
  createdAt: time().notNull(),
}, (t) => [index('idempotency_created').on(t.createdAt)]);

/** Yalnızca eklenir; güncelleme ve silme veritabanı tetikleyicisiyle engellenir. */
export const auditLog = sqliteTable('audit_log', {
  seq: integer().primaryKey({ autoIncrement: true }),
  at: time().notNull(),
  businessDate: text().notNull(),
  userId: ref(),
  userName: text(),
  approverId: ref(),
  approverName: text(),
  deviceId: ref(),
  action: text().notNull(),
  entity: text().notNull(),
  entityId: text(),
  details: json<Record<string, unknown>>(),
}, (t) => [index('audit_entity').on(t.entity, t.entityId), index('audit_date').on(t.businessDate, t.action)]);

export const counters = sqliteTable('counters', { key: text().primaryKey(), value: integer().notNull() });

export const files = sqliteTable('files', {
  id: id(),
  mime: text().notNull(),
  size: integer().notNull(),
  name: text().notNull(),
  createdAt: time().notNull(),
});
