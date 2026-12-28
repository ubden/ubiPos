import type { IngredientDetail, RecipeOwner, RecipeView, StockArchiveView, StockView, SupplierView, zIngredient, zRecipe, zSupplier, zWarehouse } from '@ubipos/contracts';
import { stockCost, sum } from '@ubipos/core';
import { and, asc, desc, eq, inArray, isNotNull, isNull, ne, sql } from 'drizzle-orm';
import type { z } from 'zod';
import type { Ctx } from '../../kernel/app.ts';
import { AppError, conflict, must } from '../../kernel/errors.ts';
import { users } from '../auth/schema.ts';
import { modifierGroups, modifiers, products } from '../catalog/schema.ts';
import { orderLines } from '../orders/schema.ts';
import { forgetBook } from './ledger.ts';
import { ingredients, recipeItems, stockDocuments, stockLevels, stockMovements, suppliers, warehouses } from './schema.ts';

export function stockView(ctx: Ctx): StockView {
  const { db } = ctx;
  const levels = Map.groupBy(db.select().from(stockLevels).all(), (l) => l.ingredientId);
  const fixed = sql<number>`exists(select 1 from stock_movements m where m.ingredient_id = ingredients.id) or exists(select 1 from recipe_items r where r.ingredient_id = ingredients.id)`;
  return {
    warehouses: db.select().from(warehouses).orderBy(desc(warehouses.isDefault), asc(warehouses.id)).all().map(({ archivedAt, ...w }) => ({ ...w, archived: archivedAt !== null })),
    ingredients: db.select({ i: ingredients, fixed }).from(ingredients).where(isNull(ingredients.archivedAt)).all().map(({ i: { archivedAt: _, ...i }, fixed: unitFixed }) => {
      const mine = (levels.get(i.id) ?? []).map((l) => [l.warehouseId as string, l.qty] as const);
      const total = sum(mine.map(([, qty]) => qty));
      return { ...i, levels: Object.fromEntries(mine), total, value: stockCost(Math.max(0, total), i.costPerThousand), unitFixed: !!unitFixed };
    }).sort((a, b) => a.name.localeCompare(b.name, ctx.lang)),
  };
}

const sameName = (s: string) => s.trim().toLocaleLowerCase('tr').replaceAll('ı', 'i');
export function saveIngredient(ctx: Ctx, id: string, body: z.output<typeof zIngredient>): void {
  const { db } = ctx;
  const old = db.select().from(ingredients).where(eq(ingredients.id, id)).get();
  if (old && old.unit !== body.unit) {
    const used = db.select({ id: stockMovements.id }).from(stockMovements).where(eq(stockMovements.ingredientId, id)).limit(1).get() ?? db.select({ id: recipeItems.id }).from(recipeItems).where(eq(recipeItems.ingredientId, id)).limit(1).get();
    if (used) throw conflict('INGREDIENT_UNIT_FIXED', { name: old.name });
  }
  const twin = db.select({ name: ingredients.name }).from(ingredients).where(and(isNull(ingredients.archivedAt), ne(ingredients.id, id))).all().find((x) => sameName(x.name) === sameName(body.name));
  if (twin) throw conflict('INGREDIENT_NAME_TWICE', { name: twin.name });
  db.insert(ingredients).values({ id, ...body }).onConflictDoUpdate({ target: ingredients.id, set: { ...body, archivedAt: null } }).run();
  ctx.audit(old ? 'stock.ingredient' : 'stock.ingredient_new', 'ingredient', id, { name: body.name, ...(old && old.costPerThousand !== body.costPerThousand ? { cost: { from: old.costPerThousand, to: body.costPerThousand } } : {}) });
  forgetBook(ctx);
  ctx.emit('stock');
}
export function archiveIngredient(ctx: Ctx, id: string): void {
  const { db } = ctx;
  // Reçetede duran malzeme arşivlenirse satış onu görünmeden düşmeye devam ederdi.
  const user = usersOf(ctx, id)[0];
  if (user) throw conflict('INGREDIENT_IN_USE', { product: user.name });
  const i = must(db.update(ingredients).set({ archivedAt: ctx.now }).where(eq(ingredients.id, id)).returning().get(), 'ingredient');
  ctx.audit('stock.ingredient_delete', 'ingredient', id, { name: i.name });
  ctx.emit('stock');
}
/** Malzemeyi kullanan, satıştaki ürünler ve seçenekler. */
function usersOf(ctx: Ctx, ingredientId: string): IngredientDetail['usedIn'] {
  const rows = ctx.db.select({ r: recipeItems, product: products.name, modifier: modifiers.name, group: modifierGroups.name }).from(recipeItems)
    .leftJoin(products, and(eq(products.id, recipeItems.ownerId), eq(recipeItems.ownerKind, 'product'), isNull(products.archivedAt)))
    .leftJoin(modifiers, and(eq(modifiers.id, recipeItems.ownerId), eq(recipeItems.ownerKind, 'modifier'), isNull(modifiers.archivedAt)))
    .leftJoin(modifierGroups, and(eq(modifierGroups.id, modifiers.groupId), isNull(modifierGroups.archivedAt))).where(eq(recipeItems.ingredientId, ingredientId)).all();
  return rows.flatMap(({ r, product, modifier, group }) => {
    const name = r.ownerKind === 'product' ? product : modifier && group ? `${group}: ${modifier}` : null;
    return name ? [{ kind: r.ownerKind, id: r.ownerId as string, name, qty: r.qty, wasteBp: r.wasteBp }] : [];
  }).sort((a, b) => a.name.localeCompare(b.name, ctx.lang));
}
export function ingredientDetail(ctx: Ctx, id: string): IngredientDetail {
  const { db } = ctx;
  must(db.select({ id: ingredients.id }).from(ingredients).where(eq(ingredients.id, id)).get(), 'ingredient');
  const rows = db.select({ m: stockMovements, userName: users.name, supplier: suppliers.name, reversesId: stockDocuments.reversesId }).from(stockMovements).leftJoin(users, eq(users.id, stockMovements.userId))
    .leftJoin(stockDocuments, eq(stockDocuments.id, stockMovements.documentId)).leftJoin(suppliers, eq(suppliers.id, stockDocuments.supplierId))
    .where(eq(stockMovements.ingredientId, id)).orderBy(desc(stockMovements.at), desc(stockMovements.id)).limit(60).all();
  // Satışın hangi üründen geldiği anahtarındadır: "sale:<satır>:<malzeme>".
  const lineOf = (m: (typeof rows)[number]['m']) => (m.documentId ? null : (m.eventKey.split(':')[1] ?? null));
  const ids = [...new Set(rows.flatMap((r) => lineOf(r.m) ?? []))];
  const names = new Map(ids.length ? db.select({ id: orderLines.id, name: orderLines.name }).from(orderLines).where(inArray(orderLines.id, ids)).all().map((l) => [l.id, l.name]) : []);
  return {
    movements: rows.map(({ m, userName, supplier, reversesId }) => ({
      id: m.id as string, kind: m.kind, qty: m.qty, cost: m.cost, at: m.at, warehouseId: m.warehouseId as string, userName, documentId: m.documentId, what: names.get(lineOf(m) ?? '') ?? supplier ?? m.reason, reversal: !!reversesId,
    })),
    usedIn: usersOf(ctx, id),
  };
}

export function recipeList(ctx: Ctx): RecipeView[] {
  const by = Map.groupBy(ctx.db.select().from(recipeItems).orderBy(asc(recipeItems.sort)).all(), (r) => `${r.ownerKind}:${r.ownerId}`);
  return [...by.values()].map((rows) => {
    const first = rows[0] as (typeof rows)[number];
    return { kind: first.ownerKind, ownerId: first.ownerId as string, items: rows.map((r) => ({ id: r.id as string, ingredientId: r.ingredientId as string, qty: r.qty, wasteBp: r.wasteBp })) };
  });
}
export function saveRecipe(ctx: Ctx, kind: RecipeOwner, ownerId: string, body: z.output<typeof zRecipe>): void {
  const { db } = ctx;
  const owner = kind === 'product' ? db.select({ name: products.name }).from(products).where(eq(products.id, ownerId)).get() : db.select({ name: modifiers.name }).from(modifiers).where(eq(modifiers.id, ownerId)).get();
  const { name } = must(owner, kind);
  const ids = [...new Set(body.items.map((i) => i.ingredientId))];
  if (ids.length !== body.items.length) throw new AppError('INGREDIENT_TWICE');
  if (ids.length && db.select({ id: ingredients.id }).from(ingredients).where(and(inArray(ingredients.id, ids), isNull(ingredients.archivedAt))).all().length !== ids.length) must(null, 'ingredient');
  db.delete(recipeItems).where(and(eq(recipeItems.ownerKind, kind), eq(recipeItems.ownerId, ownerId))).run();
  if (body.items.length) db.insert(recipeItems).values(body.items.map((i, sort) => ({ ...i, ownerKind: kind, ownerId, sort }))).run();
  ctx.audit('stock.recipe', kind, ownerId, { name, count: body.items.length });
  forgetBook(ctx);
  ctx.emit('stock');
}

export function saveWarehouse(ctx: Ctx, id: string, body: z.output<typeof zWarehouse>): void {
  const { db } = ctx;
  if (body.isDefault) db.update(warehouses).set({ isDefault: false }).where(ne(warehouses.id, id)).run();
  // Satışın düştüğü depo yalnız başka bir depo seçilerek değişir.
  const isDefault = body.isDefault || !!db.select().from(warehouses).where(and(eq(warehouses.id, id), eq(warehouses.isDefault, true))).get();
  db.insert(warehouses).values({ id, name: body.name, isDefault }).onConflictDoUpdate({ target: warehouses.id, set: { name: body.name, isDefault, archivedAt: null } }).run();
  ctx.audit('stock.warehouse', 'warehouse', id, { name: body.name });
  forgetBook(ctx);
  ctx.emit('stock');
}
export function archiveWarehouse(ctx: Ctx, id: string): void {
  const { db } = ctx;
  const w = must(db.select().from(warehouses).where(eq(warehouses.id, id)).get(), 'warehouse');
  if (w.isDefault) throw conflict('DEFAULT_WAREHOUSE');
  const left = db.select({ n: sql<number>`count(*)` }).from(stockLevels).innerJoin(ingredients, eq(ingredients.id, stockLevels.ingredientId)).where(and(eq(stockLevels.warehouseId, id), ne(stockLevels.qty, 0), isNull(ingredients.archivedAt))).get()?.n ?? 0;
  if (left) throw conflict('WAREHOUSE_NOT_EMPTY', { name: w.name, count: left });
  db.update(warehouses).set({ archivedAt: ctx.now }).where(eq(warehouses.id, id)).run();
  ctx.audit('stock.warehouse_delete', 'warehouse', id, { name: w.name });
  forgetBook(ctx);
  ctx.emit('stock');
}

export const supplierList = (ctx: Ctx): SupplierView[] =>
  ctx.db.select({ id: suppliers.id, name: suppliers.name, phone: suppliers.phone, note: suppliers.note, lastAt: sql<number | null>`(select max(d.at) from stock_documents d where d.supplier_id = suppliers.id and d.reversed_by_id is null and d.reverses_id is null)` })
    .from(suppliers).where(isNull(suppliers.archivedAt)).all().sort((a, b) => a.name.localeCompare(b.name, ctx.lang));
export function saveSupplier(ctx: Ctx, id: string, body: z.output<typeof zSupplier>): void {
  ctx.db.insert(suppliers).values({ id, ...body }).onConflictDoUpdate({ target: suppliers.id, set: { ...body, archivedAt: null } }).run();
  ctx.audit('stock.supplier', 'supplier', id, { name: body.name });
  ctx.emit('stock');
}
export function archiveSupplier(ctx: Ctx, id: string): void {
  const s = must(ctx.db.update(suppliers).set({ archivedAt: ctx.now }).where(eq(suppliers.id, id)).returning().get(), 'supplier');
  ctx.audit('stock.supplier_delete', 'supplier', id, { name: s.name });
  ctx.emit('stock');
}

export function archiveView(ctx: Ctx): StockArchiveView {
  const pick = { archivedAt: sql<number>`archived_at` };
  return {
    ingredients: ctx.db.select({ id: ingredients.id, name: ingredients.name, ...pick }).from(ingredients).where(isNotNull(ingredients.archivedAt)).orderBy(desc(ingredients.archivedAt)).limit(500).all(),
    suppliers: ctx.db.select({ id: suppliers.id, name: suppliers.name, ...pick }).from(suppliers).where(isNotNull(suppliers.archivedAt)).orderBy(desc(suppliers.archivedAt)).limit(500).all(),
  };
}
export function restore(ctx: Ctx, kind: 'ingredients' | 'suppliers', id: string): void {
  if (kind === 'ingredients') {
    const i = must(ctx.db.select().from(ingredients).where(eq(ingredients.id, id)).get(), 'ingredient');
    const twin = ctx.db.select({ name: ingredients.name }).from(ingredients).where(and(isNull(ingredients.archivedAt), ne(ingredients.id, id))).all().find((x) => sameName(x.name) === sameName(i.name));
    if (twin) throw conflict('INGREDIENT_NAME_TWICE', { name: twin.name });
    ctx.db.update(ingredients).set({ archivedAt: null }).where(eq(ingredients.id, id)).run();
  } else must(ctx.db.update(suppliers).set({ archivedAt: null }).where(eq(suppliers.id, id)).returning().get(), 'supplier');
  ctx.audit('stock.restore', kind === 'ingredients' ? 'ingredient' : 'supplier', id);
  ctx.emit('stock');
}
