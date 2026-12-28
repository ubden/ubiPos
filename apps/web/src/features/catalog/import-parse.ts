import type { CatalogView } from '@ubipos/contracts';
import { currencyDigits, parseMoney, TAX_CLASSES, type TaxClass } from '@ubipos/core';
import { defaultPortion, fold } from '../../lib/catalog.ts';

/** Menü dosyasını okuma: CSV veya Excel → satırlar → sütun eşleme → denetlenmiş ürünler. */
export type Cell = string | number | boolean | Date | null | undefined;
export type Rows = string[][];
export const FIELDS = ['category', 'name', 'portion', 'price', 'description', 'tax'] as const;
export type ImportField = (typeof FIELDS)[number];
/** Alanın dosyadaki sütun numarası; eşlenmeyen alan yoktur. */
export type Mapping = Partial<Record<ImportField, number>>;

/** Excel'in Türkçe kaydettiği eski CSV'ler Windows-1254'tür; bozuk UTF-8 bunu ele verir. */
export function decodeText(bytes: Uint8Array): string {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes);
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be').decode(bytes);
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder('windows-1254').decode(bytes);
  }
}

function split(text: string, sep: string, limit = Number.POSITIVE_INFINITY): Rows {
  const rows: Rows = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  const endRow = () => {
    row.push(cell);
    rows.push(row);
    row = [];
    cell = '';
  };
  for (let i = 0; i < text.length && rows.length < limit; i++) {
    const c = text[i] as string;
    if (quoted) {
      if (c !== '"') cell += c;
      else if (text[i + 1] === '"') {
        cell += '"';
        i++;
      } else quoted = false;
    } else if (c === '"' && cell.trim() === '') {
      quoted = true;
      cell = '';
    } else if (c === sep) {
      row.push(cell);
      cell = '';
    } else if (c === '\n') endRow();
    else if (c !== '\r') cell += c;
  }
  if (rows.length < limit && (cell || row.length)) endRow();
  return rows;
}
export function parseCsv(input: string): Rows {
  let text = input.replace(/^\uFEFF/, '');
  const hint = /^sep=(.)\r?\n/i.exec(text);
  if (hint) return split(text.slice(hint[0].length), hint[1] as string);
  if (!text.includes('\n')) text = text.replaceAll('\r', '\n');
  // En çok satırda aynı sayıda sütun veren ayırıcı kazanır; "12,50" yazan dosyada virgül yanıltmaz.
  let best = { sep: ';', score: 0 };
  for (const sep of [';', '\t', ',', '|']) {
    const widths = split(text, sep, 30).filter((r) => r.some((c) => c.trim())).map((r) => r.length);
    const counts = Map.groupBy(widths.filter((w) => w > 1), (w) => w);
    const score = Math.max(0, ...[...counts].map(([w, l]) => l.length * 10 + w));
    if (score > best.score) best = { sep, score };
  }
  return split(text, best.sep);
}
/** Excel hücreleri: sayı biçimlenmeden gelir; 45.5 "45.50" olur ki kuruşa hatasız çevrilsin. */
export function cellsToRows(data: readonly (readonly Cell[])[]): Rows {
  return data.map((r) => r.map((c) => (c === null || c === undefined ? '' : typeof c === 'number' ? (Number.isInteger(c) ? String(c) : c.toFixed(2)) : c instanceof Date ? c.toISOString().slice(0, 10) : String(c))));
}
export const tidyRows = (rows: Rows): Rows => rows.map((r) => r.map((c) => c.replace(/\s+/g, ' ').trim()));

const HEADERS: Record<ImportField, string[]> = {
  category: ['kategori', 'kategori adi', 'grup', 'urun grubu', 'bolum', 'category', 'group', 'section', 'department', 'kategorie', 'warengruppe', 'gruppe', 'rubrik'],
  name: ['urun', 'urun adi', 'ad', 'adi', 'isim', 'stok adi', 'malzeme', 'yemek', 'name', 'item', 'item name', 'product', 'product name', 'title', 'dish', 'artikel', 'artikelname', 'produkt', 'produktname', 'bezeichnung', 'gericht', 'speise'],
  portion: ['porsiyon', 'porsiyon adi', 'boy', 'olcu', 'birim', 'portion', 'size', 'variant', 'unit', 'grosse', 'variante', 'einheit', 'portionsgrosse'],
  price: ['fiyat', 'satis fiyati', 'fiyati', 'tutar', 'birim fiyat', 'price', 'sale price', 'unit price', 'amount', 'preis', 'verkaufspreis', 'vk', 'einzelpreis', 'bruttopreis'],
  description: ['aciklama', 'icerik', 'icindekiler', 'detay', 'description', 'details', 'ingredients', 'beschreibung', 'zutaten', 'info'],
  tax: ['vergi', 'vergi sinifi', 'kdv', 'kdv sinifi', 'tax', 'tax class', 'vat', 'steuer', 'steuerklasse', 'mwst', 'ust'],
};
const plain = (s: string) => fold(s).replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
/** "Fiyat (TL)" ve "KDV dahil fiyat" da fiyat sütunudur. */
function fieldOf(header: string): { field: ImportField; exact: boolean } | null {
  const h = plain(header);
  if (!h || h.length > 40) return null;
  const all = FIELDS.flatMap((field) => HEADERS[field].map((name) => ({ field, name })));
  const exact = all.find((x) => x.name === h);
  if (exact) return { field: exact.field, exact: true };
  const part = all.filter((x) => x.name.length > 2 && ` ${h} `.includes(` ${x.name}${x.name.length > 3 ? '' : ' '}`)).sort((a, b) => b.name.length - a.name.length);
  // "Ürün kategorisi" ürün değil kategoridir: özel anlamlı sütunlar "ad" sütunundan önce gelir.
  const hit = part.find((x) => x.field === 'price') ?? part.find((x) => x.field !== 'name' && x.field !== 'tax') ?? part[0];
  return hit ? { field: hit.field, exact: false } : null;
}

/** Düz sayı (1250,5) veya üçer üçer ayrılmış (1.250,50). */
const NUMBER = /^(?:\d+(?:[.,]\d{1,2})?|\d{1,3}([.,\s'])\d{3}(?:\1\d{3})*(?:(?!\1)[.,]\d{1,2})?)$/;
/** "₺1.250,00", "45,5 TL", "12.50 €" → kuruş. İki fiyat yazan hücre ("120/140") anlaşılmaz sayılır. */
export function parsePrice(text: string, currency: string): number | null {
  const s = text.replace(/₺|€|\$|£|\b(?:TL|TRY|EUR|EURO|USD|GBP)\b/gi, '').trim().replace(/[,.]-+$/, '').replace(/([.,]\d\d)00+$/, '$1');
  if (!NUMBER.test(s)) return null;
  const v = parseMoney(s, currency);
  return v !== null && v >= 0 && v <= 100_000_000 ? v : null;
}

/** Başlık satırını ve sütunları bulur; başlık yoksa içeriğe bakar. */
export function guessMapping(rows: Rows, currency: string): { header: number; mapping: Mapping } {
  let best: { header: number; mapping: Mapping; score: number } = { header: -1, mapping: {}, score: 0 };
  rows.slice(0, 15).forEach((r, header) => {
    const found = r.map((c, i) => ({ i, hit: fieldOf(c) })).filter((x) => x.hit).sort((a, b) => Number(b.hit?.exact) - Number(a.hit?.exact) || a.i - b.i);
    const mapping: Mapping = {};
    for (const { i, hit } of found) if (hit && mapping[hit.field] === undefined) mapping[hit.field] = i;
    const score = Object.keys(mapping).length;
    if (score > best.score && score >= 2) best = { header, mapping, score };
  });
  if (best.header >= 0) return { header: best.header, mapping: best.mapping };

  const width = Math.max(0, ...rows.map((r) => r.length));
  const cols = Array.from({ length: width }, (_, i) => {
    const cells = rows.map((r) => r[i] ?? '').filter(Boolean);
    const prices = cells.filter((c) => parsePrice(c, currency) !== null).length;
    return { i, filled: cells.length, price: cells.length > 0 && prices / cells.length > 0.6, distinct: new Set(cells).size };
  }).filter((c) => c.filled > 0);
  const price = cols.filter((c) => c.price).at(-1);
  const texts = cols.filter((c) => !c.price);
  // Adlar birbirinden farklıdır, kategori tekrar eder.
  const name = [...texts].sort((a, b) => b.distinct - a.distinct || a.i - b.i)[0];
  const category = texts.find((c) => name && c.i < name.i);
  return { header: -1, mapping: { ...(category ? { category: category.i } : {}), ...(name ? { name: name.i } : {}), ...(price ? { price: price.i } : {}) } };
}

const TAX_WORDS: [RegExp, TaxClass][] = [
  [/alkolsuz|alcohol free|non alcohol|alkoholfrei/, 'soft_drink'],
  [/alkol|alcohol|alkohol|\bbira|\bbeer|\bbier|sarap|\bwine|\bwein|\braki|viski|whisk|votka|vodka|kokteyl|cocktail|likor|likör|spirit|spirituosen|sekt/, 'alcohol'],
  [/icecek|mesrubat|kahve|\bcay|drink|beverage|coffee|\btea|getrank|kaffee|\btee|saft|juice|smoothie|limonata|limonade|soda/, 'soft_drink'],
  [/yiyecek|yemek|gida|food|speise|essen/, 'food'],
  [/muaf|istisna|exempt|steuerfrei|befreit/, 'exempt'],
  [/standart|standard|diger|genel|other|sonstige/, 'standard'],
];
export function taxFromText(text: string): TaxClass | null {
  const s = plain(text);
  if ((TAX_CLASSES as readonly string[]).includes(text.trim())) return text.trim() as TaxClass;
  return s ? (TAX_WORDS.find(([re]) => re.test(s))?.[1] ?? null) : null;
}

export type RowError = 'noName' | 'noPrice' | 'badPrice' | 'noCategory' | 'tooLong';
/** Eklenir, fiyatı değişir, aynısı zaten var. */
export type RowState = 'new' | 'price' | 'same';
export interface ImportRow {
  line: number; category: string; name: string; portion: string; price: number; priceText: string; description: string;
  taxClass: TaxClass | null; error: RowError | null; state: RowState; oldPrice: number | null;
}
export function readRows(rows: Rows, header: number, mapping: Mapping, currency: string, fallbackCategory = ''): ImportRow[] {
  const at = (r: string[], f: ImportField) => (mapping[f] === undefined ? '' : (r[mapping[f] as number] ?? ''));
  let category = fallbackCategory.trim();
  const out: ImportRow[] = [];
  rows.forEach((r, i) => {
    if (i <= header || !r.some(Boolean)) return;
    const own = at(r, 'category');
    const name = at(r, 'name');
    const priceText = at(r, 'price');
    // Basılı listelerde kategori kendi satırında durur ("ÇORBALAR"); altındaki ürünler ona aittir.
    if (mapping.category === undefined && name && !priceText && r.filter(Boolean).length === 1) {
      category = name;
      return;
    }
    // Birleştirilmiş hücrede kategori yalnız ilk satırda yazar.
    if (own) category = own;
    if (own && !name && !priceText) return;
    const price = priceText ? parsePrice(priceText, currency) : null;
    const portion = at(r, 'portion');
    const description = at(r, 'description');
    const error: RowError | null = !name ? 'noName' : !category ? 'noCategory' : !priceText ? 'noPrice' : price === null ? 'badPrice' : name.length > 120 || category.length > 120 || portion.length > 60 || description.length > 2000 ? 'tooLong' : null;
    out.push({ line: i + 1, category, name, portion, price: price ?? 0, priceText, description, taxClass: taxFromText(at(r, 'tax')), error, state: 'new', oldPrice: null });
  });
  return out;
}

const key = (s: string) => s.trim().toLocaleLowerCase('tr').replaceAll('ı', 'i');
/** Sunucudaki kuralla aynı: aynı kategorideki aynı ad ve porsiyon güncellenir. */
export function compare(rows: ImportRow[], c: Pick<CatalogView, 'categories' | 'products'>): ImportRow[] {
  const cats = new Map(c.categories.map((x) => [key(x.name), x.id]));
  const products = new Map(c.products.map((p) => [`${p.categoryId}|${key(p.name)}`, p]));
  return rows.map((r) => {
    const p = products.get(`${cats.get(key(r.category))}|${key(r.name)}`);
    const portion = p ? (p.portions.find((x) => key(x.name) === key(r.portion || '1')) ?? (r.portion ? undefined : defaultPortion(p))) : undefined;
    return portion ? { ...r, state: portion.price === r.price ? 'same' : 'price', oldPrice: portion.price } : { ...r, state: 'new', oldPrice: null };
  });
}

/** Virgül ondalık olan dillerde Excel ayırıcı olarak noktalı virgül bekler. */
export function toCsv(rows: readonly (readonly string[])[], locale: string): string {
  const sep = (1.5).toLocaleString(locale).includes(',') ? ';' : ',';
  // =, +, -, @ ile başlayan metni Excel formül sanıp çalıştırır.
  const cell = (v: string) => {
    const s = /^[=+@\t]|^-(?!\d)/.test(v) ? `'${v}` : v;
    return /["\n\r;,\t]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
  };
  return `\uFEFF${rows.map((r) => r.map(cell).join(sep)).join('\r\n')}\r\n`;
}
/** Dışa aktarılan dosya aynen geri alınabilir. */
export function catalogRows(c: CatalogView, money: (v: number) => string, taxName: (t: TaxClass) => string): string[][] {
  return c.categories.flatMap((cat) => c.products.filter((p) => p.categoryId === cat.id).flatMap((p) => p.portions.map((x) => [cat.name, p.name, p.portions.length > 1 ? x.name : '', money(x.price), p.description, taxName(p.taxClass)])));
}
/** Dışa aktarmada binlik ayırıcı yazılmaz: 1250,00 */
export const csvMoney = (v: number, currency: string, locale: string): string => {
  const d = currencyDigits(currency);
  return new Intl.NumberFormat(locale, { useGrouping: false, minimumFractionDigits: d, maximumFractionDigits: d }).format(v / 10 ** d);
};
