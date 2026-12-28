import type { Cell, Grouping, ReportColumn, ReportTable } from '@ubipos/contracts';
import { mulDiv, sum } from '@ubipos/core';
import { groupStart, num, per, share, type Source } from './source.ts';
import { bar, col, main, type Part, totalRow } from './table.ts';

/** Alınan para. Ödemenin günü, paranın alındığı iş günüdür; açık hesaba yapılmış ara ödeme de buradadır. */
export function payments(s: Source): Part {
  const skip = s.trainingAnywhere ? ' and p.bill_id not in (select id from bills where training = 1)' : '';
  type Row = { d: string; id: string; name: string; kind: string; amount: number; back: number; tips: number; n: number };
  const list = s.all<Row>(
    `select p.business_date d, p.method_id id, p.method_name name, p.kind kind, sum(p.amount) amount, sum(case when p.amount < 0 then -p.amount else 0 end) back, sum(p.tip) tips, count(case when p.amount > 0 then 1 end) n
      from payments p indexed by payments_date where p.business_date between @from and @to${skip} group by 1, 2, 3, 4`);
  // Ters çevrilen ödeme sayılmaz; tutarı zaten eksi kaydıyla sıfırlanır.
  const reversed = new Map(s.all<{ id: string; n: number }>(`select x.method_id id, count(*) n from payments p indexed by payments_date join payments x on x.id = substr(p.reference, 5) where p.business_date between @from and @to and p.reference like 'rev:%'${skip} group by 1`).map((x) => [x.id, x.n]));
  const current = new Map(s.all<{ id: string; name: string }>('select id, name from payment_methods').map((x) => [x.id, x.name]));
  const methods = [...Map.groupBy(list, (x) => x.id)].map(([id, g]) => ({ id, name: current.get(id) ?? g[0]?.name ?? '', amount: sum(g.map((x) => x.amount)), back: sum(g.map((x) => x.back)), tips: sum(g.map((x) => x.tips)), n: sum(g.map((x) => x.n)) - (reversed.get(id) ?? 0) }))
    .sort((a, b) => b.amount - a.amount);
  const total = sum(methods.map((x) => x.amount));
  const columns = [col('method', 'text'), col('share', 'percent', main), col('amount', 'money', bar), col('count', 'int'), col('back', 'money'), col('tips', 'money')];
  const rows = methods.map((x): Cell[] => [x.name, share(x.amount, total), x.amount, x.n, x.back, x.tips]);
  const dayCols: ReportColumn[] = [col('period', 'date'), col('amount', 'money', main), ...methods.map((m) => col(`m:${m.id}`, 'money', { name: m.name })), col('tips', 'money')];
  const days = [...Map.groupBy(list, (x) => x.d)].sort(([a], [b]) => (a < b ? 1 : -1)).map(([d, g]): Cell[] => [d, sum(g.map((x) => x.amount)), ...methods.map((m) => sum(g.filter((x) => x.id === m.id).map((x) => x.amount))), sum(g.map((x) => x.tips))]);
  const expenses = s.all<{ category: string; amount: number; n: number }>(`select m.category category, sum(abs(m.amount)) amount, count(*) n from cash_movements m indexed by movements_date where m.business_date between @from and @to and m.kind = 'expense' and ${s.real('m.at')} group by 1 order by 2 desc`);
  const account = s.all<{ id: string | null; name: string | null; amount: number; n: number }>(`select l.method_id id, max(pm.name) name, -sum(l.amount) amount, count(*) n from customer_ledger l left join payment_methods pm on pm.id = l.method_id where l.business_date between @from and @to and l.kind = 'payment' and ${s.real('l.at')} group by 1 order by 3 desc`);
  const expenseCols = [col('expense', 'text'), col('count', 'int', main), col('amount', 'money', main)];
  const expenseRows = expenses.map((x): Cell[] => [x.category, x.n, x.amount]);
  const accountCols = [col('method', 'text'), col('count', 'int', main), col('amount', 'money', main)];
  const accountRows = account.map((x): Cell[] => [x.name, x.n, x.amount]);
  return {
    tiles: list.length ? [{ key: 'received', kind: 'money', value: total }, { key: 'tips', kind: 'money', value: sum(methods.map((x) => x.tips)) }, ...(expenses.length ? [{ key: 'expenses', kind: 'money' as const, value: sum(expenses.map((x) => x.amount)) }] : [])] : [],
    tables: [
      { key: 'methods', columns, rows, total: totalRow(columns, rows) },
      ...(days.length > 1 ? [{ key: 'days', columns: dayCols, rows: days, total: totalRow(dayCols, days) }] : []),
      { key: 'collections', columns: accountCols, rows: accountRows, total: totalRow(accountCols, accountRows) },
      { key: 'expenses', columns: expenseCols, rows: expenseRows, total: totalRow(expenseCols, expenseRows) },
    ],
  };
}

interface Tax { gross: number; net: number; tax: number }
export function taxes(s: Source): Part {
  const g: Grouping = s.r.group ?? 'month';
  const b = s.bills();
  const list = s.all<Tax & { d: string; rate: number }>(
    `select b.business_date d, ${num('j.value', 'rateBp')} rate, sum(${num('j.value', 'gross')}) gross, sum(${num('j.value', 'net')}) net, sum(${num('j.value', 'tax')}) tax ${b.sql.replace(/\n\s*where/, ', json_each(b.taxes) j where')} group by 1, 2`, b.params);
  const add = (xs: Tax[]): Tax => ({ gross: sum(xs.map((x) => x.gross)), net: sum(xs.map((x) => x.net)), tax: sum(xs.map((x) => x.tax)) });
  const byRate = [...Map.groupBy(list, (x) => x.rate)].sort(([a], [b2]) => b2 - a).map(([rate, xs]) => ({ rate, ...add(xs) }));
  const all = add(list);
  const columns = [col('rate', 'percent'), col('base', 'money', main), col('tax', 'money', main), col('withTax', 'money')];
  const rows = byRate.map((x): Cell[] => [x.rate, x.net, x.tax, x.gross]);
  const kind = g === 'day' ? 'date' : g;
  const periodCols: ReportColumn[] = [col('period', kind), col('base', 'money', main), col('tax', 'money', main), ...byRate.flatMap((x) => [col('base', 'money', { rate: x.rate }), col('tax', 'money', { rate: x.rate })]), col('withTax', 'money')];
  const periods = [...Map.groupBy(list, (x) => groupStart(x.d, g))].sort(([a], [z]) => (a < z ? 1 : -1)).map(([d, xs]): Cell[] => {
    const t = add(xs);
    return [d, t.net, t.tax, ...byRate.flatMap((r) => {
      const x = add(xs.filter((y) => y.rate === r.rate));
      return [x.net, x.tax];
    }), t.gross];
  });
  return {
    tiles: list.length ? [{ key: 'withTax', kind: 'money', value: all.gross }, { key: 'base', kind: 'money', value: all.net }, { key: 'tax', kind: 'money', value: all.tax }] : [],
    tables: [{ key: 'rates', columns, rows, total: columns.map((_, i) => [null, all.net, all.tax, all.gross][i] ?? null) }, { key: 'periods', columns: periodCols, rows: periods, total: periodCols.map((_, i) => (i ? sum(periods.map((r) => Number(r[i]))) : null)) }],
  };
}

export function staff(s: Source): Part {
  const b = s.bills();
  type Row = { id: string | null; orders: number; bills: number; guests: number; net: number; tips: number; discounts: number; comps: number };
  const list = s.all<Row>(`select b.waiter_id id, count(distinct b.order_id) orders, count(case when b.kind = 'sale' then 1 end) bills, sum(b.guest_count) guests, sum(b.total) net, sum(b.tips) tips, sum(b.discount) discounts, sum(b.comps) comps ${b.sql} group by 1 order by net desc`, b.params);
  const voids = new Map(voidRows(s).map((x) => [x.id, x.amount]));
  const users = s.names('users');
  const ids = [...new Set([...list.map((x) => x.id), ...voids.keys()])];
  const net = sum(list.map((x) => x.net));
  const columns = [col('person', 'text'), col('net', 'money', bar), col('orders', 'int', main), col('share', 'percent'), col('bills', 'int'), col('avgBill', 'money'), col('guests', 'int'), col('tips', 'money'), col('discounts', 'money'), col('comps', 'money'), col('voids', 'money')];
  const rows = ids.map((id): Cell[] => {
    const x = list.find((y) => y.id === id);
    return [users.get(id) ?? null, x?.net ?? 0, x?.orders ?? 0, share(x?.net ?? 0, net), x?.bills ?? 0, per(x?.net ?? 0, x?.bills ?? 0), x?.guests ?? 0, x?.tips ?? 0, x?.discounts ?? 0, x?.comps ?? 0, voids.get(id) ?? 0];
  });
  const skip = s.trainingAnywhere ? ' and p.bill_id not in (select id from bills where training = 1)' : '';
  const cashiers = s.r.type ? [] : s.all<{ id: string | null; n: number; cash: number; amount: number }>(`select p.user_id id, count(case when p.amount > 0 then 1 end) n, sum(case when p.kind = 'cash' then p.amount else 0 end) cash, sum(p.amount) amount from payments p indexed by payments_date where p.business_date between @from and @to${skip} group by 1 order by amount desc`);
  const cashCols = [col('person', 'text'), col('amount', 'money', bar), col('cash', 'money', main), col('count', 'int')];
  const cashRows = cashiers.map((x): Cell[] => [users.get(x.id) ?? null, x.amount, x.cash, x.n]);
  return {
    tiles: [],
    tables: [{ key: 'staff', columns, rows, total: totalRow(columns, rows, { avgBill: per(net, sum(list.map((x) => x.bills))) }) }, { key: 'cashiers', columns: cashCols, rows: cashRows, total: totalRow(cashCols, cashRows) }],
  };
}
const voidRows = (s: Source) => s.all<{ id: string | null; amount: number }>(
  `select e.user_id id, sum(e.amount) amount from line_events e indexed by line_events_date${s.r.type ? ' join orders o on o.id = e.order_id' : ''} where e.business_date between @from and @to and e.kind = 'void'${s.r.type ? ' and o.type = @type' : ''} and ${s.real('e.at', 'e.order_id')} group by 1`);

const VIEW_LIMIT = 500;
/** `line`: iptal edilen satır; adı ve hesap numarası yalnız listelenen kayıtlar için sonradan okunur. */
interface Correction { line?: string; at: number; kind: 'discount' | 'comp' | 'void' | 'refund'; amount: number; item: string | null; qty: number | null; user: string | null; approver: string | null; reason: string | null; doc: string }
/**
 * İndirim, ikram, iptal ve iade; kim, ne zaman, neden. İndirim ve ikram kapanan hesaptaki tutarıyla yazılır, böylece toplamları gün sonuyla aynıdır;
 * kişi ve neden, o satırın veya siparişin son kaydından gelir.
 */
export function corrections(s: Source): Part {
  const b = s.bills({ anyone: true });
  const users = s.names('users');
  const out: Correction[] = [];
  const add = (x: Correction) => {
    if (x.amount && (!s.r.user || x.user === s.r.user)) out.push(x);
  };
  const last = (kind: string) => `(select e.rowid from line_events e where e.order_id = l.order_id and e.kind = '${kind}' and (e.line_id = l.line_id or e.line_id = l.root_id) order by e.at desc, e.rowid desc limit 1)`;
  const lines = s.all<{ bill: string; doc: number; closed: number; order_id: string; name: string; portion: string | null; qty: number; discount: number; comp: number; ol_discount: number | null; ol_qty: number | null; own: number; at: number | null; user: string | null; approver: string | null; reason: string | null }>(
    `with l as materialized (select b.id bill, b.number doc, b.closed_at closed, b.order_id order_id, bl.name name, bl.portion_name portion, bl.qty qty, bl.discount discount, bl.comp comp, bl.order_line_id line_id, ol.split_from_id root_id, ol.discount ol_discount, ol.qty - ol.voided_qty ol_qty, o.id is not null own
        ${b.sql.replace(/\n\s*where/, ' cross join bill_lines bl indexed by bill_lines_cut on bl.bill_id = b.id left join order_lines ol indexed by lines_adjusted on ol.id = bl.order_line_id and (ol.split_from_id is not null or ol.discount <> 0) left join orders o indexed by orders_discounted on o.id = b.order_id and o.discount is not null where')} and b.kind = 'sale' and (b.discount > 0 or b.comps > 0) and (bl.discount > 0 or bl.comp > 0))
      select l.*, e.at at, e.user_id user, e.approver_id approver, e.reason reason from l left join line_events e on e.rowid = case when l.comp > 0 then ${last('comp')} else ${last('discount')} end`, b.params);
  const rest = new Map<string, { amount: number; closed: number; order: string; doc: number }>();
  for (const x of lines) {
    const item = x.portion ? `${x.name} (${x.portion})` : x.name;
    const row = { at: x.at ?? x.closed, item, qty: x.qty, user: x.user, approver: x.approver, reason: x.reason, doc: String(x.doc) };
    if (x.comp) add({ ...row, kind: 'comp', amount: x.comp });
    if (!x.discount) continue;
    // Satırın kendi indirimi kadarı satıra, kalanı siparişe yapılan indirime yazılır.
    const line = x.own ? Math.min(x.discount, x.ol_qty ? mulDiv(x.ol_discount ?? 0, x.qty, x.ol_qty) : 0) : x.discount;
    add({ ...row, kind: 'discount', amount: line });
    if (x.discount > line) rest.set(x.bill, { amount: (rest.get(x.bill)?.amount ?? 0) + x.discount - line, closed: x.closed, order: x.order_id, doc: x.doc });
  }
  const audit = s.db.prepare("select at, user_id user, approver_id approver, json_extract(details, '$.reason') reason from audit_log where entity = @entity and entity_id = @id and action = @action order by seq desc limit 1");
  type Who = { at: number; user: string | null; approver: string | null; reason: string | null } | undefined;
  for (const x of rest.values()) {
    const who = audit.get({ entity: 'order', id: x.order, action: 'order.discount' }) as Who;
    // Kaydı olmayan sipariş indirimi, müşteri kartındaki indirimdir.
    add({ at: who?.at ?? x.closed, kind: 'discount', amount: x.amount, item: null, qty: null, user: who?.user ?? null, approver: who?.approver ?? null, reason: who?.reason ?? null, doc: String(x.doc) });
  }
  for (const e of s.all<{ at: number; amount: number; qty: number; line: string; user: string | null; approver: string | null; reason: string }>(
    `select e.at at, e.amount amount, e.qty qty, e.line_id line, e.user_id user, e.approver_id approver, e.reason reason
      from line_events e indexed by line_events_date where e.business_date between @from and @to and e.kind = 'void' and ${s.real('e.at', 'e.order_id')}`)) add({ ...e, kind: 'void', item: null, doc: '' });
  for (const x of s.all<{ id: string; of: string; at: number; amount: number; user: string | null; reason: string; doc: number }>(`select b.id id, b.refund_of_id "of", b.closed_at at, -b.total amount, b.user_id user, b.reason reason, b.number doc ${b.sql} and b.kind = 'refund'`, b.params)) {
    const who = s.all<{ approver: string | null }>("select approver_id approver from audit_log where entity = 'bill' and entity_id = @id and action = 'bill.refund' and at = @at limit 1", { id: x.of, at: x.at })[0];
    add({ at: x.at, kind: 'refund', amount: x.amount, item: null, qty: null, user: x.user, approver: who?.approver ?? null, reason: x.reason, doc: String(x.doc) });
  }
  out.sort((x, y) => y.at - x.at);
  const KINDS = ['discount', 'comp', 'void', 'refund'] as const;
  const of = (k: Correction['kind'], xs = out) => sum(xs.filter((x) => x.kind === k).map((x) => x.amount));
  const promo = s.r.user ? null : s.one<{ amount: number | null; n: number }>(
    `select sum(((l.list_price - l.unit_price) * l.billed_qty + 500) / 1000) amount, count(distinct l.order_id) n from order_lines l indexed by lines_promo where l.list_price is not null and l.comped = 0 and l.order_id in (select b.order_id ${b.sql} and b.kind = 'sale')`, b.params);
  const people = [...Map.groupBy(out, (x) => x.user)].map(([user, xs]): Cell[] => [users.get(user) ?? null, sum(xs.map((x) => x.amount)), xs.length, ...KINDS.map((k) => of(k, xs))]).sort((x, y) => Number(y[1]) - Number(x[1]));
  const peopleCols = [col('person', 'text'), col('amount', 'money', bar), col('count', 'int', main), col('discounts', 'money'), col('comps', 'money'), col('voids', 'money'), col('refunds', 'money')];
  const reasons = [...Map.groupBy(out, (x) => `${x.kind}|${x.reason ?? ''}`).values()].map((xs): Cell[] => [xs[0]?.reason || null, xs[0]?.kind ?? null, sum(xs.map((x) => x.amount)), xs.length]).sort((x, y) => Number(y[2]) - Number(x[2]));
  const reasonCols = [col('reason', 'text'), col('kind', 'label', main), col('amount', 'money', main), col('count', 'int')];
  const shown = s.r.full ? out : out.slice(0, VIEW_LIMIT);
  const voided = s.db.prepare("select l.name name, l.portion_name portion, (select max(x.number) from bills x where x.order_id = l.order_id and x.kind = 'sale') doc from order_lines l where l.id = ?");
  for (const x of shown) {
    const l = x.line ? (voided.get(x.line) as { name: string; portion: string | null; doc: number | null } | undefined) : undefined;
    if (l) Object.assign(x, { item: l.portion ? `${l.name} (${l.portion})` : l.name, doc: l.doc === null ? '' : String(l.doc) });
  }
  const listCols = [col('at', 'dateTime'), col('kind', 'label', main), col('amount', 'money', main), col('item', 'text'), col('qty', 'qty'), col('person', 'text'), col('approver', 'text'), col('reason', 'text'), col('bill', 'text')];
  const list: ReportTable = { key: 'list', columns: listCols, rows: shown.map((x) => [x.at, x.kind, x.amount, x.item, x.qty, users.get(x.user) ?? null, users.get(x.approver) ?? null, x.reason || null, x.doc || null]), ...(out.length > shown.length ? { more: out.length - shown.length } : {}) };
  return {
    tiles: out.length || promo?.amount ? [
      ...KINDS.map((k) => ({ key: `${k}s`, kind: 'money' as const, value: of(k) })), ...(promo?.amount ? [{ key: 'promo', kind: 'money' as const, value: promo.amount }] : []),
    ] : [],
    tables: [{ key: 'people', columns: peopleCols, rows: people, total: totalRow(peopleCols, people) }, { key: 'reasons', columns: reasonCols, rows: reasons, total: totalRow(reasonCols, reasons) }, list],
  };
}

export function closures(s: Source): Part {
  type Row = { id: string; z: number; d: string; at: number; by: string | null; net: number; bills: number; refunds: number; difference: number; training: number };
  const list = s.all<Row>(
    `select id, z_number z, business_date d, to_at at, closed_by "by", training, ${num('summary', 'net')} net, ${num('summary', 'bills')} bills, ${num('summary', 'refunds')} refunds, ${num('summary', 'cash.difference')} difference
      from day_closures where business_date between @from and @to order by z_number desc`);
  const users = s.names('users');
  const columns = [col('period', 'date'), col('net', 'money', main), col('z', 'text', main), col('bills', 'int'), col('refunds', 'money'), col('difference', 'money'), col('person', 'text'), col('closedAt', 'dateTime')];
  const table = (key: string, xs: Row[]): ReportTable => {
    const rows = xs.map((x): Cell[] => [x.d, x.net, String(x.z), x.bills, x.refunds, x.difference, users.get(x.by) ?? null, x.at]);
    return { key, columns, rows, total: totalRow(columns, rows), ids: xs.map((x) => x.id) };
  };
  const real = list.filter((x) => !x.training);
  return {
    tiles: real.length ? [{ key: 'net', kind: 'money', value: sum(real.map((x) => x.net)) }, { key: 'closures', kind: 'int', value: real.length }, { key: 'difference', kind: 'money', value: sum(real.map((x) => x.difference)) }] : [],
    tables: [table('closures', real), table('trainingClosures', list.filter((x) => x.training))],
  };
}
