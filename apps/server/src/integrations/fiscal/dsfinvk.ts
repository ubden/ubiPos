import { allocate, mulDiv, sum, taxBreakdown, taxFromGross, type TaxPart, taxRateBp } from '@qr/core';
import { and, asc, desc, eq, gt, gte, isNotNull, lt, lte, ne } from 'drizzle-orm';
import { countryOf, type Ctx } from '../../kernel/app.ts';
import { conflict } from '../../kernel/errors.ts';
import { zip } from '../../kernel/zip.ts';
import { users } from '../../modules/auth/schema.ts';
import { billLines, bills, paymentMethods, payments } from '../../modules/billing/schema.ts';
import { cashMovements, cashSessions, dayClosures } from '../../modules/cash/schema.ts';
import { categories } from '../../modules/catalog/schema.ts';
import { customerLedger, customers } from '../../modules/customers/schema.ts';
import { courierSettlements } from '../../modules/delivery/schema.ts';
import { orders } from '../../modules/orders/schema.ts';
import type { TseSignature } from './adapter.ts';
import { fiscalConfig, posSerial, type TseModule } from './config.ts';
import { type AuditFormat, type AuditTable, DSFINVK_24 } from './dsfinvk-tables.ts';
import { type FiscalRecord, lineName, type OrderedLine } from './payload.ts';
import { fiscalRecords } from './schema.ts';
import type { TseRequest } from './tse-flow.ts';

type Closure = typeof dayClosures.$inferSelect;
type Value = string | number | null | undefined;
type Row = Record<string, Value>;

/** Vergi anahtarları (DSFinV-K 2.4, Ek I ve UStSchluessel listesi). */
const VAT_KEYS: readonly { key: number; rateBp: number; text: string }[] = [
  { key: 1, rateBp: 1900, text: 'Allgemeiner Steuersatz' }, { key: 2, rateBp: 700, text: 'Ermäßigter Steuersatz' },
  { key: 3, rateBp: 1070, text: 'Durchschnittsatz (§ 24 Abs. 1 Nr. 3 UStG)' }, { key: 4, rateBp: 550, text: 'Durchschnittsatz (§ 24 Abs. 1 Nr. 1 UStG)' },
  { key: 5, rateBp: 0, text: 'Nicht steuerbar' }, { key: 6, rateBp: 0, text: 'Umsatzsteuerfrei' }, { key: 7, rateBp: 0, text: 'Umsatzsteuer nicht ermittelbar' },
];
const NOT_TAXABLE = 5;
const EXEMPT = 6;
function vatKey(rateBp: number): number {
  if (rateBp === 0) return EXEMPT;
  const k = VAT_KEYS.find((x) => x.rateBp === rateBp);
  if (!k) throw new RangeError(`no DSFinV-K key for ${rateBp}`);
  return k.key;
}

/** Tam sayıyı ondalık virgüllü yazar: scaled(1999, 2) → "19,99" */
function scaled(v: number, digits: number, keep = digits): string {
  const s = String(Math.abs(v)).padStart(digits + 1, '0');
  let rest = s.slice(-digits);
  while (rest.length > keep && rest.endsWith('0')) rest = rest.slice(0, -1);
  return `${v < 0 ? '-' : ''}${s.slice(0, -digits)},${rest}`;
}
const eur = (cents: number) => scaled(cents, 2);
const milli = (v: number) => scaled(v, 3);
const iso = (ms: number) => new Date(ms).toISOString();

/** Başlık ve satırlarıyla bir CSV dosyası; sütunlar yalnız tanımdan gelir, yanlış ad hata verir. */
class Sheet {
  readonly table: AuditTable;
  readonly #rows: string[];
  constructor(table: AuditTable) {
    this.table = table;
    this.#rows = [table.columns.map(([name]) => name).join(';')];
  }
  add(row: Row): void {
    for (const key of Object.keys(row)) if (!this.table.columns.some(([name]) => name === key)) throw new Error(`${this.table.url}: ${key}`);
    this.#rows.push(this.table.columns.map(([name, type]) => {
      const v = row[name];
      if (v === null || v === undefined) return '';
      if (type.startsWith('n')) return String(v);
      const s = String(v).replace(/[\r\n]+/g, ' ').slice(0, Number(type));
      return /[;"]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
    }).join(';'));
  }
  toString(): string {
    return `${this.#rows.join('\r\n')}\r\n`;
  }
}

const xml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
export function indexXml(format: AuditFormat, supplier: { name: string; location: string }): string {
  const column = ([name, type, text]: AuditTable['columns'][number]) => {
    const digits = type.slice(1);
    const kind = !type.startsWith('n') ? `<AlphaNumeric />\n          <MaxLength>${type}</MaxLength>` : digits ? `<Numeric>\n            <Accuracy>${digits}</Accuracy>\n          </Numeric>` : '<Numeric />';
    return `        <VariableColumn>\n          <Name>${name}</Name>\n          <Description>${xml(text)}</Description>\n          ${kind}\n        </VariableColumn>`;
  };
  const table = (t: AuditTable) => `    <Table>
      <URL>${t.url}</URL>
      <Name>${t.name}</Name>
      <Description>${xml(t.description)}</Description>
      <UTF8 />
      <DecimalSymbol>,</DecimalSymbol>
      <DigitGroupingSymbol>.</DigitGroupingSymbol>
      <Range>
        <From>2</From>
      </Range>
      <VariableLength>
        <ColumnDelimiter>;</ColumnDelimiter>
        <RecordDelimiter>&#xD;&#xA;</RecordDelimiter>
        <TextEncapsulator>"</TextEncapsulator>
${t.columns.map(column).join('\n')}
      </VariableLength>
    </Table>`;
  return `<?xml version="1.0" encoding="utf-8"?>
<!DOCTYPE DataSet SYSTEM "${format.dtd.name}">
<DataSet>
  <Version>1.0</Version>
  <DataSupplier>
    <Name>${xml(supplier.name)}</Name>
    <Location>${xml(supplier.location)}</Location>
    <Comment>Datentraegerueberlassung nach GDPdU vom 12.11.2010</Comment>
  </DataSupplier>
  <Media>
    <Name>CD Nummer 1</Name>
${format.tables.map(table).join('\n')}
  </Media>
</DataSet>
`.replaceAll('\n', '\r\n');
}

/** Bir belgenin satırı: ciro, bahşiş, alacak veya para hareketi. */
interface Item {
  type: string;
  text: string;
  qty: number;
  total: number;
  vat: { key: number; gross: number }[];
  /** İndirim veya ikram varsa liste tutarı, vergi paylarına bölünmüş. */
  list?: { key: number; gross: number }[];
  product?: { id: string | null; group: string | null } | undefined;
  void?: boolean;
}
interface Bon {
  id: string;
  no: number;
  type: 'Beleg' | 'AVBestellung';
  at: number;
  start: number;
  userId: string | null;
  storno: boolean;
  items: Item[];
  /** Fişte basılan vergi dökümü. */
  vat: { key: number; gross: number; net: number; tax: number; gv: string }[];
  pays: { type: 'Bar' | 'Unbar' | 'Keine'; name: string; amount: number }[];
  order: typeof orders.$inferSelect | null;
  customer?: typeof customers.$inferSelect | undefined;
  note?: string;
  record: FiscalRecord | null;
  refs: string[];
}
const flat = (key: number, amount: number, gv: string) => ({ key, gross: amount, net: amount, tax: 0, gv });
const share = (total: number, taxes: readonly { rateBp: number; shareBp: number }[]) => {
  const parts = allocate(total, taxes.map((t) => t.shareBp));
  return taxes.map((t, i) => ({ key: vatKey(t.rateBp), gross: parts[i] ?? 0 }));
};
const vatOf = (parts: readonly TaxPart[], gv: string) => parts.map((t) => ({ key: vatKey(t.rateBp), gross: t.gross, net: t.net, tax: t.tax, gv }));
/** Hesap numarası fişte basılır; fişi olmayan kayıtların numarası onunla karışmasın diye bu sayıdan sonra başlar. */
const OTHER_NUMBERS = 900_000_000;

function bonsOf(ctx: Ctx, from: number, z: Closure): Bon[] {
  const { db } = ctx;
  const records = db.select().from(fiscalRecords).where(and(gt(fiscalRecords.startedAt, from), lte(fiscalRecords.startedAt, z.toAt), isNotNull(fiscalRecords.processType))).orderBy(asc(fiscalRecords.startedAt)).all();
  const byBill = new Map(records.filter((r) => r.billId).map((r) => [r.billId, r]));
  const byRef = new Map(records.filter((r) => r.kind === 'cash').map((r) => [(r.request as TseRequest).ref, r]));
  const seen = new Map<string, typeof orders.$inferSelect | null>();
  /** Birleştirilen masanın siparişi, hesabın kesildiği siparişe bağlanır. */
  const orderOf = (id: string | null): typeof orders.$inferSelect | null => {
    if (!id) return null;
    if (!seen.has(id)) {
      const o = db.select().from(orders).where(eq(orders.id, id)).get() ?? null;
      seen.set(id, o?.mergedIntoId ? orderOf(o.mergedIntoId) : o);
    }
    return seen.get(id) ?? null;
  };
  const standard = taxRateBp(countryOf(ctx.app), 'standard', z.businessDate);
  const out: Omit<Bon, 'no'>[] = [];

  const list = db.select().from(bills).where(and(isNotNull(bills.closedAt), gt(bills.closedAt, from), lte(bills.closedAt, z.toAt), eq(bills.training, z.training))).all();
  for (const b of list) {
    const rows = db.select().from(billLines).where(eq(billLines.billId, b.id)).all();
    const ps = db.select().from(payments).where(eq(payments.billId, b.id)).all();
    const items: Item[] = rows.map((l) => ({ type: 'Umsatz', text: lineName(l), qty: l.qty, total: l.total, vat: share(l.total, l.taxShares), product: { id: l.productId, group: l.categoryId }, ...(l.list === l.total ? {} : { list: share(l.list, l.taxShares) }) }));
    const vat = vatOf(b.taxes, 'Umsatz');
    const extra = (type: string, amount: number, part: Bon['vat'][number]) => {
      if (!amount) return;
      items.push({ type, text: type, qty: 1000, total: amount, vat: [{ key: part.key, gross: amount }] });
      vat.push(part);
    };
    const staff = sum(ps.filter((p) => p.tipFor === 'staff').map((p) => p.tip));
    const owner = sum(ps.filter((p) => p.tipFor !== 'staff').map((p) => p.tip));
    const credit = -sum(ps.filter((p) => p.kind === 'account').map((p) => p.amount + p.tip)) || 0;
    extra('TrinkgeldAN', staff, flat(NOT_TAXABLE, staff, 'TrinkgeldAN'));
    extra('TrinkgeldAG', owner, vatOf([taxFromGross(owner, standard)], 'TrinkgeldAG')[0] as Bon['vat'][number]);
    extra('Forderungsentstehung', credit, flat(NOT_TAXABLE, credit, 'Forderungsentstehung'));
    out.push({
      id: b.id, type: 'Beleg', at: b.closedAt as number, start: b.createdAt, userId: b.userId, storno: b.kind === 'refund', items, vat, order: orderOf(b.orderId), note: b.reason, record: byBill.get(b.id) ?? null, refs: b.refundOfId ? [b.refundOfId] : [],
      customer: b.customerId ? db.select().from(customers).where(eq(customers.id, b.customerId)).get() : undefined,
      pays: [...Map.groupBy(ps.filter((p) => p.kind !== 'account'), (p) => p.methodId).values()].map((g) => ({ type: g[0]?.kind === 'cash' ? 'Bar' as const : 'Unbar' as const, name: g[0]?.methodName ?? '', amount: sum(g.map((p) => p.amount + p.tip)) })).filter((p) => p.amount),
    });
  }

  for (const r of records) {
    const req = r.request as TseRequest;
    if (r.kind !== 'order_lines' || req.training !== z.training) continue;
    const lines = (req.order ?? []) as OrderedLine[];
    const items: Item[] = lines.map((l) => {
      const total = mulDiv(l.price, l.qty, 1000);
      return { type: 'Umsatz', text: l.name, qty: l.qty, total, vat: share(total, l.taxShares), product: { id: l.productId, group: l.categoryId }, void: l.qty < 0 };
    });
    out.push({ id: r.id, type: 'AVBestellung', at: r.startedAt, start: r.startedAt, userId: orderOf(r.orderId)?.waiterId ?? null, storno: false, items, vat: vatOf(taxBreakdown(items.map((i, n) => ({ gross: i.total, shares: (lines[n] as OrderedLine).taxShares }))), 'Umsatz'), pays: [], order: orderOf(r.orderId), record: r, refs: [] });
  }

  const money = (ref: string, id: string, gv: string, amount: number, at: number, userId: string | null, o: { cash?: boolean; method?: string; note?: string; refs?: string[] } = {}) => {
    if (!amount) return;
    out.push({
      id, type: 'Beleg', at, start: at, userId, storno: false, items: [{ type: gv, text: gv, qty: 1000, total: amount, vat: [{ key: NOT_TAXABLE, gross: amount }] }], vat: [flat(NOT_TAXABLE, amount, gv)],
      pays: [{ type: (o.cash ?? true) ? 'Bar' : 'Unbar', name: o.method ?? 'Bar', amount }], order: null, note: o.note ?? '', record: byRef.get(ref) ?? null, refs: o.refs ?? [],
    });
  };
  for (const s of db.select().from(cashSessions).where(and(gt(cashSessions.openedAt, from), lte(cashSessions.openedAt, z.toAt))).all()) {
    money(`opening:${s.id}`, `a-${s.id}`, 'Anfangsbestand', s.openingFloat, s.openedAt, s.openedBy);
    if (s.closedAt) money(`difference:${s.id}`, `d-${s.id}`, 'DifferenzSollIst', (s.counted ?? 0) - (s.expected ?? 0), s.closedAt, s.closedBy, { note: s.note });
  }
  // Kapıda alınan nakit satışta zaten "Bar" yazılıdır; kurye hesabında yalnız fark ayrı kayıttır.
  for (const s of db.select().from(courierSettlements).where(and(gt(courierSettlements.at, from), lte(courierSettlements.at, z.toAt))).all()) {
    money(`difference:${s.id}`, `d-${s.id}`, 'DifferenzSollIst', s.received - s.expected, s.at, s.userId, { note: s.note });
  }
  for (const m of db.select().from(cashMovements).where(and(gt(cashMovements.at, from), lte(cashMovements.at, z.toAt), ne(cashMovements.kind, 'courier'))).all()) {
    money(`movement:${m.id}`, m.id, m.kind === 'bank' ? 'Geldtransit' : m.kind === 'in' ? 'Einzahlung' : 'Auszahlung', m.amount, m.at, m.userId, { note: [m.category, m.note].filter(Boolean).join(', ') });
  }
  const collected = db.select({ l: customerLedger, method: paymentMethods }).from(customerLedger).leftJoin(paymentMethods, eq(paymentMethods.id, customerLedger.methodId)).where(and(eq(customerLedger.kind, 'payment'), gt(customerLedger.at, from), lte(customerLedger.at, z.toAt))).all();
  for (const { l, method } of collected) {
    money(`collection:${l.id}`, l.id, 'Forderungsaufloesung', -l.amount, l.at, l.userId, { cash: method?.kind === 'cash', method: method?.name ?? '', refs: settledBy(ctx, l.customerId, l.id) });
  }

  let other = OTHER_NUMBERS;
  const numbers = new Map(list.map((b) => [b.id, b.number]));
  return out.sort((a, b) => a.at - b.at || (a.type === b.type ? 0 : a.type === 'AVBestellung' ? -1 : 1) || (a.id < b.id ? -1 : 1)).map((b) => ({ ...b, no: numbers.get(b.id) ?? ++other }));
}

/** Cari tahsilatın kapattığı hesaplar: ödeme her zaman en eski borçtan düşer. */
function settledBy(ctx: Ctx, customerId: string, paymentId: string): string[] {
  const open: { billId: string | null; left: number }[] = [];
  for (const l of ctx.db.select().from(customerLedger).where(eq(customerLedger.customerId, customerId)).orderBy(asc(customerLedger.at), asc(customerLedger.id)).all()) {
    if (l.amount > 0) {
      open.push({ billId: l.billId, left: l.amount });
      continue;
    }
    let rest = -l.amount;
    const hit: (string | null)[] = [];
    while (rest > 0 && open[0]) {
      const part = Math.min(rest, open[0].left);
      hit.push(open[0].billId);
      open[0].left -= part;
      rest -= part;
      if (!open[0].left) open.shift();
    }
    if (l.id === paymentId) return [...new Set(hit.filter((x): x is string => !!x))];
  }
  return [];
}

export interface AuditInput { from: string; to: string; training: boolean }
/** Kapanmış günlerin DSFinV-K paketi. Açık gün pakete girmez. */
export function auditArchive(ctx: Ctx, input: AuditInput, format: AuditFormat = DSFINVK_24): { name: string; data: Buffer } {
  const { app, db } = ctx;
  const closures = db.select().from(dayClosures).where(and(gte(dayClosures.businessDate, input.from), lte(dayClosures.businessDate, input.to), eq(dayClosures.training, input.training))).orderBy(asc(dayClosures.zNumber)).all();
  if (!closures.length) throw conflict('FISCAL_NO_CLOSURE');
  const serial = posSerial(app);
  const venue = app.settings.get('venue');
  const { business, modules } = fiscalConfig(app);
  const country = 'DEU';
  const { currency, timeZone } = countryOf(app);
  const sheets = new Map(format.tables.map((t) => [t.url.replace('.csv', ''), new Sheet(t)]));
  const people = new Map(db.select().from(users).all().map((u) => [u.id, u.name]));
  const groups = new Map(db.select().from(categories).all().map((c) => [c.id, c.name]));

  for (const z of closures) {
    const base = { Z_KASSE_ID: serial, Z_ERSTELLUNG: iso(z.toAt), Z_NR: z.zNumber };
    const add = (sheet: string, row: Row) => (sheets.get(sheet) as Sheet).add({ ...base, ...row });
    const before = db.select().from(dayClosures).where(lt(dayClosures.zNumber, z.zNumber)).orderBy(desc(dayClosures.zNumber)).get();
    const bons = bonsOf(ctx, before?.toAt ?? 0, z);

    const used: TseModule[] = [];
    const moduleId = (s: TseSignature, adapter: string): number => {
      let i = used.findIndex((m) => m.serial === s.serial);
      if (i < 0) i = used.push(modules.find((m) => m.serial === s.serial) ?? { serial: s.serial, adapter, algorithm: s.algorithm, timeFormat: s.timeFormat, publicKey: s.publicKey, certificate: '' }) - 1;
      return i + 1;
    };
    const cases = new Map<string, { gv: string; key: number; gross: number; net: number; tax: number }>();
    const paid = new Map<string, { type: string; name: string; amount: number }>();

    for (const b of bons) {
      const bon = { BON_ID: b.id };
      const c = b.customer?.erasedAt ? undefined : b.customer;
      add('transactions', {
        ...bon, BON_NR: b.no, BON_TYP: b.type, BON_STORNO: b.storno ? '1' : '0', BON_START: iso(b.start), BON_ENDE: iso(b.at), BEDIENER_ID: b.userId, BEDIENER_NAME: people.get(b.userId ?? ''),
        UMS_BRUTTO: eur(sum(b.items.map((i) => i.total))), KUNDE_NAME: c ? c.company || c.name : '', KUNDE_ID: c?.id, BON_NOTIZ: b.note,
      });
      if (b.order) add('allocation_groups', { ...bon, ABRECHNUNGSKREIS: `${b.order.tableName ?? b.order.type} #${b.order.number} ${b.order.businessDate}` });
      for (const [i, item] of b.items.entries()) {
        const line = { ...bon, POS_ZEILE: String(i + 1) };
        const sold = item.type === 'Umsatz';
        add('lines', {
          ...line, ARTIKELTEXT: item.text, GV_TYP: item.type, INHAUS: !b.order || b.order.type === 'dine_in' ? '1' : '0', P_STORNO: item.void ? '1' : '0', AGENTUR_ID: 0, ART_NR: item.product?.id, WARENGR_ID: item.product?.group, WARENGR: groups.get(item.product?.group ?? ''),
          MENGE: milli(item.qty), FAKTOR: milli(1000), EINHEIT: sold ? 'Stück' : '', STK_BR: scaled(mulDiv(item.total, 1_000_000, item.qty), 5, 2),
        });
        for (const v of item.vat) add('lines_vat', { ...line, UST_SCHLUESSEL: v.key, POS_BRUTTO: eur(v.gross) });
        if (item.list === undefined) continue;
        // İndirimli fiyatın nasıl oluştuğu: önce liste tutarı, sonra indirim.
        for (const [n, full] of item.list.entries()) {
          add('itemamounts', { ...line, TYP: 'base_amount', UST_SCHLUESSEL: full.key, PF_BRUTTO: eur(full.gross) });
          add('itemamounts', { ...line, TYP: 'discount', UST_SCHLUESSEL: full.key, PF_BRUTTO: eur((item.vat[n]?.gross ?? 0) - full.gross) });
        }
      }
      // Belgede aynı anahtar bir kez yer alır (ör. ciro ve işletme bahşişi birlikte %19).
      for (const [key, g] of Map.groupBy(b.vat, (v) => v.key)) add('transactions_vat', { ...bon, UST_SCHLUESSEL: key, BON_BRUTTO: eur(sum(g.map((v) => v.gross))), BON_NETTO: eur(sum(g.map((v) => v.net))), BON_UST: eur(sum(g.map((v) => v.tax))) });
      for (const p of b.pays.length ? b.pays : [{ type: 'Keine', name: 'Keine', amount: 0 }]) add('datapayment', { ...bon, ZAHLART_TYP: p.type, ZAHLART_NAME: p.name, BASISWAEH_BETRAG: eur(p.amount) });
      const r = b.record;
      const s = r?.status === 'ok' ? (r.signature as TseSignature) : null;
      add('transactions_tse', {
        ...bon, TSE_TA_VORGANGSART: r?.processType,
        ...(s && r ? { TSE_ID: moduleId(s, r.adapter), TSE_TANR: s.number, TSE_TA_START: iso(s.start), TSE_TA_ENDE: iso(s.end), TSE_TA_SIGZ: s.counter, TSE_TA_SIG: s.value } : { TSE_TA_FEHLER: r ? `TSE ausgefallen: ${r.error ?? ''}` : 'Keine TSE verbunden' }),
        ...(r?.processData && r.processData.length <= 1000 ? { TSE_VORGANGSDATEN: r.processData } : {}),
      });
      for (const id of b.refs) {
        const at = db.select({ at: bills.closedAt }).from(bills).where(eq(bills.id, id)).get()?.at;
        const home = at ? db.select().from(dayClosures).where(gte(dayClosures.toAt, at)).orderBy(asc(dayClosures.zNumber)).get() : undefined;
        if (home) add('references', { ...bon, REF_TYP: 'Transaktion', REF_DATUM: iso(home.toAt), REF_Z_KASSE_ID: serial, REF_Z_NR: home.zNumber, REF_BON_ID: id });
      }
      // Siparişler ödeme değildir; gün toplamına yalnız belgeler girer.
      if (b.type !== 'Beleg') continue;
      for (const v of b.vat) {
        const k = `${v.gv}|${v.key}`;
        const x = cases.get(k) ?? { gv: v.gv, key: v.key, gross: 0, net: 0, tax: 0 };
        cases.set(k, { ...x, gross: x.gross + v.gross, net: x.net + v.net, tax: x.tax + v.tax });
      }
      for (const p of b.pays) paid.set(`${p.type}|${p.name}`, { ...p, amount: (paid.get(`${p.type}|${p.name}`)?.amount ?? 0) + p.amount });
    }

    const total = [...paid.values()];
    const cash = sum(total.filter((p) => p.type === 'Bar').map((p) => p.amount));
    const local = new Intl.DateTimeFormat('sv-SE', { timeZone }).format(z.toAt);
    add('cashpointclosing', {
      Z_BUCHUNGSTAG: local === z.businessDate ? '' : z.businessDate, TAXONOMIE_VERSION: format.version, Z_START_ID: bons[0]?.id, Z_ENDE_ID: bons.at(-1)?.id, NAME: venue.legalName || venue.name, STRASSE: business.street, PLZ: business.zip, ORT: business.city, LAND: country,
      STNR: business.taxNumber || venue.taxNumber, USTID: business.vatId, Z_SE_ZAHLUNGEN: eur(sum(total.map((p) => p.amount))), Z_SE_BARZAHLUNGEN: eur(cash),
    });
    add('location', { LOC_NAME: venue.name, LOC_STRASSE: business.street, LOC_PLZ: business.zip, LOC_ORT: business.city, LOC_LAND: country, LOC_USTID: business.vatId });
    add('cashregister', { KASSE_BRAND: 'QrAdisyon', KASSE_MODELL: 'QrAdisyon Server', KASSE_SERIENNR: serial, KASSE_SW_BRAND: 'QrAdisyon', KASSE_SW_VERSION: app.config.version, KASSE_BASISWAEH_CODE: currency, KEINE_UST_ZUORDNUNG: '0' });
    for (const v of VAT_KEYS) add('vat', { UST_SCHLUESSEL: v.key, UST_SATZ: eur(v.rateBp), UST_BESCHR: v.text });
    for (const [i, m] of used.entries()) {
      add('tse', { TSE_ID: i + 1, TSE_SERIAL: m.serial, TSE_SIG_ALGO: m.algorithm, TSE_ZEITFORMAT: m.timeFormat, TSE_PD_ENCODING: 'UTF-8', TSE_PUBLIC_KEY: m.publicKey, TSE_ZERTIFIKAT_I: m.certificate.slice(0, 1000), TSE_ZERTIFIKAT_II: m.certificate.slice(1000, 2000) });
    }
    for (const x of cases.values()) add('businesscases', { GV_TYP: x.gv, AGENTUR_ID: 0, UST_SCHLUESSEL: x.key, Z_UMS_BRUTTO: eur(x.gross), Z_UMS_NETTO: eur(x.net), Z_UST: eur(x.tax) });
    for (const p of total) add('payment', { ZAHLART_TYP: p.type, ZAHLART_NAME: p.name, Z_ZAHLART_BETRAG: eur(p.amount) });
    add('cash_per_currency', { ZAHLART_WAEH: currency, ZAHLART_BETRAG_WAEH: eur(cash) });
  }

  const supplier = { name: venue.legalName || venue.name, location: [business.street, `${business.zip} ${business.city}`.trim()].filter(Boolean).join(', ') || venue.address };
  return {
    name: `${input.training ? 'TEST-' : ''}DSFinV-K_${serial}_${input.from}_${input.to}.zip`,
    data: zip([...[...sheets.values()].map((s) => ({ name: s.table.url, data: s.toString() })), { name: 'index.xml', data: `\uFEFF${indexXml(format, supplier)}` }, { name: format.dtd.name, data: format.dtd.text.replaceAll('\n', '\r\n') }], new Date(ctx.now)),
  };
}
