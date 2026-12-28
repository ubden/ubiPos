import { MAX_WASTE_BP, STOCK_UNITS, type StockUnit } from '@ubipos/core';
import { z } from 'zod';
import { zId, zName, zPrice, zText } from './common.ts';

/** Temel birimin binde biri; üst sınır 1000 ton. */
const zAmount = z.number().int().min(1).max(1_000_000_000_000);
const zLines = <S extends z.ZodType>(line: S) => z.array(line).min(1).max(1000);

export const zIngredient = z.object({
  name: zName, unit: z.enum(STOCK_UNITS), group: zText.max(60).default(''), costPerThousand: z.number().int().min(0).max(100_000_000_000).default(0), minLevel: zAmount.or(z.literal(0)).default(0),
  packName: zText.max(40).default(''), packSize: zAmount.nullable().default(null),
}).refine((v) => !v.packSize === !v.packName, 'pack_incomplete');
export type IngredientInput = z.input<typeof zIngredient>;
export const zRecipe = z.object({ items: z.array(z.object({ id: zId, ingredientId: zId, qty: zAmount, wasteBp: z.number().int().min(0).max(MAX_WASTE_BP).default(0) })).max(60) });
export const zWarehouse = z.object({ name: zName, isDefault: z.boolean().default(false) });
export const zSupplier = z.object({ name: zName, phone: zText.max(40).default(''), note: zText.max(500).default('') });

const zMoveLine = z.object({ ingredientId: zId, qty: zAmount });
export const zPurchase = z.object({
  id: zId, supplierId: zId.nullable().default(null), warehouseId: zId, invoiceNo: zText.max(60).default(''),
  /** `cost` satırın toplam tutarıdır; 0 ise bedelsiz girer ve maliyet değişmez. */
  lines: zLines(zMoveLine.extend({ cost: zPrice.max(100_000_000_00) })),
});
export const zWaste = z.object({ id: zId, warehouseId: zId, reason: zText.max(200).default(''), lines: zLines(zMoveLine) });
export const zTransfer = z.object({ id: zId, warehouseId: zId, targetWarehouseId: zId, reason: zText.max(200).default(''), lines: zLines(zMoveLine) });
export const zCount = z.object({
  id: zId, warehouseId: zId, reason: zText.max(200).default(''),
  /** `agoMs`: satır kaç ms önce sayıldı. Saatler cihazdan cihaza farklı olabildiği için geçen süre gönderilir. */
  lines: zLines(z.object({ ingredientId: zId, counted: zAmount.or(z.literal(0)), agoMs: z.number().int().min(0).max(60 * 86_400_000).default(0) })),
});
export type PurchaseInput = z.input<typeof zPurchase>;
export type CountInput = z.input<typeof zCount>;

export type RecipeOwner = 'product' | 'modifier';
export type StockDocumentKind = 'purchase' | 'waste' | 'count' | 'transfer';
export type StockMovementKind = 'sale' | 'sale_void' | 'purchase' | 'waste' | 'count' | 'transfer_in' | 'transfer_out' | 'adjust';

export interface WarehouseView { id: string; name: string; isDefault: boolean; archived: boolean }
export interface IngredientView {
  id: string; name: string; unit: StockUnit; group: string; costPerThousand: number; minLevel: number; packName: string; packSize: number | null;
  /** Depo kimliği → miktar. */
  levels: Record<string, number>;
  total: number; value: number;
  /** Hareketi veya reçetesi olan malzemenin birimi değişmez. */
  unitFixed: boolean;
}
export interface StockView { warehouses: WarehouseView[]; ingredients: IngredientView[] }
export interface RecipeItemView { id: string; ingredientId: string; qty: number; wasteBp: number }
export interface RecipeView { kind: RecipeOwner; ownerId: string; items: RecipeItemView[] }
export interface StockMovementView {
  id: string; kind: StockMovementKind; qty: number; cost: number; at: number; warehouseId: string; userName: string | null; documentId: string | null;
  /** Satışta ürün, alışta tedarikçi, firede neden. */
  what: string; reversal: boolean;
}
export interface IngredientDetail { movements: StockMovementView[]; usedIn: { kind: RecipeOwner; id: string; name: string; qty: number; wasteBp: number }[] }
export interface SupplierView { id: string; name: string; phone: string; note: string; lastAt: number | null }
export interface StockDocumentSummary {
  id: string; kind: StockDocumentKind; number: number; at: number; supplierName: string | null; warehouseName: string; targetName: string | null; invoiceNo: string; reason: string; total: number; userName: string | null;
  lineCount: number; names: string[]; reversesId: string | null; reversedById: string | null;
}
export interface StockDocumentView extends StockDocumentSummary {
  lines: { id: string; ingredientId: string; name: string; unit: StockUnit; qty: number; expected: number | null; cost: number }[];
}
export interface StockArchiveView { ingredients: { id: string; name: string; archivedAt: number }[]; suppliers: { id: string; name: string; archivedAt: number }[] }
