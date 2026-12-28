import type { Cell, Grouping, ReportChart, ReportColumn, ReportTable, ReportTile, ReportView } from '@ubipos/contracts';
import { mulDiv, sum } from '@ubipos/core';
import type Database from 'better-sqlite3';
import { closures, corrections, payments, staff, taxes } from './financial.ts';
import { profit } from './profit.ts';
import { autoGroup, groupStart, num, per, type ReportRequest, share, Source } from './source.ts';
import { stock } from './stock.ts';
import { bar, col, datesOf, main, type Part, totalRow } from './table.ts';


interface Totals { bills: number; guests: number; gross: number; discounts: number; comps: number; refunds: number; net: number; seated: number }
/** Gün sonu özetindeki tanımlarla aynı: iadeler ayrı eksi hesaptır, net ikisinin toplamıdır. */
export function totals(s: Source, prev = false): Totals {
  const range = prev ? s.r.prev : s.r.range;
  const out: Totals = { bills: 0, guests: 0, gross: 0, discounts: 0, comps: 0, refunds: 0, net: 0, seated: 0 };
  if (!range) return out;
  const b = s.bills({ range, so: prev });
  // Kişi sayısı siparişi kapatan hesapta durur; bölünen hesabın diğer parçaları ve iadesi de kişi başına girer.
  const rows = s.all<{ kind: string; n: number; guests: number; gross: number; discounts: number; comps: number; net: number; seated: number }>(
    `select b.kind kind, count(*) n, sum(b.guest_count) guests, sum(b.subtotal) gross, sum(b.discount) discounts, sum(b.comps) comps, sum(b.total) net,
      sum(case when b.guest_count > 0 or exists (select 1 from bills x where x.order_id = b.order_id and x.guest_count > 0) then b.total else 0 end) seated ${b.sql} group by +b.kind`, b.params);
  for (const x of rows) {
    out.net += x.net;
    out.seated += x.seated;
    if (x.kind === 'refund') out.refunds -= x.net;
    else Object.assign(out, { bills: x.n, guests: x.guests, gross: x.gross, discounts: x.discounts, comps: x.comps });
  }
  return out;
}
const headline = (s: Source): ReportTile[] => {
  const a = totals(s);
  const b = s.r.prev ? totals(s, true) : null;
  const tile = (key: string, kind: ReportTile['kind'], of: (t: Totals) => number | null): ReportTile => ({ key, kind, value: of(a), prev: b ? of(b) : null, up: 'good' });
  return [tile('net', 'money', (t) => t.net), tile('bills', 'int', (t) => t.bills), tile('avgBill', 'money', (t) => per(t.net, t.bills)), tile('guests', 'int', (t) => t.guests), tile('perGuest', 'money', (t) => per(t.seated, t.guests))];
};


function hourSeries(s: Source): { chart: ReportChart | null; table: ReportTable } {
  const fold = (rows: { hour: number; net: number; bills: number }[]) => {
    const m = new Map<number, { net: number; bills: number }>();
    for (const x of rows) m.set(x.hour, { net: (m.get(x.hour)?.net ?? 0) + x.net, bills: (m.get(x.hour)?.bills ?? 0) + x.bills });
    return m;
  };
  const cur = fold(s.hours());
  const old = s.r.prev ? fold(s.hours(s.r.prev)) : null;
  const seen = [...cur.keys(), ...(old?.keys() ?? [])].map(s.hourOrder);
  const first = Math.min(...seen);
  const list = seen.length ? Array.from({ length: Math.max(...seen) - first + 1 }, (_, i) => (first + i + Math.floor(s.r.dayStartMinutes / 60)) % 24) : [];
  const columns = [col('hour', 'hour'), col('net', 'money', main), col('bills', 'int', main), col('prevNet', 'money')];
  const rows = list.map((h): Cell[] => [h, cur.get(h)?.net ?? 0, cur.get(h)?.bills ?? 0, old?.get(h)?.net ?? 0]);
  return { chart: cur.size ? { kind: 'hour', table: 'series', points: rows.map((r) => ({ x: r[0] as number, value: r[1] as number, prev: r[3] as number })) } : null, table: { key: 'series', columns, rows, total: totalRow(columns, rows) } };
}
function daySeries(s: Source): { chart: ReportChart | null; table: ReportTable } {
  const { range, prev } = s.r;
  const read = (r: { from: string; to: string }) => {
    const b = s.bills({ range: r });
    return new Map(s.all<{ d: string; net: number; bills: number }>(`select b.business_date d, sum(b.total) net, count(case when b.kind = 'sale' then 1 end) bills ${b.sql} group by 1`, b.params).map((x) => [x.d, x]));
  };
  const g = autoGroup(range);
  const cur = read(range);
  const old = g === 'day' && prev ? read(prev) : null;
  const oldDates = prev ? datesOf(prev.from, prev.to) : [];
  const points = new Map<string, { net: number; bills: number; prev: number | null }>();
  datesOf(range.from, range.to).forEach((d, i) => {
    const key = groupStart(d, g);
    const p = points.get(key) ?? { net: 0, bills: 0, prev: old ? 0 : null };
    const x = cur.get(d);
    points.set(key, { net: p.net + (x?.net ?? 0), bills: p.bills + (x?.bills ?? 0), prev: old ? (old.get(oldDates[i] ?? '')?.net ?? 0) : null });
  });
  const kind = g === 'day' ? 'date' : g;
  const columns = [col('period', kind), col('net', 'money', main), col('bills', 'int', main), ...(old ? [col('prevNet', 'money')] : [])];
  const rows = [...points].map(([d, p]): Cell[] => [d, p.net, p.bills, ...(old ? [p.prev] : [])]);
  return { chart: cur.size ? { kind, table: 'series', points: [...points].map(([x, p]) => ({ x, value: p.net, prev: p.prev })) } : null, table: { key: 'series', columns, rows, total: totalRow(columns, rows) } };
}

function overview(s: Source): Part {
  const series = s.r.range.from === s.r.range.to ? hourSeries(s) : daySeries(s);
  const top = productRows(s).slice(0, 10).map((x): Cell[] => [x.name, x.qty, x.net]);
  return {
    tiles: headline(s), chart: series.chart,
    tables: [
      ...(series.chart ? [series.table] : []),
      { key: 'top', columns: [col('product', 'text'), col('qty', 'qty', main), col('net', 'money', bar)], rows: top },
      ...(s.r.financial ? [{ key: 'methods', columns: [col('method', 'text'), col('share', 'percent', main), col('amount', 'money', bar)], rows: methodRows(s) }] : []),
      typeTable(s, true),
    ],
  };
}
const methodRows = (s: Source): Cell[][] => {
  const p = payments(s).tables[0] as ReportTable;
  const at = (k: string) => p.columns.findIndex((c) => c.key === k);
  return p.rows.map((r) => [r[at('method')] ?? null, r[at('share')] ?? null, r[at('amount')] ?? null]);
};

function sales(s: Source): Part {
  const g: Grouping = s.r.group ?? 'day';
  const b = s.bills();
  type Row = { bills: number; guests: number; gross: number; discounts: number; comps: number; refunds: number; net: number; tax: number };
  const by = new Map<string, Row>();
  const at = (d: string): Row => {
    const key = groupStart(d, g);
    let x = by.get(key);
    if (!x) by.set(key, (x = { bills: 0, guests: 0, gross: 0, discounts: 0, comps: 0, refunds: 0, net: 0, tax: 0 }));
    return x;
  };
  for (const r of s.all<{ d: string; kind: string; n: number; guests: number; gross: number; discounts: number; comps: number; net: number }>(
    `select b.business_date d, b.kind kind, count(*) n, sum(b.guest_count) guests, sum(b.subtotal) gross, sum(b.discount) discounts, sum(b.comps) comps, sum(b.total) net ${b.sql} group by 1, 2 order by 1`, b.params)) {
    const x = at(r.d);
    x.net += r.net;
    if (r.kind === 'refund') x.refunds -= r.net;
    else {
      x.bills += r.n;
      x.guests += r.guests;
      x.gross += r.gross;
      x.discounts += r.discounts;
      x.comps += r.comps;
    }
  }
  for (const r of s.all<{ d: string; tax: number }>(`select b.business_date d, sum(${num('j.value', 'tax')}) tax ${b.sql.replace(/\n\s*where/, ', json_each(b.taxes) j where')} group by 1`, b.params)) at(r.d).tax += r.tax;
  const kind = g === 'day' ? 'date' : g;
  const columns = [col('period', kind), col('net', 'money', main), col('bills', 'int', main), col('avgBill', 'money'), col('guests', 'int'), col('gross', 'money'), col('discounts', 'money'), col('comps', 'money'), col('refunds', 'money'), col('tax', 'money')];
  const rows = [...by].map(([d, x]): Cell[] => [d, x.net, x.bills, per(x.net, x.bills), x.guests, x.gross, x.discounts, x.comps, x.refunds, x.tax]);
  // Kapalı günler tabloda yer tutmaz, grafikte boşluk olarak görünür.
  const slots = [...new Set(datesOf(s.r.range.from, s.r.range.to).map((d) => groupStart(d, g)))];
  const t = totals(s);
  return {
    tiles: headline(s), chart: rows.length > 1 ? { kind, table: 'periods', points: slots.map((x) => ({ x, value: by.get(x)?.net ?? 0, prev: null })) } : null,
    tables: [{ key: 'periods', columns, rows: rows.reverse(), total: totalRow(columns, rows, { avgBill: per(t.net, t.bills) }) }],
  };
}

export interface ProductRow { id: string | null; portion: string | null; name: string; categoryId: string | null; qty: number; gross: number; discounts: number; comps: number; refunds: number; net: number }
/** Ürün ve porsiyon başına satış; iade edilen adet düşülür. */
export function productRows(s: Source): ProductRow[] {
  const b = s.bills({ lines: true });
  const rows = s.all<{ id: string | null; portion: string | null; kind: string; qty: number; gross: number; discounts: number; comps: number; net: number }>(
    `select +l.product_id id, l.portion_name portion, b.kind kind, sum(l.qty) qty, sum(l.list) gross, sum(l.discount) discounts, sum(l.comp) comps, sum(l.total) net ${b.sql} group by 1, 2, 3`, b.params);
  const known = new Map(s.all<{ id: string; name: string; c: string }>('select id, name, category_id c from products').map((x) => [x.id, x]));
  const by = new Map<string, ProductRow>();
  for (const r of rows) {
    const key = `${r.id}|${r.portion ?? ''}`;
    const p = known.get(r.id ?? '');
    let x = by.get(key);
    if (!x) {
      const name = p?.name ?? s.one<{ name: string } | undefined>('select name from bill_lines where product_id is @id limit 1', { id: r.id })?.name ?? '';
      by.set(key, (x = { id: r.id, portion: r.portion, name: r.portion ? `${name} (${r.portion})` : name, categoryId: p?.c ?? null, qty: 0, gross: 0, discounts: 0, comps: 0, refunds: 0, net: 0 }));
    }
    x.qty += r.qty;
    x.net += r.net;
    if (r.kind === 'refund') x.refunds -= r.net;
    else {
      x.gross += r.gross;
      x.discounts += r.discounts;
      x.comps += r.comps;
    }
  }
  return [...by.values()].sort((a, z) => z.net - a.net || z.qty - a.qty || a.name.localeCompare(z.name));
}
const MONEY = [col('gross', 'money'), col('discounts', 'money'), col('comps', 'money'), col('refunds', 'money')];
function products(s: Source): Part {
  const list = productRows(s);
  const cats = s.names('categories');
  const net = sum(list.map((x) => x.net));
  const columns = [col('product', 'text'), col('qty', 'qty', main), col('net', 'money', bar), col('share', 'percent'), ...MONEY, col('category', 'text')];
  const rows = list.map((x): Cell[] => [x.name, x.qty, x.net, share(x.net, net), x.gross, x.discounts, x.comps, x.refunds, cats.get(x.categoryId) ?? null]);
  return { tiles: [{ key: 'net', kind: 'money', value: net }, { key: 'qty', kind: 'qty', value: sum(list.map((x) => x.qty)) }, { key: 'kinds', kind: 'int', value: list.length }], tables: [{ key: 'products', columns, rows, total: totalRow(columns, rows) }] };
}
function categories(s: Source): Part {
  const b = s.bills({ lines: true });
  const cats = s.names('categories');
  // İade satırının liste tutarı da eksidir; brüt yalnız satıştan toplanır.
  const list = s.all<{ id: string | null; qty: number; gross: number; discounts: number; comps: number; refunds: number; net: number }>(
    `select +l.category_id id, sum(l.qty) qty, sum(case when b.kind = 'sale' then l.list else 0 end) gross, sum(l.discount) discounts, sum(l.comp) comps, -sum(case when b.kind = 'refund' then l.total else 0 end) refunds, sum(l.total) net ${b.sql} group by 1 order by net desc`, b.params);
  const net = sum(list.map((x) => x.net));
  const columns = [col('category', 'text'), col('share', 'percent', main), col('net', 'money', bar), col('qty', 'qty'), ...MONEY];
  const rows = list.map((x): Cell[] => [cats.get(x.id) ?? null, share(x.net, net), x.net, x.qty, x.gross, x.discounts, x.comps, x.refunds]);
  return { tiles: [], tables: [{ key: 'categories', columns, rows, total: totalRow(columns, rows) }] };
}

function hours(s: Source): Part {
  const list = s.hours();
  const net = sum(list.map((x) => x.net));
  const dayOf = (d: string) => (new Date(`${d}T00:00:00Z`).getUTCDay() + 6) % 7;
  const days = new Map([...Map.groupBy(new Set(list.map((x) => x.date)), dayOf)].map(([k, v]) => [k, v.length]));
  const open = sum(days.values());
  const add = <K>(key: (x: (typeof list)[number]) => K) => {
    const m = new Map<K, { net: number; bills: number }>();
    for (const x of list) m.set(key(x), { net: (m.get(key(x))?.net ?? 0) + x.net, bills: (m.get(key(x))?.bills ?? 0) + x.bills });
    return m;
  };
  const byHour = [...add((x) => x.hour)].sort(([a], [b]) => s.hourOrder(a) - s.hourOrder(b));
  const byDay = [...add((x) => dayOf(x.date))].sort(([a], [b]) => a - b);
  const cell = add((x) => `${dayOf(x.date)}|${x.hour}`);
  const seen = byHour.map(([h]) => s.hourOrder(h));
  const span = seen.length ? Array.from({ length: (seen.at(-1) as number) - (seen[0] as number) + 1 }, (_, i) => ((byHour[0]?.[0] as number) + i) % 24) : [];
  const hourCols = [col('hour', 'hour'), col('net', 'money', bar), col('bills', 'int', main), col('dayAvg', 'money'), col('share', 'percent')];
  const hourRows = byHour.map(([h, x]): Cell[] => [h, x.net, x.bills, per(x.net, open), share(x.net, net)]);
  const dayCols = [col('weekday', 'weekday'), col('dayAvg', 'money', bar), col('bills', 'int', main), col('net', 'money'), col('days', 'int'), col('share', 'percent')];
  const dayRows = byDay.map(([d, x]): Cell[] => [d, per(x.net, days.get(d) ?? 0), x.bills, x.net, days.get(d) ?? 0, share(x.net, net)]);
  if (!list.length) return { tiles: [], tables: [] };
  return {
    tiles: [],
    tables: [
      // Dönemde kaç cumartesi olduğu sonucu değiştirmesin diye günlük ortalama yazılır.
      { key: 'grid', heat: true, columns: [col('weekday', 'weekday'), ...span.map((hour) => col('hour', 'money', { hour }))], rows: byDay.map(([d]): Cell[] => [d, ...span.map((h) => per(cell.get(`${d}|${h}`)?.net ?? 0, days.get(d) ?? 0))]) },
      { key: 'hours', columns: hourCols, rows: hourRows, total: totalRow(hourCols, hourRows) },
      { key: 'weekdays', columns: dayCols, rows: dayRows, total: totalRow(dayCols, dayRows, { dayAvg: per(net, open) }) },
    ],
  };
}

function tables(s: Source): Part {
  const b = s.bills({ orders: true });
  type Sum = { orders: number; guests: number; net: number; seated: number; ms: number; closed: number };
  const list = s.all<Sum & { id: string }>(
    `select +o.table_id id, count(distinct case when b.kind = 'sale' then b.order_id end) orders, sum(b.guest_count) guests, sum(b.total) net, sum(case when o.guests > 0 then b.total else 0 end) seated,
      sum(case when b.kind = 'sale' and b.closed_at = o.closed_at then o.closed_at - o.opened_at else 0 end) ms, count(case when b.kind = 'sale' and b.closed_at = o.closed_at then 1 end) closed ${b.sql} and o.table_id is not null group by 1`, b.params);
  const { days } = s.one<{ days: number }>(`select count(distinct b.business_date) days ${s.bills().sql}`);
  const info = new Map(s.all<{ id: string; name: string; area: string | null; archived: number | null }>('select id, name, area_id area, archived_at archived from tables').map((x) => [x.id, x]));
  const areas = s.names('areas');
  const minutes = (x: Sum) => (x.closed ? Math.round(x.ms / x.closed / 60_000) : null);
  const turns = (orders: number, places: number) => (days && places ? mulDiv(orders, 10, days * places) * 100 : null);
  const add = (xs: Sum[]): Sum => xs.reduce((a, x) => ({ orders: a.orders + x.orders, guests: a.guests + x.guests, net: a.net + x.net, seated: a.seated + x.seated, ms: a.ms + x.ms, closed: a.closed + x.closed }), { orders: 0, guests: 0, net: 0, seated: 0, ms: 0, closed: 0 });
  const rest = [col('perGuest', 'money'), col('guests', 'int'), col('turns', 'qty')];
  const cells = (x: Sum, places: number): Cell[] => [x.net, x.orders, minutes(x), per(x.seated, x.guests), x.guests, turns(x.orders, places)];
  const columns = [col('table', 'text'), col('net', 'money', bar), col('orders', 'int'), col('duration', 'minutes', main), ...rest, col('area', 'text')];
  const rows = list.sort((a, z) => z.net - a.net).map((x): Cell[] => [info.get(x.id)?.name ?? null, ...cells(x, 1), areas.get(info.get(x.id)?.area ?? null) ?? null]);
  const areaCols = [col('area', 'text'), col('net', 'money', bar), col('orders', 'int'), col('duration', 'minutes', main), ...rest];
  const byArea = [...Map.groupBy(list, (x) => info.get(x.id)?.area ?? null)].map(([a, xs]) => ({ a, x: add(xs), places: [...info.values()].filter((t) => t.area === a && (!t.archived || xs.some((y) => y.id === t.id))).length })).sort((p, q) => q.x.net - p.x.net);
  const all = add(list);
  const over = { duration: minutes(all), perGuest: per(all.seated, all.guests), turns: null };
  const areaRows = byArea.map(({ a, x, places }): Cell[] => [areas.get(a) ?? null, ...cells(x, places)]);
  return {
    tiles: [{ key: 'net', kind: 'money', value: all.net }, { key: 'orders', kind: 'int', value: all.orders }, { key: 'duration', kind: 'minutes', value: over.duration }, { key: 'perGuest', kind: 'money', value: over.perGuest }],
    tables: [{ key: 'areas', columns: areaCols, rows: areaRows, total: totalRow(areaCols, areaRows, over) }, { key: 'tables', columns, rows, total: totalRow(columns, rows, over) }],
  };
}

function typeTable(s: Source, short = false): ReportTable {
  const b = s.bills({ orders: true });
  const list = s.all<{ type: string; orders: number; bills: number; guests: number; net: number }>(`select +o.type type, count(distinct b.order_id) orders, count(case when b.kind = 'sale' then 1 end) bills, sum(b.guest_count) guests, sum(b.total) net ${b.sql} group by 1 order by net desc`, b.params);
  const net = sum(list.map((x) => x.net));
  if (short) return { key: 'types', columns: [col('type', 'type'), col('share', 'percent', main), col('net', 'money', bar)], rows: list.map((x) => [x.type, share(x.net, net), x.net]) };
  const columns = [col('type', 'type'), col('share', 'percent', main), col('net', 'money', bar), col('orders', 'int'), col('bills', 'int'), col('avgBill', 'money'), col('guests', 'int')];
  const rows = list.map((x): Cell[] => [x.type, share(x.net, net), x.net, x.orders, x.bills, per(x.net, x.bills), x.guests]);
  return { key: 'types', columns, rows, total: totalRow(columns, rows, { avgBill: per(net, sum(list.map((x) => x.bills))) }) };
}

function delivery(s: Source): Part {
  const b = s.bills({ orders: true });
  type Key = { courier: string | null; platform: string; district: string };
  const money = s.all<Key & { orders: number; net: number; fee: number }>(
    `select d.courier_id courier, d.platform platform, d.district district, count(distinct case when b.kind = 'sale' then b.order_id end) orders, sum(b.total) net, sum(case when b.kind = 'sale' and b.closed_at = o.closed_at then d.fee else 0 end) fee
      ${b.sql.replace(/\n\s*where/, ' cross join deliveries d on d.order_id = b.order_id where')} and o.type = 'delivery' group by 1, 2, 3`, b.params);
  const trips = s.all<Key & { returned: number; road: number; roadN: number; whole: number; wholeN: number }>(
    `select d.courier_id courier, d.platform platform, d.district district, count(case when d.status = 'returned' then 1 end) returned, sum(case when d.left_at is not null and d.delivered_at is not null then d.delivered_at - d.left_at else 0 end) road, count(case when d.left_at is not null and d.delivered_at is not null then 1 end) roadN,
      sum(case when d.delivered_at is not null then d.delivered_at - d.created_at else 0 end) whole, count(d.delivered_at) wholeN
      from orders o indexed by orders_date cross join deliveries d on d.order_id = o.id where o.business_date between @from and @to and o.type = 'delivery' and ${s.real('o.opened_at', 'o.id')} group by 1, 2, 3`);
  if (!money.length && !trips.length) return { tiles: [], tables: [] };
  const net = sum(money.map((x) => x.net));
  const minutes = (ms: number, n: number) => (n ? Math.round(ms / n / 60_000) : null);
  const table = (key: string, first: ReportColumn, of: (x: Key) => string | null, name: (k: string | null) => Cell): ReportTable => {
    const m = Map.groupBy(money, of);
    const d = Map.groupBy(trips, of);
    const columns = [first, col('net', 'money', bar), col('orders', 'int', main), col('road', 'minutes'), col('whole', 'minutes'), col('returned', 'int'), col('fee', 'money'), col('share', 'percent')];
    const rows = [...new Set([...m.keys(), ...d.keys()])].map((k): Cell[] => {
      const a = m.get(k) ?? [];
      const t = d.get(k) ?? [];
      const n = sum(a.map((x) => x.net));
      return [name(k), n, sum(a.map((x) => x.orders)), minutes(sum(t.map((x) => x.road)), sum(t.map((x) => x.roadN))), minutes(sum(t.map((x) => x.whole)), sum(t.map((x) => x.wholeN))), sum(t.map((x) => x.returned)), sum(a.map((x) => x.fee)), share(n, net)];
    }).sort((p, q) => Number(q[1]) - Number(p[1]));
    return { key, columns, rows, total: totalRow(columns, rows) };
  };
  const couriers = s.names('couriers');
  return {
    tiles: [
      { key: 'net', kind: 'money', value: net }, { key: 'orders', kind: 'int', value: sum(money.map((x) => x.orders)) }, { key: 'whole', kind: 'minutes', value: minutes(sum(trips.map((x) => x.whole)), sum(trips.map((x) => x.wholeN))) },
      { key: 'returned', kind: 'int', value: sum(trips.map((x) => x.returned)) },
    ],
    tables: [
      table('couriers', col('courier', 'text'), (x) => x.courier, (k) => couriers.get(k) ?? null),
      table('platforms', col('platform', 'text'), (x) => x.platform || null, (k) => k),
      ...(trips.some((x) => x.district) || money.some((x) => x.district) ? [table('districts', col('district', 'text'), (x) => x.district || null, (k) => k)] : []),
    ],
  };
}

const BUILD: Record<ReportRequest['name'], (s: Source) => Part> = {
  overview, sales, products, categories, hours, tables, delivery, payments, taxes, staff, corrections, profit, stock, closures,
  types: (s) => ({ tiles: [], tables: [typeTable(s)] }),
};
/** Bütün sorgular tek okuma anındadır: rapor hesaplanırken kapanan hesap toplamları birbirinden ayırmaz. */
export function buildReport(db: Database.Database, r: ReportRequest): ReportView {
  return db.transaction(() => {
    const s = new Source(db, r);
    const { tiles, tables: list, chart = null } = BUILD[r.name](s);
    const compared = tiles.some((x) => x.prev !== undefined && x.prev !== null) || !!chart?.points.some((p) => p.prev !== null);
    return { name: r.name, ...r.range, today: r.today, prev: compared ? r.prev : null, training: s.trainingBills, tiles, chart, tables: list.filter((t) => t.rows.length) };
  })();
}
