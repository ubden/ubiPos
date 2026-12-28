import type { CountInput, IngredientView } from '@ubipos/contracts';
import { newId } from '@ubipos/core';

/** Sayım bitene kadar cihazda durur; sayfa kapansa da kaldığı yerden sürer. */
export interface CountLine {
  qty: number;
  /** Sayıldığı an; o andan sonraki satışlar farka karışmaz. */
  at: number;
  /** Yazılırken defterdeki miktar; ekrandaki fark bununla gösterilir, kesin farkı sunucu hesaplar. */
  seen: number;
}
export interface CountDraft { id: string; warehouseId: string; startedAt: number; lines: Record<string, CountLine> }

export const startCount = (warehouseId: string, now = Date.now()): CountDraft => ({ id: newId(), warehouseId, startedAt: now, lines: {} });
/** Boş bırakılan malzeme sayılmamış sayılır. Aynı miktar yeniden yazılırsa sayım anı değişmez. */
export function setCount(d: CountDraft, item: Pick<IngredientView, 'id' | 'levels'>, qty: number | null, now = Date.now()): CountDraft {
  const { [item.id]: old, ...rest } = d.lines;
  if (qty === null) return { ...d, lines: rest };
  if (old?.qty === qty) return d;
  return { ...d, lines: { ...rest, [item.id]: { qty, at: now, seen: item.levels[d.warehouseId] ?? 0 } } };
}
export const countBody = (d: CountDraft, items: readonly Pick<IngredientView, 'id'>[], reason: string, now = Date.now()): CountInput => ({
  id: d.id, warehouseId: d.warehouseId, reason,
  lines: items.flatMap((i) => { const l = d.lines[i.id]; return l ? [{ ingredientId: i.id, counted: l.qty, agoMs: Math.max(0, now - l.at) }] : []; }),
});
