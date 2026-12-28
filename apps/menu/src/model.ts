import type { GuestGroup, GuestMenu, GuestProduct, GuestTable } from '@ubipos/contracts';
import { currencyDigits, formatMoney, newId } from '@ubipos/core';
import { createContext, useContext } from 'react';
import type { T } from './i18n.ts';
import { languageOf, read, write } from './i18n.ts';
import type { GuestTheme } from './themes.ts';

export interface CartLine { key: string; productId: string; portionId: string; modifierIds: string[]; note: string; qty: number }
export type SheetId = { kind: 'product'; id: string; line?: CartLine } | { kind: 'cart' | 'orders' | 'filter' | 'info' | 'categories' };
export interface Filters { query: string; avoid: string[]; tags: string[] }

export interface Model {
  menu: GuestMenu; theme: GuestTheme; lang: string; t: T; money: (v: number) => string;
  table: GuestTable | null; canOrder: boolean;
  cart: CartLine[]; setCart: (next: CartLine[]) => void; inCart: (productId: string) => number;
  open: (s: SheetId) => void; close: () => void; say: (text: string) => void;
}
export const ModelContext = createContext<Model | null>(null);
export const useModel = (): Model => useContext(ModelContext) as Model;

export function moneyFormat(currency: string, lang: string): (v: number) => string {
  const { locale } = languageOf(lang);
  const unit = 10 ** currencyDigits(currency);
  return (v) => (v % unit === 0 ? formatMoney(v, currency, locale).replace(/[.,]00(?=\D*$)/, '') : formatMoney(v, currency, locale));
}
/** "cay" yazınca "Çay" bulunur. */
export const fold = (s: string): string => s.toLocaleLowerCase('tr').replaceAll('ı', 'i').replaceAll('ß', 'ss').normalize('NFD').replace(/\p{M}/gu, '');

export const productOf = (m: GuestMenu, id: string): GuestProduct | undefined => {
  for (const c of m.categories) for (const p of c.products) if (p.id === id) return p;
  return undefined;
};
export const groupsOf = (m: GuestMenu, p: GuestProduct): GuestGroup[] => p.groups.flatMap((id) => m.groups.find((g) => g.id === id) ?? []);
export const defaultPortion = (p: GuestProduct) => p.portions.find((x) => x.isDefault) ?? p.portions[0];
export const defaultOptions = (groups: GuestGroup[]): string[] => groups.flatMap((g) => g.options.filter((o) => o.isDefault).slice(0, g.max).map((o) => o.id));
/** Zorunlu seçimi varsayılanla dolmayan veya birden çok porsiyonu olan ürün önce sorulur. */
export const needsChoice = (m: GuestMenu, p: GuestProduct) => p.portions.length > 1 || groupsOf(m, p).some((g) => g.options.filter((o) => o.isDefault).length < g.min);

/** Satırın altında görünen seçimler: porsiyon (birden çoksa), seçenekler, not. */
export function lineDetails(m: GuestMenu, l: CartLine): string {
  const p = productOf(m, l.productId);
  if (!p) return l.note;
  const options = groupsOf(m, p).flatMap((g) => g.options).filter((o) => l.modifierIds.includes(o.id)).map((o) => o.name);
  return [p.portions.length > 1 ? p.portions.find((x) => x.id === l.portionId)?.name : '', ...options, l.note].filter(Boolean).join(', ');
}
export function linePrice(m: GuestMenu, l: Pick<CartLine, 'productId' | 'portionId' | 'modifierIds' | 'qty'>): number | null {
  const p = productOf(m, l.productId);
  const base = p?.portions.find((x) => x.id === l.portionId)?.price;
  if (!p || base === null || base === undefined) return null;
  const options = groupsOf(m, p).flatMap((g) => g.options);
  return (base + l.modifierIds.reduce((a, id) => a + (options.find((o) => o.id === id)?.price ?? 0), 0)) * l.qty;
}
/** Menü yenilendiğinde tükenen, kalkan veya porsiyonu değişen satır siparişe gidemez. */
export function lineProblem(m: GuestMenu, l: CartLine): boolean {
  const p = productOf(m, l.productId);
  return !p || p.soldOut || !p.orderable || !p.portions.some((x) => x.id === l.portionId);
}
export const cartTotal = (m: GuestMenu, cart: CartLine[]): number | null => {
  const all = cart.map((l) => linePrice(m, l));
  return all.some((x) => x === null) ? null : all.reduce<number>((a, x) => a + (x ?? 0), 0);
};
export function addToCart(cart: CartLine[], l: Omit<CartLine, 'key'>): CartLine[] {
  const same = cart.find((x) => x.productId === l.productId && x.portionId === l.portionId && x.note === l.note && x.modifierIds.length === l.modifierIds.length && x.modifierIds.every((id) => l.modifierIds.includes(id)));
  return same ? cart.map((x) => (x === same ? { ...x, qty: Math.min(50, x.qty + l.qty) } : x)) : [...cart, { ...l, key: newId() }];
}

const KEEP_MS = 3 * 3_600_000;
/** Sepet masaya bağlıdır; sayfa yenilense de kaybolmaz, ertesi gün eski sepet çıkmaz. */
export function loadCart(token: string): CartLine[] {
  try {
    const s = JSON.parse(read(`qr-cart-${token}`) ?? 'null') as { at: number; lines: CartLine[] } | null;
    return s && Date.now() - s.at < KEEP_MS ? s.lines : [];
  } catch {
    return [];
  }
}
export const saveCart = (token: string, lines: CartLine[]) => write(`qr-cart-${token}`, JSON.stringify({ at: Date.now(), lines }));
