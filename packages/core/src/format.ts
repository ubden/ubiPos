import type { Milli, Minor } from './money.ts';

const cache = new Map<string, Intl.NumberFormat>();
function nf(key: string, make: () => Intl.NumberFormat): Intl.NumberFormat {
  let f = cache.get(key);
  if (!f) {
    f = make();
    cache.set(key, f);
  }
  return f;
}

export const currencyDigits = (currency: string): number =>
  nf(`d:${currency}`, () => new Intl.NumberFormat('en', { style: 'currency', currency })).resolvedOptions().maximumFractionDigits ?? 2;

export function formatMoney(amount: Minor, currency: string, locale: string, opts?: { plain?: boolean }): string {
  const digits = currencyDigits(currency);
  const f = nf(`m:${locale}:${currency}:${opts?.plain ? 1 : 0}`, () =>
    new Intl.NumberFormat(locale, opts?.plain
      ? { minimumFractionDigits: digits, maximumFractionDigits: digits }
      : { style: 'currency', currency, currencyDisplay: 'narrowSymbol' }));
  return f.format(amount / 10 ** digits);
}

const FRACTIONS: Record<number, string> = { 250: '¼', 500: '½', 750: '¾' };
/** 1000 → "1", 500 → "½", 1500 → "1½", 350 → "0,35". */
export function formatQty(qty: Milli, locale: string): string {
  const neg = qty < 0;
  const abs = Math.abs(qty);
  const whole = Math.trunc(abs / 1000);
  const rest = abs % 1000;
  const frac = FRACTIONS[rest];
  const body = rest === 0 ? String(whole)
    : frac ? `${whole || ''}${frac}`
    : nf(`q:${locale}`, () => new Intl.NumberFormat(locale, { maximumFractionDigits: 3 })).format(abs / 1000);
  return neg ? `−${body}` : body;
}

/** Kullanıcının yazdığı "1.234,50" veya "1234.5" metnini kuruşa çevirir; anlaşılmazsa null. */
export function parseMoney(text: string, currency = 'TRY'): Minor | null {
  const digits = currencyDigits(currency);
  let s = text.trim().replace(/[^\d.,-]/g, '');
  if (!s || !/\d/.test(s)) return null;
  const neg = s.startsWith('-');
  s = s.replace(/-/g, '');
  const lastSep = Math.max(s.lastIndexOf(','), s.lastIndexOf('.'));
  let whole = s;
  let frac = '';
  if (lastSep >= 0) {
    const tail = s.slice(lastSep + 1);
    const sep = s[lastSep] ?? '';
    const count = s.split(sep).length - 1;
    const mixed = s.includes(',') && s.includes('.');
    // "1.234" binlik ayırıcıdır; "12.5" ve "1.234,50" ondalıktır.
    if (mixed ? count === 1 : count === 1 && tail.length <= digits) {
      whole = s.slice(0, lastSep);
      frac = tail;
    }
  }
  whole = whole.replace(/[.,]/g, '');
  if (frac.length > digits) return null;
  const v = Number(whole || '0') * 10 ** digits + Number(frac.padEnd(digits, '0') || '0');
  return Number.isSafeInteger(v) ? (neg ? -v : v) : null;
}
