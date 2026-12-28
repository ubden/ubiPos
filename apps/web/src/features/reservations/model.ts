import type { ReservationView } from '@ubipos/contracts';

export const MIN = 60_000;
export const HOUR = 60 * MIN;
/** Sürüklerken ve süre değiştirirken en küçük adım. */
export const STEP = 15 * MIN;
/** Bu kadar geçen rezervasyon "gecikti" görünür. */
const LATE_AFTER = 10 * MIN;

/** "1930", "19.30", "19:30", "930" ve "19" aynı biçimde okunur; gün içindeki dakikayı verir. */
export function parseClock(text: string): number | null {
  const s = text.trim();
  const m = /^(\d{1,2})[:.,\s](\d{1,2})$/.exec(s) ?? /^(\d{1,2}?)(\d{2})$/.exec(s.length > 2 ? s : '') ?? /^(\d{1,2})$/.exec(s);
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2] ?? 0);
  return h < 24 && min < 60 ? h * 60 + min : null;
}
export const snap = (at: number, step = STEP): number => Math.round(at / step) * step;
/** Aralıktaki eşit adımlı anlar. Gerçek zamanda ilerler: yaz saati günü bir saat eksik veya fazla olur. */
export function marks(from: number, to: number, step: number): number[] {
  const first = Math.ceil(from / step) * step;
  return Array.from({ length: Math.max(0, Math.ceil((to - first) / step)) }, (_, i) => first + i * step);
}
/** Aynı satırda üst üste gelen kutular alt alta dizilir. */
export function lanes<T extends { from: number; to: number }>(items: T[]): { placed: (T & { lane: number })[]; count: number } {
  const ends: number[] = [];
  const placed = [...items].sort((a, b) => a.from - b.from || b.to - a.to).map((x) => {
    const free = ends.findIndex((e) => e <= x.from);
    const lane = free < 0 ? ends.length : free;
    ends[lane] = x.to;
    return { ...x, lane };
  });
  return { placed, count: Math.max(1, ends.length) };
}
export const waitingToArrive = (r: Pick<ReservationView, 'status'>): boolean => r.status === 'requested' || r.status === 'confirmed';
/** Gecikme (ms); gecikmediyse 0. Günü biten kayıtta gecikme söylenmez. */
export const lateBy = (r: Pick<ReservationView, 'status' | 'startAt'>, now: number, dayEnd: number): number => (waitingToArrive(r) && now < dayEnd && now - r.startAt >= LATE_AFTER ? now - r.startAt : 0);
/** Kutu başka satıra bırakılınca yalnız o satırın masası değişir. */
export function retable(tableIds: string[], from: string | null, to: string | null): string[] {
  if (from === to) return tableIds;
  const rest = tableIds.filter((id) => id !== from && id !== to);
  return to === null ? rest : [...rest, to];
}
