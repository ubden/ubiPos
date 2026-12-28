import { addDays, formatMoney, ORDER_TYPES } from '@ubipos/core';
import { z } from 'zod';
import { zDate, zId } from './common.ts';
import type { Permission } from './permissions.ts';

export type ReportFilter = 'group' | 'type' | 'user' | 'category';
interface ReportDef { perm: Permission; filters: readonly ReportFilter[] }
const sales = (...filters: ReportFilter[]): ReportDef => ({ perm: 'reports.sales', filters });
const financial = (...filters: ReportFilter[]): ReportDef => ({ perm: 'reports.financial', filters });
/** Raporlar, menüdeki sırasıyla. Personel süzgeci kişinin cirosunu gösterdiği için mali yetki ister. */
export const REPORTS = {
  overview: sales(),
  sales: sales('group', 'type', 'user'),
  products: sales('type', 'user', 'category'),
  categories: sales('type', 'user'),
  hours: sales('type', 'user'),
  tables: sales('user'),
  types: sales('user'),
  delivery: sales(),
  payments: financial(),
  taxes: financial('group', 'type'),
  staff: financial('type'),
  corrections: financial('user'),
  profit: financial('type', 'category'),
  stock: financial(),
  closures: financial(),
} as const satisfies Record<string, ReportDef>;
export type ReportName = keyof typeof REPORTS;
export const REPORT_NAMES = Object.keys(REPORTS) as ReportName[];
export const reportFilters = (name: ReportName): readonly ReportFilter[] => REPORTS[name].filters;

export const PERIODS = ['today', 'yesterday', 'week', 'month', 'last_month', 'custom'] as const;
export type Period = (typeof PERIODS)[number];
export const GROUPINGS = ['day', 'week', 'month'] as const;
export type Grouping = (typeof GROUPINGS)[number];
const realDate = (s: string) => !Number.isNaN(Date.parse(s)) && new Date(s).toISOString().startsWith(s);
const zDay = zDate.refine(realDate);
export const zReportQuery = z.object({
  period: z.enum(PERIODS).default('today'), from: zDay.optional(), to: zDay.optional(), group: z.enum(GROUPINGS).optional(),
  type: z.enum(ORDER_TYPES).optional(), user: zId.optional(), category: zId.optional(),
});
export type ReportQuery = z.output<typeof zReportQuery>;
export const REPORT_FILES = ['xlsx', 'pdf'] as const;
export const zReportFile = z.object({ format: z.enum(REPORT_FILES), lang: z.string().max(8).optional() });
/** Muhasebe dökümü. `decimal`: tutarların ondalık ayırıcısı; virgül seçilince sütunlar noktalı virgülle ayrılır. */
export const zReportExport = z.object({ format: z.enum(['csv', 'xlsx']).default('csv'), rows: z.enum(['bills', 'lines']).default('bills'), decimal: z.enum(['comma', 'dot']).optional(), lang: z.string().max(8).optional() });
export type ReportExport = z.output<typeof zReportExport>;

export interface DateRange { from: string; to: string }
const weekday = (date: string) => (new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7;
export const monthStart = (date: string) => `${date.slice(0, 7)}-01`;
export const monthEnd = (date: string) => addDays(monthStart(addDays(monthStart(date), 31)), -1);
export const weekStart = (date: string) => addDays(date, -weekday(date));
export const daysBetween = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000);
/** Dönem adını iş günlerine çevirir; ileri tarih istenmez. */
export function resolvePeriod(q: Pick<ReportQuery, 'period' | 'from' | 'to'>, today: string): DateRange {
  if (q.period === 'yesterday') return { from: addDays(today, -1), to: addDays(today, -1) };
  if (q.period === 'week') return { from: weekStart(today), to: today };
  if (q.period === 'month') return { from: monthStart(today), to: today };
  if (q.period === 'last_month') {
    const end = addDays(monthStart(today), -1);
    return { from: monthStart(end), to: end };
  }
  if (q.period === 'today' || (!q.from && !q.to)) return { from: today, to: today };
  const [a, b] = [q.from ?? (q.to as string), q.to ?? (q.from as string)].sort() as [string, string];
  return { from: a > today ? today : a, to: b > today ? today : b };
}
/**
 * Karşılaştırılan önceki dönem: gün ve hafta için bir hafta öncesi (cumartesi cumartesiyle), ayın başından seçilen dönem için önceki ayın aynı günleri,
 * diğerlerinde hemen önceki aynı uzunlukta dönem.
 */
export function previousPeriod({ from, to }: DateRange, today: string, period?: Period): DateRange {
  const days = daysBetween(from, to) + 1;
  const back = (n: number) => ({ from: addDays(from, -n), to: addDays(to, -n) });
  if (days === 1 || period === 'week') return back(7);
  const whole = to === monthEnd(to);
  if (from === monthStart(to) && (whole || to === today)) {
    const end = addDays(from, -1);
    const same = addDays(monthStart(end), days - 1);
    return { from: monthStart(end), to: whole || same > end ? end : same };
  }
  return back(Math.max(7, days));
}

/** Hücrenin nasıl yazılacağı. Değer hep ham tam sayı veya anahtardır: para kuruş, `qty` binde bir, `percent` on binde bir, `date/week/month` ilk gün, `hour` 0-23, `weekday` 0 = pazartesi. */
export type CellKind = 'text' | 'money' | 'int' | 'qty' | 'percent' | 'minutes' | 'date' | 'week' | 'month' | 'hour' | 'weekday' | 'dateTime' | 'type' | 'label';
export type Cell = string | number | null;
export interface ReportColumn {
  key: string;
  kind: CellKind;
  /** Verilirse başlık çeviriden değil buradan gelir (ödeme türü adı gibi). */
  name?: string;
  /** Başlıktaki vergi oranı. */
  rate?: number;
  /** Saat başlığı. */
  hour?: number;
  /** Telefonda satırda kalan sütun; diğerleri satır açılınca görünür. */
  main?: boolean;
  /** Değerin büyüklüğü ad sütununda çubukla da gösterilir. */
  bar?: boolean;
}
export interface ReportTable {
  key: string;
  columns: ReportColumn[];
  rows: Cell[][];
  total?: Cell[];
  /** Satırın açılabilir kaydı (kapanış). */
  ids?: string[];
  /** Sınır nedeniyle gösterilmeyen satır sayısı. */
  more?: number;
  /** Gün × saat tablosu ısı haritası olarak çizilir. */
  heat?: boolean;
}
export interface ReportTile { key: string; kind: CellKind; value: number | null; prev?: number | null; /** Artışın iyi mi kötü mü olduğu; boşsa renksiz. */ up?: 'good' | 'bad' }
export interface ReportChart {
  kind: 'hour' | 'date' | 'week' | 'month';
  points: { x: string | number; value: number; prev: number | null }[];
  /** Grafikteki sayıları taşıyan tablo. */
  table: string;
}
export interface ReportView {
  name: ReportName; from: string; to: string; today: string;
  prev: DateRange | null;
  /** Rapora girmeyen eğitim hesapları. */
  training: number;
  tiles: ReportTile[];
  chart: ReportChart | null;
  tables: ReportTable[];
}
export interface ReportMeta { today: string; first: string | null; users: { id: string; name: string }[]; categories: { id: string; name: string }[]; decimal: 'comma' | 'dot' }

export interface CellEnv { locale: string; currency: string; timeZone: string; t: (key: string, params?: Record<string, string | number>) => string }
const formats = new Map<string, Intl.DateTimeFormat | Intl.NumberFormat>();
function cached<T extends Intl.DateTimeFormat | Intl.NumberFormat>(key: string, make: () => T): T {
  let f = formats.get(key) as T | undefined;
  if (!f) formats.set(key, (f = make()));
  return f;
}
const dates = (e: CellEnv, key: string, o: Intl.DateTimeFormatOptions, timeZone = 'UTC') => cached(`${key}:${e.locale}:${timeZone}`, () => new Intl.DateTimeFormat(e.locale, { timeZone, ...o }));
const noon = (date: string) => new Date(`${date}T12:00:00Z`);
export const rangeText = (r: DateRange, e: CellEnv): string => dates(e, 'range', { day: 'numeric', month: 'short', year: 'numeric' }).formatRange(noon(r.from), noon(r.to));
const pad = (n: number) => String(n).padStart(2, '0');

/** Hücrenin ekranda ve PDF'te aynı yazılan metni. */
export function cellText(kind: CellKind, v: Cell, e: CellEnv): string {
  if (v === null || v === '') return '–';
  const n = Number(v);
  const s = String(v);
  switch (kind) {
    case 'money': return formatMoney(n, e.currency, e.locale);
    case 'int': return cached(`int:${e.locale}`, () => new Intl.NumberFormat(e.locale, { maximumFractionDigits: 0 })).format(n);
    case 'qty': return cached(`qty:${e.locale}`, () => new Intl.NumberFormat(e.locale, { maximumFractionDigits: 3 })).format(n / 1000);
    case 'percent': return cached(`pc:${e.locale}`, () => new Intl.NumberFormat(e.locale, { style: 'percent', maximumFractionDigits: 1 })).format(n / 10_000);
    case 'minutes': return n < 60 ? e.t('common:unit.min', { n }) : e.t('common:unit.hourMin', { h: Math.floor(n / 60), m: n % 60 });
    case 'date': return dates(e, 'date', { day: 'numeric', month: 'short', year: 'numeric', weekday: 'short' }).format(noon(s));
    case 'week': return rangeText({ from: s, to: addDays(s, 6) }, e);
    case 'month': return dates(e, 'month', { month: 'long', year: 'numeric' }).format(noon(s));
    case 'hour': return `${pad(n)}:00`;
    case 'weekday': return dates(e, 'weekday', { weekday: 'long' }).format(Date.UTC(2024, 0, 1 + n, 12));
    case 'dateTime': return dates(e, 'at', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }, e.timeZone).format(n);
    case 'type': return e.t(`common:type.${s}`);
    case 'label': return e.t(`reports:value.${s}`);
    default: return s;
  }
}
/** Satırın adı (ilk sütun): adı olmayan kayıt boş kalmaz. */
export const rowName = (c: ReportColumn, v: Cell, e: CellEnv): string => (v === null || v === '' ? e.t('reports:none') : cellText(c.kind, v, e));
export const columnTitle = (c: ReportColumn, e: CellEnv): string =>
  c.name ?? (c.hour !== undefined ? pad(c.hour) : c.rate !== undefined ? e.t(`reports:rate.${c.key}`, { rate: cellText('percent', c.rate, e) }) : e.t(`reports:col.${c.key}`));
/** Sağa yaslanan sayı sütunları. */
export const isNumber = (k: CellKind): boolean => k === 'money' || k === 'int' || k === 'qty' || k === 'percent' || k === 'minutes';
