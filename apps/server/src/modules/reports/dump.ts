import type { Cell, CellEnv, ReportExport } from '@ubipos/contracts';
import { cellText, columnTitle, type ReportColumn } from '@ubipos/contracts';
import { allocate, currencyDigits, type TaxPart, type TaxShare } from '@ubipos/core';
import type { Source } from './source.ts';
import { col } from './table.ts';
import { currencySymbol, decimal, localClock } from './xlsx.ts';

export interface Dump { columns: ReportColumn[]; rows: () => Iterable<Cell[]>; count: number }

/**
 * Muhasebe dökümü: hesap veya satır başına bir kayıt. Kişisel veri yoktur. Vergi oranları ve ödeme türleri ayrı sütunlardır;
 * satır dökümünde vergi hesabın kendi vergisinden paylaştırılır, böylece iki dökümün toplamı birbirine ve vergi raporuna eşittir.
 */
export function salesDump(s: Source, kind: ReportExport['rows']): Dump {
  const b = s.bills();
  const rates = s.all<{ rate: number }>(`select distinct json_extract(j.value, '$.rateBp') rate ${b.sql.replace(/\n\s*where/, ', json_each(b.taxes) j where')} order by 1 desc`, b.params).map((x) => x.rate);
  const users = s.names('users');
  const { count } = s.one<{ count: number }>(`select count(*) count ${(kind === 'lines' ? s.bills({ lines: true }) : b).sql}`, b.params);
  type Bill = { id: string; d: string; at: number; number: number; kind: string; orderNo: number; type: string; place: string | null; waiter: string | null; subtotal: number; discount: number; comps: number; total: number; tips: number; guests: number; taxes: string };
  const billSql = `select b.id id, b.business_date d, b.closed_at at, b.number number, b.kind kind, o.number orderNo, o.type type, o.table_name place, b.waiter_id waiter, b.subtotal subtotal, b.discount discount, b.comps comps, b.total total, b.tips tips, b.guest_count guests, b.taxes taxes`;
  const from = s.bills({ orders: true }).sql;
  const head = [col('period', 'date'), col('closedAt', 'dateTime'), col('bill', 'text'), col('kind', 'label')];
  const taxCols = rates.flatMap((rate) => [col('base', 'money', { rate }), col('tax', 'money', { rate })]);
  const start = (x: Bill): Cell[] => [x.d, x.at, String(x.number), x.kind];
  if (kind === 'bills') {
    const methods = s.all<{ id: string; name: string }>('select id, name from payment_methods order by sort');
    const used = new Set(s.all<{ id: string }>(`select distinct p.method_id id ${b.sql.replace(/\n\s*where/, ' cross join payments p on p.bill_id = b.id where')}`, b.params).map((x) => x.id));
    const shown = methods.filter((m) => used.has(m.id));
    const paid = s.db.prepare('select method_id id, sum(amount) amount from payments where bill_id = ? group by 1');
    return {
      count,
      columns: [...head, col('order', 'text'), col('type', 'type'), col('table', 'text'), col('waiter', 'text'), col('guests', 'int'), col('gross', 'money'), col('discounts', 'money'), col('comps', 'money'), col('total', 'money'), ...taxCols, ...shown.map((m) => col(`m:${m.id}`, 'money', { name: m.name })), col('tips', 'money')],
      *rows() {
        for (const x of s.db.prepare(`${billSql} ${from} order by b.business_date, b.closed_at, b.number`).iterate({ ...s.r.range }) as Iterable<Bill>) {
          const taxes = JSON.parse(x.taxes) as TaxPart[];
          const pays = new Map((paid.all(x.id) as { id: string; amount: number }[]).map((p) => [p.id, p.amount]));
          yield [...start(x), String(x.orderNo), x.type, x.place, users.get(x.waiter) ?? null, x.guests, x.subtotal, x.discount, x.comps, x.total, ...rates.flatMap((r) => {
            const t = taxes.find((y) => y.rateBp === r);
            return [t?.net ?? 0, t?.tax ?? 0];
          }), ...shown.map((m) => pays.get(m.id) ?? 0), x.tips];
        }
      },
    };
  }
  const cats = s.names('categories');
  type Line = { name: string; portion: string | null; category: string | null; qty: number; unit: number; list: number; discount: number; comp: number; total: number; shares: string };
  const lines = s.db.prepare('select name, portion_name portion, category_id category, qty, unit_price unit, list, discount, comp, total, tax_shares shares from bill_lines where bill_id = ? order by rowid');
  return {
    count,
    columns: [...head, col('product', 'text'), col('portion', 'text'), col('category', 'text'), col('qty', 'qty'), col('unitPrice', 'money'), col('gross', 'money'), col('discounts', 'money'), col('comps', 'money'), col('total', 'money'), ...taxCols],
    *rows() {
      for (const x of s.db.prepare(`${billSql} ${from} order by b.business_date, b.closed_at, b.number`).iterate({ ...s.r.range }) as Iterable<Bill>) {
        const taxes = JSON.parse(x.taxes) as TaxPart[];
        const ls = lines.all(x.id) as Line[];
        const gross = ls.map((l) => {
          const shares = JSON.parse(l.shares) as TaxShare[];
          const parts = allocate(l.total, shares.map((t) => t.shareBp));
          return new Map(shares.map((t, i) => [t.rateBp, parts[i] as number]));
        });
        const split = new Map(taxes.map((t) => {
          const weights = gross.map((g) => Math.abs(g.get(t.rateBp) ?? 0));
          const net = allocate(t.net, weights);
          return [t.rateBp, net.map((n, i) => [n, (gross[i]?.get(t.rateBp) ?? 0) - n])];
        }));
        for (const [i, l] of ls.entries()) {
          yield [...start(x), l.name, l.portion, cats.get(l.category) ?? null, l.qty, l.unit, l.list, l.discount, l.comp, l.total, ...rates.flatMap((r) => split.get(r)?.[i] ?? [0, 0])];
        }
      }
    },
  };
}

/** Muhasebe programlarının okuduğu CSV: UTF-8 (BOM), sütun ayırıcısı ondalık ayırıcıyla çakışmaz, tutarlar simgesiz yazılır. */
export function csv(d: Dump, e: CellEnv, decimalSign: 'comma' | 'dot'): Buffer {
  const [sep, point] = decimalSign === 'comma' ? [';', ','] : [',', '.'];
  const digits = currencyDigits(e.currency);
  const local = localClock(e.timeZone);
  // =, +, -, @ ile başlayan metni Excel formül sanıp çalıştırır.
  const quote = (v: string) => {
    const x = /^[=+\-@\t\r]/.test(v) ? `'${v}` : v;
    return /["\n\r;,\t]/.test(x) ? `"${x.replaceAll('"', '""')}"` : x;
  };
  const money = ` (${currencySymbol(e.currency, e.locale)})`;
  const chunks: Buffer[] = [];
  let buf = `\uFEFF${d.columns.map((c) => quote(columnTitle(c, e) + (c.kind === 'money' ? money : ''))).join(sep)}\r\n`;
  for (const row of d.rows()) {
    buf += `${d.columns.map((c, i) => {
      const v = row[i] ?? null;
      if (v === null || v === '') return '';
      if (c.kind === 'money') return decimal(Number(v), digits, point);
      if (c.kind === 'qty') return decimal(Number(v), 3, point);
      if (c.kind === 'int' || c.kind === 'date') return String(v);
      if (c.kind === 'dateTime') return new Date(local(Number(v))).toISOString().slice(0, 16).replace('T', ' ');
      return quote(cellText(c.kind, v, e));
    }).join(sep)}\r\n`;
    if (buf.length > 1_000_000) {
      chunks.push(Buffer.from(buf));
      buf = '';
    }
  }
  chunks.push(Buffer.from(buf));
  return Buffer.concat(chunks);
}
