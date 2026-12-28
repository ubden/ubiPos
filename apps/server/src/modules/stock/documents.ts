import type { StockDocumentKind, StockDocumentSummary, StockDocumentView, zCount, zPurchase, zTransfer, zWaste } from '@ubipos/contracts';
import { costPerThousandOf, newId, stockCost, sum } from '@ubipos/core';
import { and, asc, desc, eq, gt, inArray, like, lt, ne, not, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/sqlite-core';
import type { z } from 'zod';
import type { Ctx } from '../../kernel/app.ts';
import { AppError, conflict, must } from '../../kernel/errors.ts';
import { users } from '../auth/schema.ts';
import { forgetBook, keyStartsWith, levelsIn, type Move, post } from './ledger.ts';
import { ingredients, stockDocumentLines, stockDocuments, stockMovements, suppliers, warehouses } from './schema.ts';

type Ingredient = typeof ingredients.$inferSelect;
type Line = Pick<typeof stockDocumentLines.$inferInsert, 'qty' | 'expected' | 'cost' | 'previousCost'> & { ingredientId: string };

const known = (ctx: Ctx, id: string): boolean => !!ctx.db.select({ id: stockDocuments.id }).from(stockDocuments).where(eq(stockDocuments.id, id)).get();
function openWarehouse(ctx: Ctx, id: string) {
  const w = must(ctx.db.select().from(warehouses).where(eq(warehouses.id, id)).get(), 'warehouse');
  if (w.archivedAt) throw conflict('WAREHOUSE_CLOSED', { name: w.name });
  return w;
}
function ingredientsOf(ctx: Ctx, ids: string[]): (id: string) => Ingredient {
  const rows = new Map(ctx.db.select().from(ingredients).where(inArray(ingredients.id, [...new Set(ids)])).all().map((i) => [i.id, i]));
  return (id) => must(rows.get(id), 'ingredient');
}
function write(ctx: Ctx, doc: Omit<typeof stockDocuments.$inferInsert, 'number' | 'at' | 'businessDate' | 'userId'> & { kind: StockDocumentKind }, lines: Line[]): number {
  const number = ctx.next(`stock:${doc.kind}`);
  ctx.db.insert(stockDocuments).values({ ...doc, number, userId: ctx.user?.id ?? null, at: ctx.now, businessDate: ctx.businessDate }).run();
  for (let i = 0; i < lines.length; i += 500) ctx.db.insert(stockDocumentLines).values(lines.slice(i, i + 500).map((l, k) => ({ ...l, id: newId(), documentId: doc.id, sort: i + k }))).run();
  return number;
}
const keyOf = (documentId: string, i: number, side = '') => `doc:${documentId}:${i}${side}`;

export function purchase(ctx: Ctx, input: z.output<typeof zPurchase>): void {
  if (known(ctx, input.id)) return;
  openWarehouse(ctx, input.warehouseId);
  const supplier = input.supplierId ? must(ctx.db.select().from(suppliers).where(eq(suppliers.id, input.supplierId)).get(), 'supplier') : null;
  const get = ingredientsOf(ctx, input.lines.map((l) => l.ingredientId));
  const cost = new Map<string, number>();
  const lines = input.lines.map((l): Line => {
    const previousCost = cost.get(l.ingredientId) ?? get(l.ingredientId).costPerThousand;
    // Bedelsiz gelen mal son alış maliyetini sıfırlamaz.
    if (l.cost > 0) cost.set(l.ingredientId, costPerThousandOf(l.cost, l.qty));
    return { ingredientId: l.ingredientId, qty: l.qty, cost: l.cost, previousCost };
  });
  const total = sum(lines.map((l) => l.cost ?? 0));
  const number = write(ctx, { id: input.id, kind: 'purchase', supplierId: supplier?.id ?? null, warehouseId: input.warehouseId, invoiceNo: input.invoiceNo, total }, lines);
  for (const [id, costPerThousand] of cost) ctx.db.update(ingredients).set({ costPerThousand }).where(eq(ingredients.id, id)).run();
  forgetBook(ctx);
  post(ctx, input.lines.map((l, i) => ({ ingredientId: l.ingredientId, warehouseId: input.warehouseId, kind: 'purchase', qty: l.qty, cost: l.cost, documentId: input.id, eventKey: keyOf(input.id, i) })));
  ctx.audit('stock.purchase', 'stock_document', input.id, { number, name: supplier?.name, count: lines.length, total });
}

export function waste(ctx: Ctx, input: z.output<typeof zWaste>): void {
  if (known(ctx, input.id)) return;
  openWarehouse(ctx, input.warehouseId);
  const get = ingredientsOf(ctx, input.lines.map((l) => l.ingredientId));
  const lines = input.lines.map((l) => ({ ...l, cost: stockCost(l.qty, get(l.ingredientId).costPerThousand) }));
  const total = sum(lines.map((l) => l.cost));
  const number = write(ctx, { id: input.id, kind: 'waste', warehouseId: input.warehouseId, reason: input.reason, total }, lines);
  post(ctx, lines.map((l, i) => ({ ingredientId: l.ingredientId, warehouseId: input.warehouseId, kind: 'waste', qty: -l.qty, cost: -l.cost, documentId: input.id, reason: input.reason, eventKey: keyOf(input.id, i) })));
  ctx.audit('stock.waste', 'stock_document', input.id, { number, name: lines.map((l) => get(l.ingredientId).name).slice(0, 5).join(', '), count: lines.length, total, reason: input.reason });
}

export function transfer(ctx: Ctx, input: z.output<typeof zTransfer>): void {
  if (known(ctx, input.id)) return;
  if (input.warehouseId === input.targetWarehouseId) throw new AppError('SAME_WAREHOUSE');
  const from = openWarehouse(ctx, input.warehouseId);
  const to = openWarehouse(ctx, input.targetWarehouseId);
  const get = ingredientsOf(ctx, input.lines.map((l) => l.ingredientId));
  const lines = input.lines.map((l) => ({ ...l, cost: stockCost(l.qty, get(l.ingredientId).costPerThousand) }));
  const number = write(ctx, { id: input.id, kind: 'transfer', warehouseId: from.id, targetWarehouseId: to.id, reason: input.reason, total: sum(lines.map((l) => l.cost)) }, lines);
  post(ctx, lines.flatMap((l, i): Move[] => [
    { ingredientId: l.ingredientId, warehouseId: input.warehouseId, kind: 'transfer_out', qty: -l.qty, cost: -l.cost, documentId: input.id, eventKey: keyOf(input.id, i, ':out') },
    { ingredientId: l.ingredientId, warehouseId: input.targetWarehouseId, kind: 'transfer_in', qty: l.qty, cost: l.cost, documentId: input.id, eventKey: keyOf(input.id, i, ':in') },
  ]));
  ctx.audit('stock.transfer', 'stock_document', input.id, { number, from: from.name, to: to.name, count: lines.length });
}

/**
 * Sayım sürerken satış durmaz. Her satırın beklenen miktarı, sayıldığı andaki defter miktarıdır: şimdiki bakiyeden
 * o andan sonraki giriş çıkışlar geri sarılır. Fark böylece yalnız gerçek eksiği gösterir ve sonraki satışlar korunur.
 * Başka sayımın ve belge iptalinin yazdığı düzeltmeler geri sarılmaz: onlar malın değil defterin hatasını giderir.
 */
export function count(ctx: Ctx, input: z.output<typeof zCount>): void {
  if (known(ctx, input.id)) return;
  const warehouse = openWarehouse(ctx, input.warehouseId);
  const get = ingredientsOf(ctx, input.lines.map((l) => l.ingredientId));
  const levels = levelsIn(ctx, input.warehouseId);
  const once = new Map(input.lines.map((l) => [l.ingredientId, l]));
  const lines = [...once.values()].map((l) => {
    const since = ctx.db.select({ qty: sql<number>`coalesce(sum(${stockMovements.qty}), 0)` }).from(stockMovements)
      .where(and(eq(stockMovements.ingredientId, l.ingredientId), eq(stockMovements.warehouseId, input.warehouseId), gt(stockMovements.at, ctx.now - l.agoMs), ne(stockMovements.kind, 'count'), not(like(stockMovements.eventKey, 'undo:%')))).get()?.qty ?? 0;
    const expected = (levels.get(l.ingredientId) ?? 0) - since;
    return { ingredientId: l.ingredientId, qty: l.counted, expected, cost: stockCost(l.counted - expected, get(l.ingredientId).costPerThousand) };
  });
  const total = sum(lines.map((l) => l.cost));
  const number = write(ctx, { id: input.id, kind: 'count', warehouseId: warehouse.id, reason: input.reason, total }, lines);
  post(ctx, lines.flatMap((l, i) => (l.qty === l.expected ? [] : [{ ingredientId: l.ingredientId, warehouseId: input.warehouseId, kind: 'count' as const, qty: l.qty - l.expected, cost: l.cost, documentId: input.id, eventKey: keyOf(input.id, i) }])));
  ctx.audit('stock.count', 'stock_document', input.id, { number, name: warehouse.name, count: lines.length, difference: total });
}

/** Belge silinmez: aynı türde, ters işaretli ikinci belge yazılır. */
export function reverse(ctx: Ctx, id: string, newDocId: string): string {
  const doc = must(ctx.db.select().from(stockDocuments).where(eq(stockDocuments.id, id)).get(), 'stock_document');
  if (doc.reversedById === newDocId) return newDocId;
  if (doc.reversedById || doc.reversesId) throw conflict('DOCUMENT_REVERSED');
  openWarehouse(ctx, doc.warehouseId as string);
  if (doc.targetWarehouseId) openWarehouse(ctx, doc.targetWarehouseId);
  const { number: _n, at: _a, businessDate: _b, userId: _u, reversedById: _r, ...same } = doc;
  const lines = linesOf(ctx, [id]);
  // Sayımın tersi, beklenenle sayılanın yer değiştirmesidir.
  const number = write(ctx, { ...same, id: newDocId, reversesId: id, total: -doc.total }, lines.map((l) => ({
    ingredientId: l.ingredientId as string, cost: -l.cost, ...(doc.kind === 'count' ? { qty: l.expected ?? 0, expected: l.qty } : { qty: -l.qty }),
  })));
  ctx.db.update(stockDocuments).set({ reversedById: newDocId }).where(eq(stockDocuments.id, id)).run();
  if (doc.kind === 'purchase') restoreCosts(ctx, doc.at, lines);
  const moves = ctx.db.select().from(stockMovements).where(keyStartsWith(`doc:${id}`)).all();
  post(ctx, moves.map((m, i) => ({ ingredientId: m.ingredientId as string, warehouseId: m.warehouseId as string, kind: m.kind, qty: -m.qty, cost: -m.cost, documentId: newDocId, reason: m.reason, eventKey: `undo:${newDocId}:${i}` })));
  ctx.audit('stock.reverse', 'stock_document', newDocId, { number, count: lines.length, total: -doc.total });
  return newDocId;
}
/** Maliyeti bu alış belirlediyse önceki maliyet döner. Önceki de sonradan iptal edilen bir alıştan geliyorsa ondan öncekine gidilir. */
function restoreCosts(ctx: Ctx, at: number, lines: (typeof stockDocumentLines.$inferSelect)[]): void {
  for (const l of [...lines].reverse()) {
    if (!l.cost || l.previousCost === null) continue;
    const ingredientId = l.ingredientId as string;
    const now = must(ctx.db.select().from(ingredients).where(eq(ingredients.id, ingredientId)).get(), 'ingredient').costPerThousand;
    if (now !== costPerThousandOf(l.cost, l.qty)) continue;
    let cost = l.previousCost;
    const cancelled = ctx.db.select({ l: stockDocumentLines }).from(stockDocumentLines).innerJoin(stockDocuments, eq(stockDocuments.id, stockDocumentLines.documentId))
      .where(and(eq(stockDocumentLines.ingredientId, ingredientId), eq(stockDocuments.kind, 'purchase'), sql`${stockDocuments.reversedById} is not null`, lt(stockDocuments.at, at), gt(stockDocumentLines.cost, 0))).orderBy(desc(stockDocuments.at), desc(stockDocumentLines.sort)).all();
    for (const c of cancelled) if (c.l.previousCost !== null && costPerThousandOf(c.l.cost, c.l.qty) === cost) cost = c.l.previousCost;
    ctx.db.update(ingredients).set({ costPerThousand: cost }).where(eq(ingredients.id, ingredientId)).run();
  }
  forgetBook(ctx);
}

const linesOf = (ctx: Pick<Ctx, 'db'>, ids: string[]) => ctx.db.select().from(stockDocumentLines).where(inArray(stockDocumentLines.documentId, ids)).orderBy(asc(stockDocumentLines.documentId), asc(stockDocumentLines.sort)).all();
const target = alias(warehouses, 'target');
const PAGE = 50;
function summaries(ctx: Ctx, where: ReturnType<typeof and>): StockDocumentSummary[] {
  const rows = ctx.db.select({ d: stockDocuments, supplierName: suppliers.name, warehouseName: warehouses.name, targetName: target.name, userName: users.name }).from(stockDocuments)
    .innerJoin(warehouses, eq(warehouses.id, stockDocuments.warehouseId)).leftJoin(target, eq(target.id, stockDocuments.targetWarehouseId)).leftJoin(suppliers, eq(suppliers.id, stockDocuments.supplierId)).leftJoin(users, eq(users.id, stockDocuments.userId))
    .where(where).orderBy(desc(stockDocuments.at), desc(stockDocuments.id)).limit(PAGE).all();
  if (!rows.length) return [];
  const names = Map.groupBy(ctx.db.select({ doc: stockDocumentLines.documentId, name: ingredients.name }).from(stockDocumentLines).innerJoin(ingredients, eq(ingredients.id, stockDocumentLines.ingredientId))
    .where(inArray(stockDocumentLines.documentId, rows.map((r) => r.d.id))).orderBy(asc(stockDocumentLines.sort)).all(), (l) => l.doc);
  return rows.map(({ d, ...r }) => {
    const mine = names.get(d.id) ?? [];
    return { id: d.id, kind: d.kind, number: d.number, at: d.at, invoiceNo: d.invoiceNo, reason: d.reason, total: d.total, reversesId: d.reversesId, reversedById: d.reversedById, ...r, lineCount: mine.length, names: mine.slice(0, 3).map((x) => x.name) };
  });
}
export const documentList = (ctx: Ctx, kind?: StockDocumentKind, before?: number): StockDocumentSummary[] =>
  summaries(ctx, and(...(kind ? [eq(stockDocuments.kind, kind)] : []), ...(before ? [lt(stockDocuments.at, before)] : [])));
export function documentView(ctx: Ctx, id: string): StockDocumentView {
  const head = must(summaries(ctx, eq(stockDocuments.id, id))[0], 'stock_document');
  const get = ingredientsOf(ctx, linesOf(ctx, [id]).map((l) => l.ingredientId as string));
  return { ...head, lines: linesOf(ctx, [id]).map((l) => { const i = get(l.ingredientId as string); return { id: l.id as string, ingredientId: i.id as string, name: i.name, unit: i.unit, qty: l.qty, expected: l.expected, cost: l.cost }; }) };
}
