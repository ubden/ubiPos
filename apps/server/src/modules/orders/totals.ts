import { type BillLineInput, type BillTotals, computeBill, mulDiv, sum } from '@qr/core';
import type { orderLines, orders } from './schema.ts';

export type OrderRow = typeof orders.$inferSelect;
export type LineRow = typeof orderLines.$inferSelect;

export const unitWithModifiers = (l: Pick<LineRow, 'unitPrice' | 'modifiers'>): number => l.unitPrice + sum(l.modifiers.map((m) => m.price * m.qty));
/** Henüz ödenmemiş ve iptal edilmemiş miktar. */
export const openQty = (l: Pick<LineRow, 'qty' | 'voidedQty' | 'billedQty'>): number => l.qty - l.voidedQty - l.billedQty;

export function billInput(l: LineRow, qty = openQty(l)): BillLineInput {
  // Satır indirimi miktarın tamamına verilir. Bölünen parçalar birikimli yuvarlanır ki toplamları indirimin tamamını versin.
  const base = l.qty - l.voidedQty;
  const share = (upTo: number) => (base > 0 ? mulDiv(l.discount, Math.min(upTo, base), base) : 0);
  const discount = l.discount ? share(l.billedQty + qty) - share(l.billedQty) : 0;
  return { id: l.id, unitPrice: unitWithModifiers(l), qty, comped: l.comped, discount, taxShares: l.taxShares };
}
export const dueTotals = (o: Pick<OrderRow, 'discount'>, lines: readonly LineRow[]): BillTotals =>
  computeBill(lines.filter((l) => openQty(l) > 0).map((l) => billInput(l)), o.discount);
