import { STOCK_UNITS } from '@ubipos/core';
import { index, integer, primaryKey, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';
import { bool, id, milli, money, ref, time } from '../../db/columns.ts';

export const warehouses = sqliteTable('warehouses', {
  id: id(),
  name: text().notNull(),
  isDefault: bool().notNull().default(false),
  archivedAt: time(),
});

/** Miktarlar temel birimin binde biridir: 1 kg = 1000 g = 1.000.000. */
export const ingredients = sqliteTable('ingredients', {
  id: id(),
  name: text().notNull(),
  unit: text({ enum: STOCK_UNITS }).notNull(),
  group: text().notNull().default(''),
  /** 1000 temel birimin (1 kg, 1 L, 1000 adet) son alış maliyeti, kuruş. */
  costPerThousand: money().notNull().default(0),
  minLevel: milli().notNull().default(0),
  /** Alış paketi: "Kasa (12 adet)" = 12000. */
  packName: text().notNull().default(''),
  packSize: milli(),
  archivedAt: time(),
});

export const recipeItems = sqliteTable('recipe_items', {
  id: id(),
  ownerKind: text({ enum: ['product', 'modifier'] }).notNull(),
  ownerId: ref().notNull(),
  ingredientId: ref().notNull().references(() => ingredients.id),
  qty: milli().notNull(),
  /** Hazırlık kaybı, on binde bir. */
  wasteBp: integer().notNull().default(0),
  sort: integer().notNull().default(0),
}, (t) => [index('recipe_owner').on(t.ownerKind, t.ownerId), index('recipe_ingredient').on(t.ingredientId)]);

export const MOVEMENT_KINDS = ['sale', 'sale_void', 'purchase', 'waste', 'count', 'transfer_in', 'transfer_out', 'adjust'] as const;
/**
 * Stok defteri: yalnızca eklenir. eventKey aynı olayın iki kez düşmesini engeller.
 * qty ve cost aynı işarettedir: depoya giren artı, çıkan eksi. Satılan malın maliyeti = -(sale + sale_void toplamı).
 * İptal belgesi aynı türde ters işaretli satır yazar; toplamlar kendiliğinden doğru kalır.
 */
export const stockMovements = sqliteTable('stock_movements', {
  id: id(),
  ingredientId: ref().notNull().references(() => ingredients.id),
  warehouseId: ref().notNull().references(() => warehouses.id),
  kind: text({ enum: MOVEMENT_KINDS }).notNull(),
  qty: milli().notNull(),
  /** Hareketin o anki maliyeti; sonradan değişmez. */
  cost: money().notNull().default(0),
  /** Satışta düşümün kaç adet için yapıldığı (binde bir); kısmi iptal bu orana göre döner. */
  units: milli(),
  eventKey: text().notNull(),
  documentId: ref(),
  reason: text().notNull().default(''),
  userId: ref(),
  at: time().notNull(),
  businessDate: text().notNull(),
}, (t) => [
  uniqueIndex('stock_event').on(t.eventKey),
  index('stock_ingredient').on(t.ingredientId, t.at),
  // Stok raporu için kapsayan dizin.
  index('stock_date').on(t.businessDate, t.kind, t.ingredientId, t.qty, t.cost, t.at),
]);

/** Anlık bakiye; defterle aynı işlemde güncellenir. */
export const stockLevels = sqliteTable('stock_levels', {
  ingredientId: ref().notNull().references(() => ingredients.id),
  warehouseId: ref().notNull().references(() => warehouses.id),
  qty: milli().notNull(),
}, (t) => [primaryKey({ columns: [t.ingredientId, t.warehouseId] })]);

export const suppliers = sqliteTable('suppliers', {
  id: id(),
  name: text().notNull(),
  phone: text().notNull().default(''),
  note: text().notNull().default(''),
  archivedAt: time(),
});

export const stockDocuments = sqliteTable('stock_documents', {
  id: id(),
  kind: text({ enum: ['purchase', 'waste', 'count', 'transfer'] }).notNull(),
  number: integer().notNull(),
  supplierId: ref(),
  warehouseId: ref().notNull(),
  targetWarehouseId: ref(),
  invoiceNo: text().notNull().default(''),
  reason: text().notNull().default(''),
  /** Alışta ödenen tutar; fire ve sayımda malın değeri (eksik eksidir). İptal belgesinde ters işaretlidir. */
  total: money().notNull().default(0),
  /** İptal belgesi hangi belgeyi düzeltiyor; düzeltilen belge de iptalini gösterir. */
  reversesId: ref(),
  reversedById: ref(),
  userId: ref(),
  at: time().notNull(),
  businessDate: text().notNull(),
}, (t) => [index('stock_documents_date').on(t.businessDate, t.kind), index('stock_documents_at').on(t.at)]);

export const stockDocumentLines = sqliteTable('stock_document_lines', {
  id: id(),
  documentId: ref().notNull().references(() => stockDocuments.id),
  ingredientId: ref().notNull().references(() => ingredients.id),
  qty: milli().notNull(),
  /** Sayımda beklenen miktar. */
  expected: milli(),
  cost: money().notNull().default(0),
  /** Alıştan önceki maliyet; alış iptal edilirse geri gelir. */
  previousCost: money(),
  sort: integer().notNull().default(0),
}, (t) => [index('stock_document_lines_doc').on(t.documentId), index('stock_document_lines_ingredient').on(t.ingredientId)]);
