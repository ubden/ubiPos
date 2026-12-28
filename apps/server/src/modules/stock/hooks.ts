import type { Ctx } from '../../kernel/app.ts';
import type { LineRow } from '../orders/totals.ts';

/** Sipariş mutfağa gidince reçete kadar stok düşer; iptalde geri döner. Stok fazında doldurulur. */
export const stockHooks = {
  consume(_ctx: Ctx, _lines: LineRow[]): void {},
  release(_ctx: Ctx, _line: LineRow, _qty: number): void {},
};
