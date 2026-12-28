import { type Promo, TAX_CLASSES, type TaxClass } from '@ubipos/core';
import { z } from 'zod';
import { ALLERGENS, type Allergen, type Translations, zColor, zId, zName, zPrice, zText, zTranslations } from './common.ts';

export interface LayoutTile {
  productId: string;
  color?: string;
  wide?: boolean;
}
export interface LayoutPage {
  id: string;
  name: string;
  color: string;
  /** Kategoriye bağlı sayfa, yeni eklenen ürünleri kendiliğinden gösterir. */
  categoryId?: string;
  tiles: LayoutTile[];
}
export const zLayout = z.object({
  pages: z.array(z.object({
    id: zId, name: zName, color: zColor, categoryId: zId.optional(),
    tiles: z.array(z.object({ productId: zId, color: zColor.optional(), wide: z.boolean().optional() })).max(300),
  })).max(60),
});

const zSort = z.number().int().min(0).max(100_000).default(0);
const zMinute = z.number().int().min(0).max(1439).nullable().default(null);
export const zCategory = z.object({
  name: zName, color: zColor, icon: z.string().max(40).nullable().default(null), imageId: zId.nullable().default(null),
  stationId: zId.nullable().default(null), translations: zTranslations.default({}), sort: zSort, showOnQr: z.boolean().default(true),
  fromMin: zMinute, toMin: zMinute,
});
export const zPortion = z.object({
  id: zId, name: zName, price: zPrice, takeawayPrice: zPrice.nullable().default(null), deliveryPrice: zPrice.nullable().default(null),
  factor: z.number().int().min(1).max(100_000).default(1000), isDefault: z.boolean().default(false),
});
export const zProduct = z.object({
  categoryId: zId, name: zName, shortName: z.string().trim().max(40).nullable().default(null), description: z.string().max(2000).default(''),
  translations: zTranslations.default({}), imageId: zId.nullable().default(null), color: zColor.nullable().default(null),
  barcode: z.string().trim().max(60).nullable().default(null), taxClass: z.enum(TAX_CLASSES),
  taxSplit: z.array(z.object({ taxClass: z.enum(TAX_CLASSES), shareBp: z.number().int().min(1).max(10_000) })).max(4).nullable().default(null)
    .refine((v) => !v || v.reduce((a, s) => a + s.shareBp, 0) === 10_000, 'tax_split_must_total_100'),
  stationId: zId.nullable().default(null), allergens: z.array(z.enum(ALLERGENS)).default([]), tags: z.array(z.string().trim().min(1).max(30)).max(12).default([]),
  calories: z.number().int().min(0).max(20_000).nullable().default(null), prepMinutes: z.number().int().min(0).max(600).nullable().default(null),
  defaultCourse: z.number().int().min(1).max(9).nullable().default(null), showOnQr: z.boolean().default(true), featured: z.boolean().default(false),
  openPrice: z.boolean().default(false), sort: zSort, portions: z.array(zPortion).min(1).max(12), modifierGroupIds: z.array(zId).max(20).default([]),
});
export type ProductInput = z.input<typeof zProduct>;
export const zModifierGroup = z.object({
  name: zName, translations: zTranslations.default({}), min: z.number().int().min(0).max(20).default(0), max: z.number().int().min(1).max(20).default(1), sort: zSort,
  modifiers: z.array(z.object({ id: zId, name: zName, translations: zTranslations.default({}), price: zPrice.default(0), isDefault: z.boolean().default(false) })).min(1).max(60),
}).refine((g) => g.min <= g.max, 'min_above_max');
export const zStation = z.object({
  name: zName, color: zColor, printerId: zId.nullable().default(null), showOnScreen: z.boolean().default(true),
  warnAfterMin: z.number().int().min(1).max(240).default(10), lateAfterMin: z.number().int().min(1).max(240).default(20), sort: zSort,
});
export const zSoldOut = z.object({ soldOut: z.boolean() });
export const zNoteTemplates = z.object({ items: z.array(z.object({ id: zId, text: zText.min(1).max(80), categoryId: zId.nullable().default(null) })).max(200) });
export const zImportRow = z.object({
  category: zName, name: zName, price: zPrice, description: z.string().max(2000).default(''), portion: z.string().max(60).default(''),
  /** Boşsa yeni ürün "food" olur, var olan ürününki değişmez. */
  taxClass: z.enum(TAX_CLASSES).optional(),
});
export const zImport = z.object({ rows: z.array(zImportRow).min(1).max(5000) });

/** Yüzdeyle toplu fiyat değişikliği: seçilen ürünler veya kategorilerin tamamı. */
export const zBulkPrice = z.object({
  categoryIds: z.array(zId).max(500).default([]), productIds: z.array(zId).max(5000).default([]),
  bp: z.number().int().min(-9000).max(50_000), roundTo: z.number().int().min(1).max(10_000).default(1),
}).refine((v) => v.categoryIds.length + v.productIds.length > 0, 'nothing_selected');
/** Porsiyon fiyatlarını doğrudan yazar: listede satır içi değişiklik ve toplu değişikliğin geri alınması. */
export const zPortionPrices = z.object({
  items: z.array(z.object({ id: zId, price: zPrice, takeawayPrice: zPrice.nullable().optional(), deliveryPrice: zPrice.nullable().optional() })).min(1).max(20_000),
});
export const zProductsBulk = z.object({ ids: z.array(zId).min(1).max(5000), categoryId: zId.optional(), showOnQr: z.boolean().optional(), archived: z.boolean().optional() });
export const zGroupProducts = z.object({ productIds: z.array(zId).max(5000) });
export const zIdList = z.object({ ids: z.array(zId).max(5000) });

export interface ArchivedProductView { id: string; name: string; categoryName: string; price: number; archivedAt: number }
export interface PortionView { id: string; name: string; price: number; takeawayPrice: number | null; deliveryPrice: number | null; factor: number; isDefault: boolean }
export interface ProductView {
  id: string; categoryId: string; name: string; shortName: string | null; description: string; translations: Translations; imageId: string | null; color: string | null;
  barcode: string | null; taxClass: TaxClass; taxSplit: { taxClass: TaxClass; shareBp: number }[] | null; stationId: string | null; allergens: Allergen[]; tags: string[];
  calories: number | null; prepMinutes: number | null; defaultCourse: number | null; soldOut: boolean; showOnQr: boolean; featured: boolean; openPrice: boolean; sort: number;
  portions: PortionView[]; modifierGroupIds: string[];
}
export interface CategoryView {
  id: string; name: string; color: string; icon: string | null; imageId: string | null; stationId: string | null; translations: Translations; sort: number; showOnQr: boolean;
  fromMin: number | null; toMin: number | null;
}
export interface ModifierGroupView {
  id: string; name: string; translations: Translations; min: number; max: number; sort: number;
  modifiers: { id: string; name: string; translations: Translations; price: number; isDefault: boolean }[];
}
export interface StationView { id: string; name: string; color: string; printerId: string | null; showOnScreen: boolean; warnAfterMin: number; lateAfterMin: number; sort: number }
export interface CatalogView {
  categories: CategoryView[]; products: ProductView[]; modifierGroups: ModifierGroupView[]; stations: StationView[];
  notes: { id: string; text: string; categoryId: string | null }[]; layouts: { pos: LayoutPage[]; waiter: LayoutPage[] };
  /** Son 30 günde en çok satılanlar. */
  topProductIds: string[];
  /** Saatli indirimler; ekran fiyatı kendisi günceller. */
  promos: Promo[];
}
