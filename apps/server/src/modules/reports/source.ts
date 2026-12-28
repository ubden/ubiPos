import { type DateRange, daysBetween, type Grouping, monthStart, type ReportName, weekStart } from '@ubipos/contracts';
import { localParts, mulDiv, type OrderType } from '@ubipos/core';
import type Database from 'better-sqlite3';

/** Raporun ihtiyaç duyduğu her şey ana süreçte çözülür; iş parçacığı ayarları okumaz. */
export interface ReportRequest {
  name: ReportName;
  range: DateRange;
  prev: DateRange | null;
  today: string;
  now: number;
  timeZone: string;
  dayStartMinutes: number;
  group?: Grouping | undefined;
  type?: OrderType | undefined;
  user?: string | undefined;
  category?: string | undefined;
  /** Mali yetkisi olmayana ödeme dağılımı hiç hesaplanmaz. */
  financial: boolean;
  /** Program şu an eğitim modunda. */
  training: boolean;
  /** Dosya için: ekran sınırı olmadan bütün satırlar. */
  full: boolean;
}

/** JSON alanındaki tam sayı. PostgreSQL'de alanın türü belli olmadığından açıkça söylenir. */
export const num = (from: string, path: string): string => `cast(json_extract(${from}, '$.${path}') as integer)`;
export const DAY = 86_400_000;
const SLOT = 900_000;
export const share = (part: number, whole: number): number | null => (whole ? mulDiv(part, 10_000, whole) : null);
export const per = (total: number, count: number): number | null => (count ? mulDiv(total, 1, count) : null);
export const groupStart = (date: string, g: Grouping): string => (g === 'day' ? date : g === 'week' ? weekStart(date) : monthStart(date));
/** Grafik çubukları okunur kalsın diye uzun dönem haftaya, sonra aya toplanır. */
export const autoGroup = (r: DateRange): Grouping => (daysBetween(r.from, r.to) < 62 ? 'day' : daysBetween(r.from, r.to) < 200 ? 'week' : 'month');

/**
 * Rapor sorgularının ortak kaynağı. Kapanmış ve gerçek (eğitim olmayan) hesaplar iş gününe göre okunur; gün sonu özetiyle aynı kümedir.
 * `cross join` birleştirme sırasını sabitler: tarih aralığı hep kapsayan `bills_date` dizininden okunur, uzun dönemde tabloya hiç gidilmez.
 */
export class Source {
  readonly db: Database.Database;
  readonly r: ReportRequest;
  readonly trainingBills: number;
  /** Eğitim hesabı veya eğitim kapanışı var mı; yoksa ayıklama sorguya hiç eklenmez. */
  readonly trainingAnywhere: boolean;
  /** Eğitim modunda geçen zaman aralıkları: eğitim kapanışları ve süren eğitim modu. */
  readonly #windows: [from: number, to: number][] = [];
  constructor(db: Database.Database, r: ReportRequest) {
    this.db = db;
    this.r = r;
    this.trainingBills = this.one<{ n: number }>('select count(*) n from bills b indexed by bills_date where b.business_date between @from and @to and b.training = 1 and b.closed_at is not null').n;
    for (const c of this.all<{ from: number; to: number }>('select from_at "from", to_at "to" from day_closures where training = 1 order by from_at')) {
      const last = this.#windows.at(-1);
      if (last && c.from <= last[1]) last[1] = Math.max(last[1], c.to);
      else this.#windows.push([c.from, c.to]);
    }
    if (r.training) this.#windows.push([this.one<{ at: number }>('select coalesce(max(to_at), 0) at from day_closures').at, Number.MAX_SAFE_INTEGER]);
    this.trainingAnywhere = this.#windows.length > 0 || !!this.one<{ n: number }>('select exists (select 1 from bills where training = 1) n').n;
  }
  all<T>(sql: string, params: Record<string, unknown> = {}): T[] {
    const { range, type, user, category } = this.r;
    return this.db.prepare(sql).all({ ...range, type, user, category, ...params }) as T[];
  }
  one<T>(sql: string, params: Record<string, unknown> = {}): T {
    return this.all<T>(sql, params)[0] as T;
  }

  /** `from … where …` parçası. `so`: süren gün, önceki dönemin aynı saatine kadar olan kısmıyla karşılaştırılır. */
  bills(opts: { orders?: boolean; lines?: boolean; range?: DateRange; so?: boolean; anyone?: boolean } = {}): { sql: string; params: Record<string, unknown> } {
    const { r } = this;
    const range = opts.range ?? r.range;
    const cut = opts.so && r.range.to === r.today ? r.now - daysBetween(range.to, r.today) * DAY : null;
    return {
      sql: `from bills b indexed by bills_date${opts.orders || r.type ? ' cross join orders o on o.id = b.order_id' : ''}${opts.lines ? ' cross join bill_lines l on l.bill_id = b.id' : ''}
        where b.business_date between @from and @to and b.training = 0 and b.closed_at is not null${r.type ? ' and o.type = @type' : ''}${r.user && !opts.anyone ? ' and b.waiter_id = @user' : ''}${opts.lines && r.category ? ' and l.category_id = @category' : ''}${cut === null ? '' : ' and b.closed_at <= @cut'}`,
      params: { ...range, cut },
    };
  }

  /** Hesabı olmayan kayıtlar (iptal, masraf, stok) için: eğitim modunda yapılanı ayıklayan koşul. */
  real(at: string, orderId?: string): string {
    if (!this.trainingAnywhere) return 'true';
    const out = [...(orderId ? [`exists (select 1 from bills tb where tb.order_id = ${orderId} and tb.training = 1)`] : []), ...this.#windows.map(([a, b]) => `(${at} > ${a} and ${at} <= ${b})`)];
    return out.length ? `not (${out.join(' or ')})` : 'true';
  }

  /** İş günü ve saat başına satış. Yaz saati geçişi çeyrek saatlik dilimlerle doğru saate düşer. */
  hours(range?: DateRange): { date: string; hour: number; net: number; bills: number }[] {
    const b = this.bills(range ? { range } : {});
    const rows = this.all<{ date: string; slot: number; net: number; bills: number }>(`select b.business_date date, b.closed_at / ${SLOT} slot, sum(b.total) net, count(case when b.kind = 'sale' then 1 end) bills ${b.sql} group by 1, 2`, b.params);
    const hourOf = new Map<number, number>();
    return rows.map(({ slot, ...x }) => {
      let hour = hourOf.get(slot);
      if (hour === undefined) hourOf.set(slot, (hour = localParts(slot * SLOT, this.r.timeZone).hour));
      return { ...x, hour };
    });
  }
  /** Saatler iş gününün başlangıcından sıralanır: 05:00 … 23:00, 00:00 … 04:00. */
  hourOrder = (hour: number): number => (hour - Math.floor(this.r.dayStartMinutes / 60) + 24) % 24;

  /** Kimliğe göre güncel adlar. */
  names(table: 'users' | 'categories' | 'couriers' | 'areas' | 'suppliers'): Map<string | null, string> {
    return new Map(this.all<{ id: string; name: string }>(`select id, name from ${table}`).map((x) => [x.id, x.name]));
  }
}
