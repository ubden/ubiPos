import type { Permission } from '@ubipos/contracts';
import { index, integer, primaryKey, sqliteTable, text } from 'drizzle-orm/sqlite-core';
import { bool, id, json, ref, time } from '../../db/columns.ts';

export const roles = sqliteTable('roles', {
  id: id(),
  /** Hazır roller çevrilebilir anahtar taşır; elle eklenenlerde boştur. */
  key: text().unique(),
  name: text().notNull(),
  permissions: json<Permission[]>().notNull(),
  sort: integer().notNull().default(0),
});

export const users = sqliteTable('users', {
  id: id(),
  name: text().notNull(),
  color: text().notNull(),
  roleId: ref().notNull().references(() => roles.id),
  pinHash: text().notNull(),
  /** Giriş ekranı son hanede kendiliğinden dener. */
  pinLength: integer().notNull().default(4),
  language: text(),
  active: bool().notNull().default(true),
  isOwner: bool().notNull().default(false),
  /** Kişiye özel istisnalar: rolün üstüne eklenir veya çıkarılır. */
  grants: json<Permission[]>().notNull(),
  denies: json<Permission[]>().notNull(),
  failedPins: integer().notNull().default(0),
  lockedUntil: time(),
  createdAt: time().notNull(),
});

export const DEVICE_MODES = ['register', 'waiter', 'kitchen', 'terminal'] as const;
export const devices = sqliteTable('devices', {
  id: id(),
  name: text().notNull(),
  mode: text({ enum: DEVICE_MODES }).notNull(),
  tokenHash: text().notNull().unique(),
  stationId: ref(),
  registerId: ref(),
  createdAt: time().notNull(),
  lastSeenAt: time(),
  revokedAt: time(),
});

export const pairings = sqliteTable('pairings', {
  codeHash: text().primaryKey(),
  mode: text({ enum: DEVICE_MODES }).notNull(),
  name: text().notNull(),
  stationId: ref(),
  createdBy: ref(),
  expiresAt: time().notNull(),
});

export const sessions = sqliteTable('sessions', {
  tokenHash: text().primaryKey(),
  userId: ref().notNull().references(() => users.id),
  deviceId: ref().notNull().references(() => devices.id),
  createdAt: time().notNull(),
  lastSeenAt: time().notNull(),
  expiresAt: time().notNull(),
}, (t) => [index('sessions_user').on(t.userId)]);

/** Yönetici PIN'iyle alınan, tek kullanımlık ve kısa ömürlü onay. */
export const approvals = sqliteTable('approvals', {
  tokenHash: text().primaryKey(),
  approverId: ref().notNull().references(() => users.id),
  permission: text().$type<Permission>().notNull(),
  expiresAt: time().notNull(),
  usedAt: time(),
});

export const userAreas = sqliteTable('user_areas', {
  userId: ref().notNull().references(() => users.id),
  areaId: ref().notNull(),
}, (t) => [primaryKey({ columns: [t.userId, t.areaId] })]);
