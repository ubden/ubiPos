import type { DaySummary, PrintBlock, PrintDocument, ReceiptSettings, TicketItem, VenueSettings } from '@qr/contracts';
import { type BillTotals, formatMoney, formatQty, type OrderType, splitEven } from '@qr/core';
import { languageOf } from '@qr/i18n';
import type { App } from '../../kernel/app.ts';
import { countryOf } from '../../kernel/app.ts';
import { type T, translator } from '../../kernel/i18n.ts';

export function testDocument(t: T, lang: string, name: string, widthDots: number): PrintDocument {
  return {
    title: t('test.title'), lang, buzz: true,
    blocks: [
      { t: 'banner', v: t('test.title') }, { t: 'text', v: name, size: 'lg', bold: true, align: 'center' }, { t: 'rule' }, { t: 'text', v: t('test.body') },
      { t: 'gap' }, { t: 'text', v: t('test.chars'), bold: true }, { t: 'row', l: t('test.width'), r: `${widthDots === 576 ? 80 : 58} mm` }, { t: 'rule', style: 'double' },
    ],
  };
}

export interface Formatter {
  lang: string;
  t: T;
  money: (v: number) => string;
  qty: (v: number) => string;
  time: (at: number) => string;
  dateTime: (at: number) => string;
  rate: (bp: number) => string;
}
export function formatter(app: App, lang = app.settings.get('venue').language): Formatter {
  const c = countryOf(app);
  const { locale } = languageOf(lang);
  const time = new Intl.DateTimeFormat(locale, { timeZone: c.timeZone, hour: '2-digit', minute: '2-digit' });
  const full = new Intl.DateTimeFormat(locale, { timeZone: c.timeZone, day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  return {
    lang, t: translator(lang, 'print'), money: (v) => formatMoney(v, c.currency, locale, { plain: true }), qty: (v) => formatQty(v, locale), time: (at) => time.format(at), dateTime: (at) => full.format(at),
    rate: (bp) => new Intl.NumberFormat(locale, { maximumFractionDigits: 2 }).format(bp / 100),
  };
}

export interface KitchenDoc {
  kind: 'order' | 'void' | 'move';
  title: string;
  subtitle: string;
  station: string;
  number: number;
  ticket: number;
  type: OrderType;
  course: number | null;
  held: boolean;
  guests: number;
  waiter: string | null;
  note: string;
  at: number;
  items: TicketItem[];
}
/** Mutfak fişi: fiyat yazmaz ve mali değeri olmadığını belirtir (GMP-3 kılavuzunun şartı). */
export function kitchenDocument(f: Formatter, d: KitchenDoc): PrintDocument {
  const { t } = f;
  const blocks: PrintBlock[] = [];
  if (d.kind !== 'order') blocks.push({ t: 'banner', v: t(`kitchen.${d.kind}`) });
  if (d.held) blocks.push({ t: 'banner', v: t('kitchen.held') });
  blocks.push({ t: 'text', v: d.title, size: 'xl', align: 'center' });
  if (d.subtitle) blocks.push({ t: 'text', v: d.subtitle, align: 'center', bold: true });
  blocks.push({ t: 'row', l: `#${d.number}  ${d.station}`, r: f.time(d.at), bold: true });
  if (d.waiter || d.guests) blocks.push({ t: 'row', l: d.waiter ? t('kitchen.waiter', { name: d.waiter }) : '', r: d.guests ? t('kitchen.guests', { count: d.guests }) : '' });
  if (d.course) blocks.push({ t: 'text', v: t('kitchen.course', { n: d.course }), bold: true, size: 'lg' });
  blocks.push({ t: 'rule', style: 'double' });
  for (const i of d.items) {
    blocks.push({ t: 'item', qty: f.qty(i.qty), name: i.portion ? `${i.name} (${i.portion})` : i.name, size: 'lg', strike: d.kind === 'void' });
    for (const m of i.modifiers) blocks.push({ t: 'sub', v: `+ ${m}`, size: 'md', bold: true });
    if (i.note) blocks.push({ t: 'sub', v: `» ${i.note}`, size: 'md', bold: true });
  }
  if (d.note) blocks.push({ t: 'rule' }, { t: 'text', v: t('kitchen.note', { note: d.note }), bold: true });
  blocks.push({ t: 'rule' }, { t: 'text', v: t('notFiscal'), size: 'sm', align: 'center' });
  return { title: `${t(`kitchen.${d.kind}`)} ${d.title}`, lang: f.lang, blocks, buzz: true };
}

/** Ayar ekranında henüz kaydedilmemiş değerlerle önizleme için. */
export interface ReceiptLook { venue: VenueSettings; receipt: ReceiptSettings }
const lookOf = (app: App): ReceiptLook => ({ venue: app.settings.get('venue'), receipt: app.settings.get('receipt') });

function venueHeader(f: Formatter, { venue: v, receipt: r }: ReceiptLook): PrintBlock[] {
  const out: PrintBlock[] = [];
  if (r.showLogo && v.logoId) out.push({ t: 'image', fileId: v.logoId });
  out.push({ t: 'text', v: v.name, size: 'lg', bold: true, align: 'center' });
  if (v.legalName) out.push({ t: 'text', v: v.legalName, size: 'sm', align: 'center' });
  if (v.address) out.push({ t: 'text', v: v.address, size: 'sm', align: 'center' });
  const ids = [v.phone && f.t('receipt.phone', { phone: v.phone }), v.taxOffice && f.t('receipt.taxOffice', { name: v.taxOffice }), v.taxNumber && f.t('receipt.taxNumber', { number: v.taxNumber })].filter(Boolean).join('  ');
  if (ids) out.push({ t: 'text', v: ids, size: 'sm', align: 'center' });
  if (r.header) out.push({ t: 'text', v: r.header, align: 'center' });
  return out;
}

export interface BillDoc {
  kind: 'pre_bill' | 'receipt' | 'refund';
  billNo: number | null;
  orderNo: number;
  table: string | null;
  type: OrderType;
  waiter: string | null;
  cashier: string | null;
  guests: number;
  at: number;
  lines: { name: string; portion: string | null; qty: number; list: number; total: number; comped: boolean; modifiers: string[] }[];
  totals: Pick<BillTotals, 'subtotal' | 'lineDiscounts' | 'billDiscount' | 'comps' | 'total' | 'taxes'>;
  payments: { name: string; amount: number; tendered: number | null; change: number; tip: number }[];
  paidBefore: number;
  account: string | null;
  training: boolean;
  /** Mali cihazın istediği ek satırlar (yazarkasa no, TSE imzası, QR). */
  fiscal?: PrintBlock[];
  isFiscal?: boolean;
  openDrawer?: boolean;
}
export function billDocument(app: App, f: Formatter, d: BillDoc, look = lookOf(app)): PrintDocument {
  const { t, money } = f;
  const set = look.receipt;
  const title = d.kind === 'pre_bill' ? t('preBill.title') : d.kind === 'refund' ? t('receipt.refund') : t('receipt.title');
  const b: PrintBlock[] = [];
  if (d.training) b.push({ t: 'banner', v: t('receipt.training') });
  b.push(...venueHeader(f, look), { t: 'gap' }, { t: 'text', v: title, bold: true, align: 'center' }, { t: 'rule' });
  b.push({ t: 'row', l: d.table ? `${t('receipt.table')}: ${d.table}` : t(`type.${d.type}`), r: f.dateTime(d.at), bold: true });
  b.push({ t: 'row', l: `${t('receipt.order')}: ${d.orderNo}`, r: d.billNo ? `${t('receipt.bill')}: ${d.billNo}` : '' });
  if (set.showWaiter && (d.waiter ?? d.cashier)) b.push({ t: 'text', v: d.waiter ? `${t('receipt.waiter')}: ${d.waiter}` : `${t('receipt.cashier')}: ${d.cashier}` });
  b.push({ t: 'rule' });
  for (const l of d.lines) {
    b.push({ t: 'item', qty: f.qty(l.qty), name: l.portion ? `${l.name} (${l.portion})` : l.name, price: l.comped ? t('receipt.comp') : money(l.list) });
    if (l.modifiers.length) b.push({ t: 'sub', v: l.modifiers.join(', ') });
  }
  b.push({ t: 'rule' });
  const { totals } = d;
  const discount = totals.lineDiscounts + totals.billDiscount;
  if (discount || totals.comps) b.push({ t: 'row', l: t('receipt.subtotal'), r: money(totals.subtotal) });
  if (totals.comps) b.push({ t: 'row', l: t('receipt.comp'), r: money(-totals.comps) });
  if (discount) b.push({ t: 'row', l: t('receipt.discount'), r: money(-discount) });
  b.push({ t: 'row', l: t('receipt.total'), r: formatMoney(totals.total, countryOf(app).currency, languageOf(f.lang).locale), size: 'lg', bold: true });
  if (d.kind === 'pre_bill' && d.guests > 1 && totals.total > 0) b.push({ t: 'row', l: t('receipt.perGuest', { count: d.guests }), r: money(splitEven(totals.total, d.guests)[0] ?? 0) });
  if (d.paidBefore) b.push({ t: 'row', l: t('receipt.paid'), r: money(d.paidBefore) }, { t: 'row', l: t('receipt.remaining'), r: money(totals.total - d.paidBefore), bold: true });
  if (d.payments.length) b.push({ t: 'rule' });
  for (const p of d.payments) {
    b.push({ t: 'row', l: p.name, r: money(p.amount) });
    if (p.tip) b.push({ t: 'row', l: t('receipt.tip'), r: money(p.tip) });
    if (p.change) b.push({ t: 'row', l: t('receipt.change'), r: money(p.change) });
  }
  if (d.account) b.push({ t: 'text', v: t('receipt.account', { name: d.account }) });
  if (d.kind !== 'pre_bill' || d.isFiscal) {
    b.push({ t: 'rule' });
    for (const x of totals.taxes) b.push({ t: 'row', l: `${t('receipt.tax', { rate: f.rate(x.rateBp) })}  (${money(x.net)})`, r: money(x.tax), size: 'sm' });
  }
  if (d.fiscal?.length) b.push({ t: 'rule' }, ...d.fiscal);
  b.push({ t: 'gap' });
  if (set.footer) b.push({ t: 'text', v: set.footer, align: 'center' });
  if (d.kind === 'pre_bill' && set.wifiName) b.push({ t: 'text', v: t('receipt.wifi', { name: set.wifiName, password: set.wifiPassword }), size: 'sm', align: 'center' });
  if (!d.isFiscal) b.push({ t: 'text', v: t('notFiscal'), size: 'sm', align: 'center' });
  return { title: `${title} ${d.table ?? d.orderNo}`, lang: f.lang, blocks: b, openDrawer: d.openDrawer ?? false };
}

export interface SummaryDoc {
  title: 'z' | 'interim';
  zNumber: number | null;
  from: number;
  to: number;
  summary: DaySummary;
  training: boolean;
  by: string | null;
}
/** Gün sonu ve ara rapor fişi. */
export function summaryDocument(app: App, f: Formatter, d: SummaryDoc): PrintDocument {
  const { t, money } = f;
  const s = d.summary;
  const b: PrintBlock[] = [];
  const head = (v: string) => b.push({ t: 'rule' }, { t: 'text', v, bold: true });
  const row = (l: string, v: number, bold = false) => b.push({ t: 'row', l, r: money(v), ...(bold ? { bold } : {}) });
  const maybe = (l: string, v: number) => v && row(l, v);
  if (d.training) b.push({ t: 'banner', v: t('receipt.training') });
  b.push(...venueHeader(f, lookOf(app)), { t: 'gap' }, { t: 'text', v: t(d.title === 'z' ? 'z.title' : 'z.interim'), size: 'lg', bold: true, align: 'center' });
  if (d.zNumber) b.push({ t: 'row', l: t('z.number'), r: String(d.zNumber), bold: true });
  b.push({ t: 'row', l: t('z.period'), r: f.dateTime(d.from) }, { t: 'row', l: '', r: f.dateTime(d.to) });
  head(t('z.sales'));
  b.push({ t: 'row', l: t('z.orders'), r: String(s.orders) }, { t: 'row', l: t('z.bills'), r: s.firstBill && s.lastBill ? `${s.bills}  (${s.firstBill}-${s.lastBill})` : String(s.bills) });
  if (s.guests) b.push({ t: 'row', l: t('z.guests'), r: String(s.guests) });
  row(t('z.gross'), s.gross);
  maybe(t('z.discounts'), -s.discounts);
  maybe(t('z.comps'), -s.comps);
  maybe(t('z.refunds'), -s.refunds);
  b.push({ t: 'row', l: t('z.net'), r: formatMoney(s.net, countryOf(app).currency, languageOf(f.lang).locale), size: 'lg', bold: true });
  maybe(t('z.voids'), s.voids);
  maybe(t('z.tips'), s.tips);
  if (s.payments.length) head(t('z.payments'));
  for (const p of s.payments) b.push({ t: 'row', l: `${p.name} (${p.count})`, r: money(p.amount) });
  if (s.taxes.length) head(t('z.taxes'));
  for (const x of s.taxes) b.push({ t: 'row', l: `${t('receipt.tax', { rate: f.rate(x.rateBp) })}  (${money(x.net)})`, r: money(x.tax) });
  if (s.types.length > 1) {
    head(t('z.types'));
    for (const x of s.types) b.push({ t: 'row', l: `${t(`type.${x.type}`)} (${x.count})`, r: money(x.amount) });
  }
  if (s.staff.length > 1) {
    head(t('z.staff'));
    for (const x of s.staff) b.push({ t: 'row', l: `${x.name || '-'} (${x.count})`, r: money(x.amount) });
  }
  head(t('z.cash'));
  row(t('z.opening'), s.cash.opening);
  row(t('z.cashSales'), s.cash.sales);
  maybe(t('z.tips'), s.cash.tips);
  maybe(t('z.accountCollections'), s.cash.accountPayments);
  maybe(t('z.in'), s.cash.in);
  maybe(t('z.out'), -s.cash.out);
  maybe(t('z.expenses'), -s.cash.expenses);
  for (const e of s.expenses) if (e.category) b.push({ t: 'sub', v: `${e.category}  ${money(e.amount)}` });
  maybe(t('z.bank'), -s.cash.bank);
  row(t('z.expected'), s.cash.expected, true);
  if (s.cash.counted || s.cash.difference) {
    row(t('z.counted'), s.cash.counted, true);
    row(t('z.difference'), s.cash.difference, true);
  }
  maybe(t('z.accountCharges'), s.accountCharges);
  b.push({ t: 'gap' }, { t: 'gap' }, { t: 'row', l: t('z.signature'), r: d.by ?? '' }, { t: 'text', v: t('notFiscal'), size: 'sm', align: 'center' });
  return { title: `${t(`z.${d.title === 'z' ? 'title' : 'interim'}`)} ${d.zNumber ?? ''}`.trim(), lang: f.lang, blocks: b };
}
