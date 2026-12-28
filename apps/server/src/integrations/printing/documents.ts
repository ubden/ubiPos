import { type DaySummary, normalizeTemplate, type PrintBlock, type PrintDocument, type PrintSize, type ReceiptSettings, type Section, type SectionType, type TemplateKind, type TicketItem, type VenueSettings } from '@ubipos/contracts';
import { type BillTotals, formatMoney, formatQty, type OrderType, splitEven } from '@ubipos/core';
import { languageOf } from '@ubipos/i18n';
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
/** Şablon: bölümler, işletme bilgisi ve Wi-Fi. Önizlemede henüz kaydedilmemiş değerlerle verilir. */
export interface Look { venue: VenueSettings; receipt: ReceiptSettings; sections: Section[] }
export const lookOf = (app: App, kind: TemplateKind): Look => ({ venue: app.settings.get('venue'), receipt: app.settings.get('receipt'), sections: normalizeTemplate(kind, app.settings.get('templates')[kind]) });

/** Bölümleri sırayla yazar; içi boş kalan bölümün çizgisi de basılmaz. */
function compose(sections: Section[], fill: Partial<Record<SectionType, (s: Section) => PrintBlock[]>>): PrintBlock[] {
  const out: PrintBlock[] = [];
  for (const s of sections) {
    const blocks = s.on ? (fill[s.type]?.(s) ?? []) : [];
    if (!blocks.length) continue;
    if (s.line && out.length && out.at(-1)?.t !== 'rule') out.push({ t: 'rule' });
    out.push(...blocks);
  }
  return out;
}
const text = (s: Section, v: string): PrintBlock[] => (v ? [{ t: 'text', v, size: s.size, bold: s.bold, align: s.align }] : []);
const free = {
  text: (s: Section) => text(s, s.text),
  qr: (s: Section): PrintBlock[] => (s.text ? [{ t: 'qr', v: s.text, ...(s.caption ? { caption: s.caption } : {}) }] : []),
};
/** Toplam satırının üstündeki satırlar toplamdan küçük yazılır. */
const smaller = (s: Section): PrintSize => (s.size === 'sm' ? 'sm' : 'md');

/** Mutfak fişi: fiyat yazmaz ve mali değeri olmadığını belirtir (GMP-3 kılavuzunun şartı). */
export function kitchenDocument(f: Formatter, d: KitchenDoc, sections: Section[] = normalizeTemplate('kitchen', [])): PrintDocument {
  const { t } = f;
  const blocks: PrintBlock[] = [];
  if (d.kind !== 'order') blocks.push({ t: 'banner', v: t(`kitchen.${d.kind}`) });
  if (d.held) blocks.push({ t: 'banner', v: t('kitchen.held') });
  blocks.push(...compose(sections, {
    ...free,
    title: (s) => [{ t: 'text', v: d.title, size: s.size === 'xl' ? 'xxl' : s.size, bold: s.bold, align: s.align }],
    subtitle: (s) => text(s, d.subtitle),
    info: (s) => [{ t: 'row', l: `#${d.number}  ${d.station}`, r: f.time(d.at), bold: s.bold, size: s.size }],
    staff: (s) => (d.waiter || d.guests ? [{ t: 'row', l: d.waiter ? t('kitchen.waiter', { name: d.waiter }) : '', r: d.guests ? t('kitchen.guests', { count: d.guests }) : '', bold: s.bold, size: s.size }] : []),
    course: (s) => (d.course ? text(s, t('kitchen.course', { n: d.course })) : []),
    items: (s) => d.items.flatMap((i): PrintBlock[] => [
      { t: 'item', qty: f.qty(i.qty), name: i.portion ? `${i.name} (${i.portion})` : i.name, size: s.size, bold: s.bold, strike: d.kind === 'void' },
      ...[...i.modifiers.map((m) => `+ ${m}`), ...(i.note ? [`» ${i.note}`] : [])].map((v): PrintBlock => ({ t: 'sub', v, size: s.size === 'xl' ? 'lg' : 'md', bold: true })),
    ]),
    note: (s) => (d.note ? text(s, t('kitchen.note', { note: d.note })) : []),
  }));
  blocks.push({ t: 'rule' }, { t: 'text', v: t('notFiscal'), size: 'sm', align: 'center' });
  return { title: `${t(`kitchen.${d.kind}`)} ${d.title}`, lang: f.lang, blocks, buzz: true };
}

const venueParts = (f: Formatter, v: VenueSettings) => ({
  logo: (): PrintBlock[] => (v.logoId ? [{ t: 'image', fileId: v.logoId }] : []),
  name: (s: Section) => text(s, v.name),
  company: (s: Section) => [v.legalName, v.address, [v.phone && f.t('receipt.phone', { phone: v.phone }), v.taxOffice && f.t('receipt.taxOffice', { name: v.taxOffice }), v.taxNumber && f.t('receipt.taxNumber', { number: v.taxNumber })].filter(Boolean).join('  ')].flatMap((x) => text(s, x)),
});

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
  /** Paket siparişte teslim edilecek kişi. */
  customer?: { name: string; phone: string; address: string; note: string; lines?: string[]; /** Kapıda alınacak tutar veya "Ödendi". */ due?: { label: string; amount: number | null } | null } | null;
  training: boolean;
  /** Mali cihazın istediği ek satırlar (yazarkasa no, TSE imzası, QR). */
  fiscal?: PrintBlock[];
  isFiscal?: boolean;
  openDrawer?: boolean;
}
/** Demo ve eğitim belgesinin en üstünde geçersiz olduğu yazar. */
const invalidBanner = (app: App, f: Formatter, training: boolean): PrintBlock[] => (app.settings.get('demo') ? [{ t: 'banner', v: f.t('receipt.demo') }] : training ? [{ t: 'banner', v: f.t('receipt.training') }] : []);
export function billDocument(app: App, f: Formatter, d: BillDoc, look = lookOf(app, d.kind === 'pre_bill' ? 'pre_bill' : 'receipt')): PrintDocument {
  const { t, money } = f;
  const { totals } = d;
  const { wifiName, wifiPassword } = look.receipt;
  const title = d.kind === 'pre_bill' ? t(d.type === 'delivery' ? 'delivery.title' : 'preBill.title') : d.kind === 'refund' ? t('receipt.refund') : t('receipt.title');
  const b: PrintBlock[] = invalidBanner(app, f, d.training);
  b.push(...compose(look.sections, {
    ...free, ...venueParts(f, look.venue),
    title: (s) => text(s, title),
    info: (s) => [
      { t: 'row', l: d.table ? `${t('receipt.table')}: ${d.table}` : t(`type.${d.type}`), r: f.dateTime(d.at), bold: s.bold, size: s.size },
      { t: 'row', l: `${t('receipt.order')}: ${d.orderNo}`, r: d.billNo ? `${t('receipt.bill')}: ${d.billNo}` : '', size: s.size },
    ],
    staff: (s) => text(s, d.waiter ? `${t('receipt.waiter')}: ${d.waiter}` : d.cashier ? `${t('receipt.cashier')}: ${d.cashier}` : ''),
    customer: (s) => (d.customer ? [...text({ ...s, bold: true }, [d.customer.name, d.customer.phone].filter(Boolean).join('  ')), ...text(s, d.customer.address), ...text(s, d.customer.note), ...(d.customer.lines ?? []).flatMap((l) => text(s, l)),
      ...(d.customer.due ? [{ t: 'row' as const, l: d.customer.due.label, r: d.customer.due.amount === null ? '' : money(d.customer.due.amount), bold: true, size: s.size }] : [])] : []),
    items: (s) => d.lines.flatMap((l): PrintBlock[] => [
      { t: 'item', qty: f.qty(l.qty), name: l.portion ? `${l.name} (${l.portion})` : l.name, price: l.comped ? t('receipt.comp') : money(l.list), size: s.size, bold: s.bold },
      ...(l.modifiers.length ? [{ t: 'sub' as const, v: l.modifiers.join(', '), size: smaller(s) }] : []),
    ]),
    totals: (s) => {
      const out: PrintBlock[] = [];
      const row = (l: string, v: number, bold = false) => out.push({ t: 'row', l, r: money(v), size: smaller(s), bold });
      const discount = totals.lineDiscounts + totals.billDiscount;
      if (discount || totals.comps) row(t('receipt.subtotal'), totals.subtotal);
      if (totals.comps) row(t('receipt.comp'), -totals.comps);
      if (discount) row(t('receipt.discount'), -discount);
      out.push({ t: 'row', l: t('receipt.total'), r: formatMoney(totals.total, countryOf(app).currency, languageOf(f.lang).locale), size: s.size, bold: true });
      if (d.kind === 'pre_bill' && d.guests > 1 && totals.total > 0) row(t('receipt.perGuest', { count: d.guests }), splitEven(totals.total, d.guests)[0] ?? 0);
      if (d.paidBefore) {
        row(t('receipt.paid'), d.paidBefore);
        row(t('receipt.remaining'), totals.total - d.paidBefore, true);
      }
      return out;
    },
    payments: (s) => {
      const row = (l: string, v: number): PrintBlock => ({ t: 'row', l, r: money(v), size: s.size, bold: s.bold });
      const out = d.payments.flatMap((p) => [row(p.name, p.amount), ...(p.tip ? [row(t('receipt.tip'), p.tip)] : []), ...(p.change ? [row(t('receipt.change'), p.change)] : [])]);
      if (d.account) out.push({ t: 'text', v: t('receipt.account', { name: d.account }), size: s.size, bold: s.bold });
      return out;
    },
    tax: (s) => totals.taxes.map((x) => ({ t: 'row', l: `${t('receipt.tax', { rate: f.rate(x.rateBp) })}  (${money(x.net)})`, r: money(x.tax), size: s.size, bold: s.bold })),
    fiscal: () => d.fiscal ?? [],
    wifi: (s) => (wifiName ? text(s, t('receipt.wifi', { name: wifiName, password: wifiPassword })) : []),
  }));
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
  b.push(...invalidBanner(app, f, d.training));
  const look = lookOf(app, 'receipt');
  b.push(...compose(look.sections, venueParts(f, look.venue)), { t: 'gap' }, { t: 'text', v: t(d.title === 'z' ? 'z.title' : 'z.interim'), size: 'lg', bold: true, align: 'center' });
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
  maybe(t('z.courier'), s.cash.courier ?? 0);
  row(t('z.expected'), s.cash.expected, true);
  if (s.cash.counted || s.cash.difference) {
    row(t('z.counted'), s.cash.counted, true);
    row(t('z.difference'), s.cash.difference, true);
  }
  maybe(t('z.accountCharges'), s.accountCharges);
  b.push({ t: 'gap' }, { t: 'gap' }, { t: 'row', l: t('z.signature'), r: d.by ?? '' }, { t: 'text', v: t('notFiscal'), size: 'sm', align: 'center' });
  return { title: `${t(`z.${d.title === 'z' ? 'title' : 'interim'}`)} ${d.zNumber ?? ''}`.trim(), lang: f.lang, blocks: b };
}
