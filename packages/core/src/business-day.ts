/**
 * İş günü: gece yarısından sonra süren servis, bir önceki güne yazılır.
 * `startMinutes` günün başladığı dakikadır (ör. 05:00 = 300).
 */
export function businessDate(at: number, timeZone: string, startMinutes: number): string {
  const shifted = new Date(at - startMinutes * 60_000);
  return localDate(shifted.getTime(), timeZone);
}

const formatters = new Map<string, Intl.DateTimeFormat>();
function fmt(timeZone: string): Intl.DateTimeFormat {
  let f = formatters.get(timeZone);
  if (!f) {
    f = new Intl.DateTimeFormat('en-CA', {
      timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
    });
    formatters.set(timeZone, f);
  }
  return f;
}

export function localParts(at: number, timeZone: string) {
  const p: Record<string, string> = {};
  for (const part of fmt(timeZone).formatToParts(at)) p[part.type] = part.value;
  return {
    date: `${p.year}-${p.month}-${p.day}`,
    hour: Number(p.hour),
    minute: Number(p.minute),
    second: Number(p.second),
  };
}

export const localDate = (at: number, timeZone: string): string => localParts(at, timeZone).date;

/** 'YYYY-MM-DD' + gün. */
export function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Bir ay sonrası; o ayda o gün yoksa ayın son günü (31 Ocak → 28 Şubat). */
export function addMonth(date: string): string {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, m, Math.min(d, last))).toISOString().slice(0, 10);
}

/** Yerel tarih + dakika → epoch ms (yaz saati geçişlerini de hesaba katar). */
export function zonedTime(date: string, minutes: number, timeZone: string): number {
  const target = Date.parse(`${date}T00:00:00Z`) + minutes * 60_000;
  let guess = target;
  for (let i = 0; i < 3; i++) {
    const p = localParts(guess, timeZone);
    const seen = Date.parse(`${p.date}T00:00:00Z`) + (p.hour * 60 + p.minute) * 60_000 + p.second * 1000;
    const diff = target - seen;
    if (diff === 0) break;
    guess += diff;
  }
  return guess;
}
