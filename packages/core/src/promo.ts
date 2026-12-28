import { addDays, localParts } from './business-day.ts';
import { type BasisPoints, type Minor, percentOf } from './money.ts';

/** Belirli gün ve saatlerde geçerli kendiliğinden indirim. Boş liste "hepsi" demektir. */
export interface Promo {
  from: string;
  to: string;
  /** 0 pazar … 6 cumartesi */
  days: number[];
  categoryIds: string[];
  bp: BasisPoints;
}
export interface Clock { date: string; minutes: number; day: number }
export const toMinutes = (hhmm: string): number => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));
export function clockAt(at: number, timeZone: string): Clock {
  const p = localParts(at, timeZone);
  return { date: p.date, minutes: p.hour * 60 + p.minute, day: new Date(`${p.date}T00:00:00Z`).getUTCDay() };
}
export const yesterday = (c: Clock): Clock => ({ date: addDays(c.date, -1), minutes: c.minutes + 1440, day: (c.day + 6) % 7 });

/** Gece yarısını aşan aralık, başladığı günün sayılır: cuma 22:00–02:00, cumartesi 01:00'de hâlâ cumadır. */
export function inHours(p: Pick<Promo, 'from' | 'to' | 'days'>, now: Clock): boolean {
  const from = toMinutes(p.from);
  const end = toMinutes(p.to) + (toMinutes(p.to) <= from ? 1440 : 0);
  return [now, yesterday(now)].some((c) => c.minutes >= from && c.minutes < end && (!p.days.length || p.days.includes(c.day)));
}
/** O an geçerli en yüksek indirim; üst üste binmez. */
export const promoFor = (promos: readonly Promo[], categoryId: string, now: Clock): BasisPoints =>
  Math.max(0, ...promos.filter((p) => (!p.categoryIds.length || p.categoryIds.includes(categoryId)) && inHours(p, now)).map((p) => p.bp));
export const promoPrice = (price: Minor, bp: BasisPoints): Minor => price - percentOf(price, bp);
