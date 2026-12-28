import { index, integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';
import { id, ref, time } from '../../db/columns.ts';

export const areas = sqliteTable('areas', {
  id: id(),
  name: text().notNull(),
  color: text().notNull(),
  width: integer().notNull().default(1200),
  height: integer().notNull().default(720),
  sort: integer().notNull().default(0),
  archivedAt: time(),
});

export const TABLE_SHAPES = ['square', 'round', 'rect', 'booth', 'bar'] as const;
export const tables = sqliteTable('tables', {
  id: id(),
  areaId: ref().notNull().references(() => areas.id),
  name: text().notNull(),
  seats: integer().notNull().default(4),
  shape: text({ enum: TABLE_SHAPES }).notNull().default('square'),
  x: integer().notNull(),
  y: integer().notNull(),
  w: integer().notNull(),
  h: integer().notNull(),
  rotation: integer().notNull().default(0),
  /** Birleştirilen masa ana masayı gösterir; ayırınca boşalır. */
  joinedToId: ref(),
  /** QR kodunun gizli parçası; değişince eski basılı kod geçersiz olur. */
  qrToken: text().notNull().unique(),
  archivedAt: time(),
}, (t) => [index('tables_area').on(t.areaId)]);

/** Duvar, bitki, kasa gibi yalnızca görünen öğeler. */
export const DECOR_KINDS = ['wall', 'plant', 'counter', 'door', 'text'] as const;
export const decor = sqliteTable('decor', {
  id: id(),
  areaId: ref().notNull().references(() => areas.id),
  kind: text({ enum: DECOR_KINDS }).notNull(),
  label: text(),
  x: integer().notNull(),
  y: integer().notNull(),
  w: integer().notNull(),
  h: integer().notNull(),
  rotation: integer().notNull().default(0),
});
