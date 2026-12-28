import { index, integer, primaryKey, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';
import { bool, id, milli, money, ref, time } from '../../db/columns.ts';

export const UNITS = ['g', 'ml', 'pcs'] as const;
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
  unit: text({ enum: UNITS }).notNull(),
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
}, (t) => [index('recipe_owner').on(t.ownerKind, t.ownerId), index('recipe_ingredient').on(t.ingredientId)]);

export const MOVEMENT_KINDS = ['sale', 'sale_void', 'purchase', 'waste', 'count', 'transfer_in', 'transfer_out', 'adjust'] as const;
/** Stok defteri: yalnızca eklenir. eventKey aynı olayın iki kez düşmesini engeller. */
export const stockMovements = sqliteTable('stock_movements', {
  id: id(),
  ingredientId: ref().notNull().references(() => ingredients.id),
  warehouseId: ref().notNull().references(() => warehouses.id),
  kind: text({ enum: MOVEMENT_KINDS }).notNull(),
  qty: milli().notNull(),
  cost: money().notNull().default(0),
  eventKey: text().notNull(),
  documentId: ref(),
  reason: text().notNull().default(''),
  userId: ref(),
  at: time().notNull(),
  businessDate: text().notNull(),
}, (t) => [
  uniqueIndex('stock_event').on(t.eventKey),
  index('stock_ingredient').on(t.ingredientId, t.warehouseId),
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
  total: money().notNull().default(0),
  userId: ref(),
  at: time().notNull(),
  businessDate: text().notNull(),
}, (t) => [index('stock_documents_date').on(t.businessDate, t.kind)]);

export const stockDocumentLines = sqliteTable('stock_document_lines', {
  id: id(),
  documentId: ref().notNull().references(() => stockDocuments.id),
  ingredientId: ref().notNull().references(() => ingredients.id),
  qty: milli().notNull(),
  /** Sayımda beklenen miktar. */
  expected: milli(),
  cost: money().notNull().default(0),
}, (t) => [index('stock_document_lines_doc').on(t.documentId)]);
