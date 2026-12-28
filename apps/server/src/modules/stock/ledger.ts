import { newId } from '@ubipos/core';
import { and, asc, between, desc, eq, inArray, isNull, sql } from 'drizzle-orm';
import type { App, Ctx } from '../../kernel/app.ts';
import { products } from '../catalog/schema.ts';
import { ingredients, recipeItems, stockLevels, stockMovements, warehouses } from './schema.ts';

interface Item { ingredientId: string; qty: number; wasteBp: number }
interface Book {
  product: Map<string, Item[]>;
  modifier: Map<string, Item[]>;
  /** 1000 temel birimin son alış maliyeti. */
  cost: Map<string, number>;
  /** Satışın düştüğü depo. */
  warehouseId: string | null;
}
/** Satış yolu veritabanına reçete sormaz: bütün reçeteler bellekte durur, değişince baştan okunur. */
const books = new WeakMap<App, Book>();
export function bookOf(app: App): Book {
  const known = books.get(app);
  if (known) return known;
  const rows = app.db.select().from(recipeItems).orderBy(asc(recipeItems.sort)).all();
  const by = (kind: 'product' | 'modifier') => Map.groupBy(rows.filter((r) => r.ownerKind === kind), (r) => r.ownerId as string) as Map<string, Item[]>;
  const book: Book = {
    product: by('product'), modifier: by('modifier'), cost: new Map(app.db.select({ id: ingredients.id, cost: ingredients.costPerThousand }).from(ingredients).all().map((x) => [x.id, x.cost])),
    warehouseId: app.db.select({ id: warehouses.id }).from(warehouses).where(isNull(warehouses.archivedAt)).orderBy(desc(warehouses.isDefault), asc(warehouses.id)).get()?.id ?? null,
  };
  books.set(app, book);
  return book;
}
/** Reçete, maliyet veya varsayılan depo değişti. */
export const forgetBook = (ctx: Ctx): void => void books.delete(ctx.app);

export type Move = Pick<typeof stockMovements.$inferInsert, 'kind' | 'cost' | 'eventKey' | 'documentId' | 'reason' | 'units'> & { ingredientId: string; warehouseId: string; qty: number };
/** Anahtarı bu önekle başlayan hareketler; tekil dizinden okunur (';' işareti ':' işaretinden hemen sonradır). */
export const keyStartsWith = (prefix: string) => between(stockMovements.eventKey, `${prefix}:`, `${prefix};`);
const CHUNK = 500;

/** Deftere yazar ve bakiyeyi aynı işlemde günceller. Anahtarı daha önce yazılmış hareket atlanır, bakiyeye de işlemez. */
export function post(ctx: Ctx, moves: readonly Move[]): void {
  if (!moves.length) return;
  const { db } = ctx;
  const common = { userId: ctx.user?.id ?? null, at: ctx.now, businessDate: ctx.businessDate };
  const levels = new Map<string, { ingredientId: string; warehouseId: string; qty: number }>();
  const change = new Map<string, { qty: number; ref: string }>();
  for (let i = 0; i < moves.length; i += CHUNK) {
    const rows = db.insert(stockMovements).values(moves.slice(i, i + CHUNK).map((m) => ({ ...m, ...common, id: newId() }))).onConflictDoNothing({ target: stockMovements.eventKey })
      .returning({ id: stockMovements.id, ingredientId: stockMovements.ingredientId, warehouseId: stockMovements.warehouseId, qty: stockMovements.qty }).all();
    for (const r of rows) {
      const ingredientId = r.ingredientId as string;
      const warehouseId = r.warehouseId as string;
      const key = `${ingredientId}|${warehouseId}`;
      levels.set(key, { ingredientId, warehouseId, qty: (levels.get(key)?.qty ?? 0) + r.qty });
      change.set(ingredientId, { qty: (change.get(ingredientId)?.qty ?? 0) + r.qty, ref: r.id as string });
    }
  }
  if (!levels.size) return;
  const list = [...levels.values()];
  for (let i = 0; i < list.length; i += CHUNK) {
    db.insert(stockLevels).values(list.slice(i, i + CHUNK)).onConflictDoUpdate({ target: [stockLevels.ingredientId, stockLevels.warehouseId], set: { qty: sql`${stockLevels.qty} + excluded.qty` } }).run();
  }
  ctx.emit('stock');
  warn(ctx, new Map([...change].filter(([, c]) => c.qty < 0)));
}

/** Toplam miktar kritik seviyenin altına veya sıfıra bu işlemle indiyse kuralları çalıştırır. Depolar arası taşıma toplamı değiştirmez. */
function warn(ctx: Ctx, change: Map<string, { qty: number; ref: string }>): void {
  if (!change.size) return;
  const rows = ctx.db.select({ id: ingredients.id, name: ingredients.name, minLevel: ingredients.minLevel, total: sql<number>`(select sum(l.qty) from stock_levels l where l.ingredient_id = ingredients.id)` })
    .from(ingredients).where(inArray(ingredients.id, [...change.keys()])).all();
  for (const r of rows) {
    const c = change.get(r.id as string) as { qty: number; ref: string };
    const before = r.total - c.qty;
    // Hareketin kimliği her inişte farklıdır: malzeme dolup yeniden bitince kural yine çalışır.
    const event = { ref: `${r.id}:${c.ref}`, vars: { what: r.name } };
    if (r.minLevel > 0 && before >= r.minLevel && r.total < r.minLevel) ctx.app.rules.fire(ctx, 'stock_low', event);
    if (before > 0 && r.total <= 0) ctx.app.rules.fire(ctx, 'stock_out', { ...event, productIds: productsUsing(ctx, r.id as string) });
  }
}
/** Malzemeyi doğrudan kullanan, satıştaki ürünler. Yalnız bir seçeneğinde kullanan ürün satılmaya devam eder. */
const productsUsing = (ctx: Ctx, ingredientId: string): string[] =>
  ctx.db.selectDistinct({ id: products.id }).from(recipeItems).innerJoin(products, eq(products.id, recipeItems.ownerId)).where(and(eq(recipeItems.ingredientId, ingredientId), eq(recipeItems.ownerKind, 'product'), isNull(products.archivedAt))).all().map((p) => p.id as string);

export const levelsIn = (ctx: Pick<Ctx, 'db'>, warehouseId: string): Map<string, number> =>
  new Map(ctx.db.select().from(stockLevels).where(eq(stockLevels.warehouseId, warehouseId)).all().map((l) => [l.ingredientId as string, l.qty]));
