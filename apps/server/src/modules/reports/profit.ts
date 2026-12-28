import type { Cell } from '@ubipos/contracts';
import { mulDiv, sum, type TaxShare, taxBreakdown } from '@ubipos/core';
import { share, type Source } from './source.ts';
import { bar, col, main, type Part, totalRow } from './table.ts';

interface Item { kind: 'product' | 'modifier'; owner: string; qty: number; waste: number; cost: number }
/** Reçete kaleminin `sold` adet için maliyeti. Fire, brüt miktarı büyütür: net 90 g, %10 kayıpla 100 g'dır. */
export function recipeCost(items: Item[], sold: number, factor: number): number {
  return sum(items.map((i) => {
    const used = (BigInt(i.qty) * BigInt(sold) * BigInt(factor) * 10_000n) / (1_000_000n * BigInt(10_000 - Math.min(9000, i.waste)));
    return mulDiv(Number(used), i.cost, 1_000_000);
  }));
}

/**
 * Kârlılık: vergisiz satış eksi reçete maliyeti. Maliyet bugünkü reçete ve son alış fiyatıyladır; ikram da maliyete girer, iade edilen ürünün malzemesi geri gelmez.
 * Reçetesi olmayan ürünün kârı bilinmez, ayrı tabloda durur.
 */
export function profit(s: Source): Part {
  const b = s.bills({ lines: true });
  const rows = s.all<{ id: string | null; portion: string | null; shares: string; kind: string; qty: number; total: number }>(
    `select +l.product_id id, l.portion_name portion, l.tax_shares shares, b.kind kind, sum(l.qty) qty, sum(l.total) total ${b.sql} group by 1, 2, 3, 4`, b.params);
  const items = Map.groupBy(s.all<Item>('select r.owner_kind kind, r.owner_id owner, r.qty qty, r.waste_bp waste, i.cost_per_thousand cost from recipe_items r join ingredients i on i.id = r.ingredient_id'), (x) => `${x.kind}:${x.owner}`);
  const known = new Map(s.all<{ id: string; name: string }>('select id, name from products').map((x) => [x.id, x.name]));
  const factors = Map.groupBy(s.all<{ product: string; name: string; factor: number; std: number }>('select product_id product, name, factor, is_default std from portions order by archived_at is not null'), (x) => x.product);
  const factorOf = (id: string, portion: string | null): number => {
    const list = factors.get(id) ?? [];
    const x = portion === null ? (list.find((p) => p.std) ?? list[0]) : list.find((p) => p.name === portion);
    return x?.factor ?? s.all<{ f: number }>('select ol.portion_factor f from bill_lines l indexed by bill_lines_product join order_lines ol on ol.id = l.order_line_id where l.product_id = @id and l.portion_name is @portion limit 1', { id, portion })[0]?.f ?? 1000;
  };
  interface Row { id: string | null; portion: string | null; name: string; sold: number; net: number; cost: number | null }
  const by = new Map<string, Row>();
  for (const r of rows) {
    const key = `${r.id}|${r.portion ?? ''}`;
    let x = by.get(key);
    if (!x) {
      const name = known.get(r.id ?? '') ?? s.one<{ name: string } | undefined>('select name from bill_lines where product_id is @id limit 1', { id: r.id })?.name ?? '';
      by.set(key, (x = { id: r.id, portion: r.portion, name: r.portion ? `${name} (${r.portion})` : name, sold: 0, net: 0, cost: null }));
    }
    if (r.kind === 'sale') x.sold += r.qty;
    x.net += sum(taxBreakdown([{ gross: r.total, shares: JSON.parse(r.shares) as TaxShare[] }]).map((t) => t.net));
  }
  const list = [...by.values()];
  // Vergi hesap başına yuvarlanır; ürünlere dağılan birkaç kuruşluk fark en büyük satıra yazılır, toplam vergi raporuyla aynı kalır.
  if (!s.r.category && list.length) {
    const t = s.bills();
    const { net } = s.one<{ net: number }>(`select sum(json_extract(j.value, '$.net')) net ${t.sql.replace(/\n\s*where/, ', json_each(b.taxes) j where')}`, t.params);
    const big = list.reduce((a, x) => (x.net > a.net ? x : a));
    big.net += net - sum(list.map((x) => x.net));
  }
  const extras = new Map<string, number>();
  if ([...items.keys()].some((k) => k.startsWith('modifier:'))) {
    const o = s.bills();
    for (const m of s.all<{ id: string; portion: string | null; modifier: string; factor: number; qty: number }>(
      `select l.product_id id, l.portion_name portion, json_extract(j.value, '$.id') modifier, l.portion_factor factor, sum(l.billed_qty * coalesce(json_extract(j.value, '$.qty'), 1)) qty
        from order_lines l indexed by lines_modified, json_each(l.modifiers) j where l.modifiers <> '[]' and l.billed_qty > 0${s.r.category ? ' and l.category_id = @category' : ''} and l.order_id in (select b.order_id ${o.sql} and b.kind = 'sale') group by 1, 2, 3, 4`, o.params)) {
      const key = `${m.id}|${m.portion ?? ''}`;
      extras.set(key, (extras.get(key) ?? 0) + recipeCost(items.get(`modifier:${m.modifier}`) ?? [], m.qty, m.factor));
    }
  }
  for (const [key, x] of by) {
    const own = x.id ? items.get(`product:${x.id}`) : undefined;
    if (own && x.id) x.cost = recipeCost(own, x.sold, factorOf(x.id, x.portion)) + (extras.get(key) ?? 0);
  }
  const priced = list.filter((x) => x.cost !== null).map((x) => ({ ...x, cost: x.cost as number, profit: x.net - (x.cost as number) })).sort((p, q) => q.profit - p.profit);
  const bare = list.filter((x) => x.cost === null).sort((p, q) => q.net - p.net);
  const net = sum(priced.map((x) => x.net));
  const cost = sum(priced.map((x) => x.cost));
  const columns = [col('product', 'text'), col('profit', 'money', bar), col('margin', 'percent', main), col('base', 'money'), col('cost', 'money'), col('sold', 'qty'), col('unitCost', 'money')];
  const table = priced.map((x): Cell[] => [x.name, x.profit, share(x.profit, x.net), x.net, x.cost, x.sold, x.sold ? mulDiv(x.cost, 1000, x.sold) : null]);
  const bareCols = [col('product', 'text'), col('sold', 'qty', main), col('base', 'money', main)];
  const bareRows = bare.map((x): Cell[] => [x.name, x.sold, x.net]);
  return {
    tiles: list.length ? [
      { key: 'profit', kind: 'money', value: priced.length ? net - cost : null }, { key: 'margin', kind: 'percent', value: share(net - cost, net) }, { key: 'recipeSales', kind: 'money', value: net }, { key: 'cost', kind: 'money', value: cost },
      { key: 'noRecipe', kind: 'money', value: sum(bare.map((x) => x.net)) },
    ] : [],
    tables: [{ key: 'profit', columns, rows: table, total: totalRow(columns, table, { margin: share(net - cost, net) }) }, { key: 'noRecipe', columns: bareCols, rows: bareRows, total: totalRow(bareCols, bareRows) }],
  };
}
