import { type BasisPoints, type Milli, type Minor, mulDiv } from './money.ts';

/** Stok miktarı temel birimin binde biridir: 1 g = 1000, 1 kg = 1.000.000, 1 adet = 1000. */
export const STOCK_UNITS = ['g', 'ml', 'pcs'] as const;
export type StockUnit = (typeof STOCK_UNITS)[number];
export const MAX_WASTE_BP: BasisPoints = 9000;

/**
 * Satışın depodan düşürdüğü miktar. Kayıp, malzemenin çöpe giden payıdır: %20 kayıpla 100 g net için depodan 125 g çıkar.
 * `units` satılan adet, `factor` porsiyon çarpanıdır. Yuvarlama yalnız sonda, bir kez yapılır.
 */
export function recipeUse(qty: Milli, wasteBp: BasisPoints, units: Milli = 1000, factor: Milli = 1000): Milli {
  const n = BigInt(qty) * BigInt(units) * BigInt(factor) * 10_000n;
  const d = 1_000_000n * BigInt(10_000 - Math.min(MAX_WASTE_BP, Math.max(0, wasteBp)));
  return Number((n * 2n + d) / (d * 2n));
}
/** Miktarın son alış maliyetiyle değeri. Maliyet 1000 temel birim (1 kg, 1 L, 1000 adet) içindir. */
export const stockCost = (qty: Milli, costPerThousand: Minor): Minor => mulDiv(qty, costPerThousand, 1_000_000);
/** Alış tutarından 1000 temel birimin maliyeti. */
export const costPerThousandOf = (amount: Minor, qty: Milli): Minor => mulDiv(amount, 1_000_000, qty);
/** Kritik seviyenin altına inen malzeme azalmıştır; seviye girilmemişse yalnız eksiye düşen. */
export const isLow = (total: Milli, minLevel: Milli): boolean => total < minLevel;
/** Vergisiz satış fiyatından kalan kârın oranı; fiyat yoksa hesaplanmaz. */
export const marginBp = (net: Minor, cost: Minor): BasisPoints | null => (net > 0 ? mulDiv(net - cost, 10_000, net) : null);

export interface Scale {
  key: string;
  /** Bu ölçünün bir tanesi kaç binde bir temel birimdir. */
  size: Milli;
  /** Yazarken kabul edilen adlar. */
  names: readonly string[];
}
const PCS: Scale = { key: 'pcs', size: 1000, names: ['adet', 'ad', 'tane', 'pcs', 'pc', 'piece', 'pieces', 'stk', 'st', 'stück'] };
const KG: Scale = { key: 'kg', size: 1_000_000, names: ['kg', 'kilo', 'kilogram', 'kilogramm'] };
const L: Scale = { key: 'l', size: 1_000_000, names: ['l', 'lt', 'litre', 'liter'] };
export const SCALES: Record<StockUnit, readonly Scale[]> = {
  g: [{ key: 'g', size: 1000, names: ['g', 'gr', 'gram', 'gramm'] }, KG],
  ml: [{ key: 'ml', size: 1000, names: ['ml', 'cc', 'mililitre', 'milliliter'] }, { key: 'cl', size: 10_000, names: ['cl', 'santilitre', 'zentiliter'] }, L],
  pcs: [PCS],
};
/** Fiyatın söylendiği ölçü: kilo, litre veya adet. */
export const PRICE_SCALE: Record<StockUnit, Scale> = { g: KG, ml: L, pcs: PCS };

const lower = (s: string) => s.trim().replace(/\.$/, '').toLowerCase().replaceAll('ı', 'i').replaceAll('\u0307', '');
const decimalMark = (locale: string) => new Intl.NumberFormat(locale).formatToParts(1.5).find((p) => p.type === 'decimal')?.value ?? '.';

/** "1.500" Türkçede bin beş yüz, "1.5" ise bir buçuktur; tek ayırıcıdan sonra üç hane varsa dile bakılır. */
function digits(text: string, locale: string): { n: bigint; scale: bigint } | null {
  const s = text.replace(/[\s'’]/g, '');
  if (!/^\d*(?:[.,]\d+)*[.,]?$/.test(s) || !/\d/.test(s)) return null;
  const marks = s.replace(/\d/g, '');
  const last = Math.max(s.lastIndexOf(','), s.lastIndexOf('.'));
  let whole = s;
  let frac = '';
  if (marks) {
    const mark = s[last] as string;
    const mixed = marks.includes(',') && marks.includes('.');
    const head = s.slice(0, last);
    const tail = s.slice(last + 1);
    const once = marks.split(mark).length === 2;
    if (mixed ? !once : !once && s.split(mark).slice(1).some((x) => x.length !== 3)) return null;
    const grouping = mixed ? false : !once || (tail.length === 3 && mark !== decimalMark(locale) && /^[1-9]\d{0,2}$/.test(head));
    if (!grouping) {
      whole = head;
      frac = tail;
    }
  }
  if (frac.length > 6) return null;
  return { n: BigInt(`${whole.replace(/[.,]/g, '') || '0'}${frac}`), scale: 10n ** BigInt(frac.length) };
}
/** "1,5 kg", "1500 g", "2 kasa" veya yalnız sayı; birim yazılmamışsa `fallback` geçerlidir. Anlaşılmazsa null. */
export function parseMeasure(text: string, scales: readonly Scale[], fallback: Scale, locale: string): { qty: Milli; scale: Scale } | null {
  const m = /^([\d.,\s'’]*)(.*)$/s.exec(text.trim());
  const number = m && digits(m[1] ?? '', locale);
  if (!number) return null;
  const unit = lower(m[2] ?? '');
  const scale = unit ? scales.find((s) => s.names.some((n) => lower(n) === unit)) : fallback;
  if (!scale) return null;
  const qty = Number((number.n * BigInt(scale.size) * 2n + number.scale) / (number.scale * 2n));
  return Number.isSafeInteger(qty) ? { qty, scale } : null;
}
const formats = new Map<string, Intl.NumberFormat>();
/**
 * Miktarı verilen ölçüde yazar; ölçü verilmezse okunur olanı seçilir (1500 g → 1,5 kg).
 * Okunur yazımda "421,053 g" dört yüz bin sanılmasın diye büyük sayının küsuratı atılır; giriş alanında hepsi görünür.
 */
export function formatMeasure(qty: Milli, unit: StockUnit, locale: string, scale?: Scale, grouping = true): { text: string; key: string } {
  const all = SCALES[unit];
  const big = PRICE_SCALE[unit];
  const s = scale ?? (qty === 0 || Math.abs(qty) >= big.size ? big : (all[0] as Scale));
  const digits = scale || s !== all[0] ? 3 : Math.abs(qty) >= 100 * s.size ? 0 : Math.abs(qty) >= s.size ? 1 : 3;
  const key = `${locale}:${grouping}:${digits}`;
  let f = formats.get(key);
  if (!f) formats.set(key, (f = new Intl.NumberFormat(locale, { maximumFractionDigits: digits, useGrouping: grouping })));
  const text = f.format(Math.abs(qty) / s.size);
  return { text: qty < 0 && /[1-9]/.test(text) ? `−${text}` : text, key: s.key };
}
