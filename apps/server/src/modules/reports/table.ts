import { type Cell, daysBetween, type ReportColumn, type ReportView } from '@ubipos/contracts';
import { addDays, sum } from '@ubipos/core';

export type Part = Pick<ReportView, 'tiles' | 'tables'> & { chart?: ReportView['chart'] };
export const col = (key: string, kind: ReportColumn['kind'], extra: Partial<ReportColumn> = {}): ReportColumn => ({ key, kind, ...extra });
export const main = { main: true } as const;
export const bar = { main: true, bar: true } as const;
/** Toplam satırı: para ve sayı sütunları toplanır, geri kalanı boş kalır. */
export function totalRow(columns: ReportColumn[], rows: Cell[][], over: Record<string, Cell> = {}): Cell[] {
  return columns.map((c, i) => (c.key in over ? (over[c.key] as Cell) : i > 0 && ['money', 'int', 'qty'].includes(c.kind) ? sum(rows.map((r) => Number(r[i] ?? 0))) : null));
}
export const datesOf = (from: string, to: string): string[] => Array.from({ length: daysBetween(from, to) + 1 }, (_, i) => addDays(from, i));
