import { mulDiv, recipeUse, stockCost, sum } from '@ubipos/core';
import { or } from 'drizzle-orm';
import type { Ctx } from '../../kernel/app.ts';
import type { LineRow } from '../orders/totals.ts';
import { bookOf, keyStartsWith, type Move, post } from './ledger.ts';
import { stockMovements } from './schema.ts';

export const stockHooks = {
  /** Satır mutfağa gidince reçetesi kadar stok düşer. Reçetesi olmayan ürün için yalnız belleğe bakılır. */
  consume(ctx: Ctx, lines: readonly LineRow[]): void {
    const book = bookOf(ctx.app);
    const { warehouseId } = book;
    if (!warehouseId) return;
    const moves: Move[] = [];
    for (const l of lines) {
      const own = l.productId ? book.product.get(l.productId) : undefined;
      const picked = l.modifiers.filter((m) => book.modifier.has(m.id));
      if (!own && !picked.length) continue;
      const use = new Map<string, number>();
      const add = (id: string, qty: number) => use.set(id, (use.get(id) ?? 0) + qty);
      for (const i of own ?? []) add(i.ingredientId, recipeUse(i.qty, i.wasteBp, l.qty, l.portionFactor));
      // Seçeneğin fiyatı gibi miktarı da porsiyona göre değişmez.
      for (const m of picked) for (const i of book.modifier.get(m.id) ?? []) add(i.ingredientId, recipeUse(i.qty, i.wasteBp, l.qty * m.qty));
      for (const [ingredientId, qty] of use) {
        if (qty) moves.push({ ingredientId, warehouseId, kind: 'sale', qty: -qty, cost: -stockCost(qty, book.cost.get(ingredientId) ?? 0), units: l.qty, eventKey: `sale:${l.id}:${ingredientId}` });
      }
    }
    post(ctx, moves);
  },

  /**
   * İptal edilen miktarın payı geri döner. Mutfak hazırlamaya başladıysa malzeme harcanmıştır; aynı miktar fire yazılır.
   * Reçete bugünkünden değil, gönderimde yazılan hareketten okunur. Bölünen satırın düşümü ilk satırın kimliğindedir.
   */
  release(ctx: Ctx, line: LineRow, qty: number): void {
    const root = line.splitFromId ?? line.id;
    const rows = ctx.db.select().from(stockMovements).where(or(keyStartsWith(`sale:${root}`), keyStartsWith(`void:${root}`))).all();
    const untouched = line.kitchen === null || line.kitchen === 'new' || line.kitchen === 'held';
    const moves: Move[] = [];
    for (const s of rows.filter((r) => r.kind === 'sale')) {
      const units = s.units ?? 0;
      const before = sum(rows.filter((r) => r.kind === 'sale_void' && r.ingredientId === s.ingredientId).map((r) => r.units ?? 0));
      const after = Math.min(units, before + qty);
      if (after <= before) continue;
      // Birikimli yuvarlanır: parça parça iptal edilen satır, düşülenin tam kendisi kadar döner.
      const part = (total: number) => mulDiv(-total, after, units) - mulDiv(-total, before, units);
      const same = { ingredientId: s.ingredientId as string, warehouseId: s.warehouseId as string, units: after - before };
      const key = `${root}:${s.ingredientId}:${after}`;
      moves.push({ ...same, kind: 'sale_void', qty: part(s.qty), cost: part(s.cost), eventKey: `void:${key}` });
      if (!untouched) moves.push({ ...same, kind: 'waste', qty: -part(s.qty), cost: -part(s.cost), eventKey: `spoil:${key}` });
    }
    post(ctx, moves);
  },
};
