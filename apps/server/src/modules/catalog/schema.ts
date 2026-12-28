import type { ClassShare, TaxClass } from '@ubipos/core';
import type { Allergen, LayoutPage, Translations } from '@ubipos/contracts';
import { index, integer, primaryKey, sqliteTable, text } from 'drizzle-orm/sqlite-core';
import { bool, id, json, milli, money, ref, time } from '../../db/columns.ts';

export const stations = sqliteTable('stations', {
  id: id(),
  name: text().notNull(),
  color: text().notNull(),
  printerId: ref(),
  /** Mutfak ekranında gösterilsin mi (yalnız yazıcı kullanan istasyonlar için kapatılır). */
  showOnScreen: bool().notNull().default(true),
  warnAfterMin: integer().notNull().default(10),
  lateAfterMin: integer().notNull().default(20),
  sort: integer().notNull().default(0),
  archivedAt: time(),
});

export const categories = sqliteTable('categories', {
  id: id(),
  name: text().notNull(),
  color: text().notNull(),
  icon: text(),
  imageId: ref(),
  stationId: ref().references(() => stations.id),
  translations: json<Translations>().notNull(),
  sort: integer().notNull().default(0),
  showOnQr: bool().notNull().default(true),
  /** Yalnızca belirli saatlerde görünür (dakika). */
  fromMin: integer(),
  toMin: integer(),
  archivedAt: time(),
});

export const products = sqliteTable('products', {
  id: id(),
  categoryId: ref().notNull().references(() => categories.id),
  name: text().notNull(),
  shortName: text(),
  description: text().notNull().default(''),
  translations: json<Translations>().notNull(),
  imageId: ref(),
  color: text(),
  barcode: text(),
  taxClass: text().$type<TaxClass>().notNull(),
  /** Menülerde yemek/içecek payı; boşsa taxClass tek başına geçerlidir. */
  taxSplit: json<ClassShare[]>(),
  stationId: ref().references(() => stations.id),
  allergens: json<Allergen[]>().notNull(),
  tags: json<string[]>().notNull(),
  calories: integer(),
  prepMinutes: integer(),
  defaultCourse: integer(),
  soldOut: bool().notNull().default(false),
  showOnQr: bool().notNull().default(true),
  featured: bool().notNull().default(false),
  openPrice: bool().notNull().default(false),
  sort: integer().notNull().default(0),
  archivedAt: time(),
}, (t) => [index('products_category').on(t.categoryId), index('products_barcode').on(t.barcode)]);

export const portions = sqliteTable('portions', {
  id: id(),
  productId: ref().notNull().references(() => products.id),
  name: text().notNull(),
  price: money().notNull(),
  takeawayPrice: money(),
  deliveryPrice: money(),
  /** Reçete çarpanı: 1½ porsiyon = 1500. */
  factor: milli().notNull().default(1000),
  isDefault: bool().notNull().default(false),
  sort: integer().notNull().default(0),
  archivedAt: time(),
}, (t) => [index('portions_product').on(t.productId)]);

export const modifierGroups = sqliteTable('modifier_groups', {
  id: id(),
  name: text().notNull(),
  translations: json<Translations>().notNull(),
  min: integer().notNull().default(0),
  max: integer().notNull().default(1),
  sort: integer().notNull().default(0),
  archivedAt: time(),
});

export const modifiers = sqliteTable('modifiers', {
  id: id(),
  groupId: ref().notNull().references(() => modifierGroups.id),
  name: text().notNull(),
  translations: json<Translations>().notNull(),
  price: money().notNull().default(0),
  isDefault: bool().notNull().default(false),
  sort: integer().notNull().default(0),
  archivedAt: time(),
}, (t) => [index('modifiers_group').on(t.groupId)]);

export const productModifierGroups = sqliteTable('product_modifier_groups', {
  productId: ref().notNull().references(() => products.id),
  groupId: ref().notNull().references(() => modifierGroups.id),
  sort: integer().notNull().default(0),
}, (t) => [primaryKey({ columns: [t.productId, t.groupId] })]);

/** Hazır notlar: "az pişmiş", "soğansız". Kategoriye bağlı değilse her üründe çıkar. */
export const noteTemplates = sqliteTable('note_templates', {
  id: id(),
  text: text().notNull(),
  categoryId: ref(),
  sort: integer().notNull().default(0),
});

/** Kasa ve garson ekranındaki düğme yerleşimi; üründen bağımsızdır. */
export const layouts = sqliteTable('layouts', {
  surface: text({ enum: ['pos', 'waiter'] }).primaryKey(),
  pages: json<LayoutPage[]>().notNull(),
  updatedAt: time().notNull(),
});
