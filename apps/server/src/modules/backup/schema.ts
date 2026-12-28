import type { BackupTarget } from '@ubipos/contracts';
import { integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';
import { bool, id, json, time } from '../../db/columns.ts';

/** Yedeğin ikinci kopyası: klasör/USB, ağdaki NAS (SMB) veya S3 uyumlu bulut. */
export const backupTargets = sqliteTable('backup_targets', {
  id: id(),
  name: text().notNull(),
  kind: text({ enum: ['folder', 'smb', 's3'] }).notNull(),
  active: bool().notNull().default(true),
  keep: integer().notNull().default(30),
  config: json<BackupTarget['config']>().notNull(),
  /** Şifreli parola veya gizli anahtar. */
  secret: text().notNull().default(''),
  lastOkAt: time(),
  lastFile: text(),
  error: text(),
  errorAt: time(),
  createdAt: time().notNull(),
});
