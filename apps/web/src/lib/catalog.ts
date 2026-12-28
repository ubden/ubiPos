import type { CatalogView, LineModifier, ModifierGroupView, PortionView, ProductView } from '@ubipos/contracts';
import { clockAt, type OrderType, priceFor, promoFor, promoPrice } from '@ubipos/core';
import { useQuery } from '@tanstack/react-query';
import { useMemo } from 'react';
import { useNow } from './hooks.ts';
import { useSession } from './session.ts';
import { api } from './api.ts';

export const catalogQuery = { queryKey: ['catalog'], queryFn: () => api.get<CatalogView>('/catalog'), staleTime: 5 * 60_000 };
/** Fiyatlar o anki saatli indirimle gelir; ekranların ayrıca hesap yapması gerekmez. */
export function useCatalog(): CatalogView | undefined {
  const { data } = useQuery(catalogQuery);
  const { venue } = useSession();
  const now = useNow(20_000);
  // Kimin indirimde olduğu değişmedikçe katalog aynı nesne kalır.
  const off = data?.promos.length ? data.categories.map((c) => promoFor(data.promos, c.id, clockAt(now, venue.timeZone))).join() : '';
  return useMemo(() => {
    if (!data || !/[1-9]/.test(off)) return data;
    const bp = new Map(data.categories.map((c, i) => [c.id, Number(off.split(',')[i])]));
    const cut = <T extends number | null>(v: T, by: number): T => (v === null ? v : promoPrice(v, by)) as T;
    return {
      ...data,
      products: data.products.map((p) => {
        const by = p.openPrice ? 0 : (bp.get(p.categoryId) ?? 0);
        return by ? { ...p, portions: p.portions.map((x) => ({ ...x, price: cut(x.price, by), takeawayPrice: cut(x.takeawayPrice, by), deliveryPrice: cut(x.deliveryPrice, by) })) } : p;
      }),
    };
  }, [data, off]);
}

export interface GridPage { id: string; name: string; color: string; tiles: { product: ProductView; color: string; wide: boolean }[] }
/** Düğme düzeni tanımlıysa o, değilse kategoriler kullanılır. İlk sayfa çok satanlardır. */
export function usePages(catalog: CatalogView | undefined, surface: 'pos' | 'waiter', topName: string): GridPage[] {
  return useMemo(() => {
    if (!catalog) return [];
    const products = new Map(catalog.products.map((p) => [p.id, p]));
    const colors = new Map(catalog.categories.map((c) => [c.id, c.color]));
    const tile = (p: ProductView, color?: string, wide = false) => ({ product: p, color: color ?? p.color ?? colors.get(p.categoryId) ?? '#566876', wide });
    const layout = catalog.layouts[surface].length ? catalog.layouts[surface] : catalog.layouts.pos;
    const pages: GridPage[] = layout.length
      ? layout.map((l) => {
          const fixed = l.tiles.flatMap((x) => {
            const p = products.get(x.productId);
            return p ? [tile(p, x.color, x.wide)] : [];
          });
          const have = new Set(fixed.map((x) => x.product.id));
          const rest = l.categoryId ? catalog.products.filter((p) => p.categoryId === l.categoryId && !have.has(p.id)).map((p) => tile(p)) : [];
          return { id: l.id, name: l.name, color: l.color, tiles: [...fixed, ...rest] };
        })
      : catalog.categories.map((c) => ({ id: c.id, name: c.name, color: c.color, tiles: catalog.products.filter((p) => p.categoryId === c.id).map((p) => tile(p)) }));
    const top = catalog.topProductIds.flatMap((id) => products.get(id) ?? []);
    return [...(top.length >= 6 ? [{ id: 'top', name: topName, color: '#f2a30f', tiles: top.slice(0, 24).map((p) => tile(p)) }] : []), ...pages.filter((p) => p.tiles.length)];
  }, [catalog, surface, topName]);
}

/** "cay" yazınca "Çay" bulunur. */
export const fold = (s: string): string => s.toLocaleLowerCase('tr').replaceAll('ı', 'i').replaceAll('ß', 'ss').normalize('NFD').replace(/\p{M}/gu, '');
export function searchProducts(catalog: CatalogView, q: string): ProductView[] {
  const words = fold(q).split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const exact = catalog.products.filter((p) => p.barcode && p.barcode === q.trim());
  if (exact.length) return exact;
  return catalog.products.map((p) => ({ p, n: fold(`${p.name} ${p.shortName ?? ''}`) })).filter(({ n }) => words.every((w) => n.includes(w)))
    .sort((a, b) => Number(b.n.startsWith(words[0] as string)) - Number(a.n.startsWith(words[0] as string))).slice(0, 60).map(({ p }) => p);
}

export const defaultPortion = (p: ProductView): PortionView => (p.portions.find((x) => x.isDefault) ?? p.portions[0]) as PortionView;
export const groupsOf = (p: ProductView, c: CatalogView): ModifierGroupView[] => p.modifierGroupIds.flatMap((id) => c.modifierGroups.find((g) => g.id === id) ?? []);
export function defaultModifiers(groups: ModifierGroupView[]): LineModifier[] {
  return groups.flatMap((g) => g.modifiers.filter((m) => m.isDefault).slice(0, g.max).map((m) => ({ id: m.id, groupId: g.id, name: m.name, price: m.price, qty: 1 })));
}
/** Tek dokunuşla eklenemeyen ürün: zorunlu seçimi veya serbest fiyatı var. */
export function needsChoice(p: ProductView, c: CatalogView): boolean {
  return p.openPrice || groupsOf(p, c).some((g) => g.modifiers.filter((m) => m.isDefault).length < g.min);
}
/** Listede görünen fiyat: birden çok porsiyonda en düşüğü. */
export const priceOf = (p: ProductView, type: OrderType): { price: number; from: boolean } => {
  const prices = p.portions.map((x) => priceFor(x, type));
  const price = priceFor(defaultPortion(p), type);
  return { price, from: new Set(prices).size > 1 };
};
