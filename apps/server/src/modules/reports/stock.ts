import type { Cell } from '@ubipos/contracts';
import { mulDiv, sum } from '@ubipos/core';
import type { Source } from './source.ts';
import { bar, col, main, type Part, totalRow } from './table.ts';

/** Stok defterinde giren artı, çıkan eksidir; miktar da maliyet de. Tüketim ve fire burada artı yazılır. */
export function stock(s: Source): Part {
  const moves = s.all<{ id: string; kind: string; qty: number; cost: number }>(`select m.ingredient_id id, m.kind kind, sum(m.qty) qty, sum(m.cost) cost from stock_movements m indexed by stock_date where m.business_date between @from and @to and ${s.real('m.at')} group by 1, 2`);
  const list = s.all<{ id: string; name: string; unit: string; cost: number; archived: number | null; level: number }>('select i.id id, i.name name, i.unit unit, i.cost_per_thousand cost, i.archived_at archived, coalesce((select sum(l.qty) from stock_levels l where l.ingredient_id = i.id), 0) level from ingredients i order by i.name');
  const of = (id: string, ...kinds: string[]) => {
    const xs = moves.filter((m) => m.id === id && kinds.includes(m.kind));
    return { qty: sum(xs.map((m) => m.qty)), cost: sum(xs.map((m) => m.cost)) };
  };
  const rows = list.map((i) => {
    // Miktar kg, litre veya adet olarak gösterilir.
    const big = (qty: number) => (i.unit === 'pcs' ? qty : mulDiv(qty, 1, 1000));
    const used = of(i.id, 'sale', 'sale_void');
    const bought = of(i.id, 'purchase');
    const waste = of(i.id, 'waste');
    const diff = of(i.id, 'count', 'adjust');
    return { skip: !!i.archived && !i.level && !used.qty && !bought.qty && !waste.qty, used: -used.cost || 0, value: mulDiv(Math.max(0, i.level), i.cost, 1_000_000), name: i.name, level: big(i.level), unit: i.unit, usedQty: -big(used.qty) || 0, boughtQty: big(bought.qty), bought: bought.cost, wasteQty: -big(waste.qty) || 0, waste: -waste.cost || 0, diff: diff.cost };
  }).filter((x) => !x.skip).sort((a, b) => b.used - a.used || b.value - a.value);
  const columns = [col('ingredient', 'text'), col('used', 'money', bar), col('stockValue', 'money', main), col('level', 'qty'), col('unit', 'label'), col('usedQty', 'qty'), col('boughtQty', 'qty'), col('bought', 'money'), col('wasteQty', 'qty'), col('waste', 'money'), col('countDiff', 'money')];
  const table = rows.map((x): Cell[] => [x.name, x.used, x.value, x.level, x.unit, x.usedQty, x.boughtQty, x.bought, x.wasteQty, x.waste, x.diff]);
  const suppliers = s.names('suppliers');
  const buys = s.all<{ id: string | null; n: number; total: number }>(`select d.supplier_id id, sum(case when d.reverses_id is null then 1 else -1 end) n, sum(d.total) total from stock_documents d where d.business_date between @from and @to and d.kind = 'purchase' and ${s.real('d.at')} group by 1 having sum(case when d.reverses_id is null then 1 else -1 end) <> 0 or sum(d.total) <> 0 order by 3 desc`);
  const buyCols = [col('supplier', 'text'), col('documents', 'int', main), col('bought', 'money', bar)];
  const buyRows = buys.map((x): Cell[] => [suppliers.get(x.id) ?? null, x.n, x.total]);
  // İptal belgesi sayıdan da düşer; iptal başka döneme kalırsa o dönemde eksi görünür.
  const lost = s.all<{ reason: string; n: number; cost: number }>(`select m.reason reason, sum(case when m.qty < 0 then 1 else -1 end) n, -sum(m.cost) cost from stock_movements m indexed by stock_date where m.business_date between @from and @to and m.kind = 'waste' and ${s.real('m.at')} group by 1 having sum(case when m.qty < 0 then 1 else -1 end) <> 0 or sum(m.cost) <> 0 order by 3 desc`);
  const lostCols = [col('reason', 'text'), col('count', 'int', main), col('waste', 'money', bar)];
  const lostRows = lost.map((x): Cell[] => [x.reason || null, x.n, x.cost]);
  if (!rows.length) return { tiles: [], tables: [] };
  return {
    tiles: [
      { key: 'stockValue', kind: 'money', value: sum(rows.map((x) => x.value)) }, { key: 'used', kind: 'money', value: sum(rows.map((x) => x.used)) }, { key: 'bought', kind: 'money', value: sum(rows.map((x) => x.bought)) }, { key: 'waste', kind: 'money', value: sum(rows.map((x) => x.waste)) },
    ],
    tables: [{ key: 'ingredients', columns, rows: table, total: totalRow(columns, table, { level: null, usedQty: null, boughtQty: null, wasteQty: null }) }, { key: 'suppliers', columns: buyCols, rows: buyRows, total: totalRow(buyCols, buyRows) }, { key: 'wasteReasons', columns: lostCols, rows: lostRows, total: totalRow(lostCols, lostRows) }],
  };
}
