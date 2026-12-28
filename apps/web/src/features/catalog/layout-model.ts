import type { CatalogView, LayoutPage, LayoutTile } from '@ubipos/contracts';
import { newId } from '@ubipos/core';

type Products = Pick<CatalogView, 'products'>;
/** Sayfada gerçekten görünen düğmeler: arşivlenen ürün düşer, bağlı kategorinin yeni ürünleri sona eklenir (satış ekranıyla aynı kural). */
export function shownTiles(page: LayoutPage, c: Products): LayoutTile[] {
  const alive = new Set(c.products.map((p) => p.id));
  const fixed = page.tiles.filter((t) => alive.has(t.productId));
  const have = new Set(fixed.map((t) => t.productId));
  return page.categoryId ? [...fixed, ...c.products.filter((p) => p.categoryId === page.categoryId && !have.has(p.id)).map((p) => ({ productId: p.id }))] : fixed;
}
/** Ürünü verilen sıraya koyar; sayfada varsa taşır, yoksa ekler. */
export function placeTile(page: LayoutPage, c: Products, productId: string, index: number): LayoutPage {
  const tiles = shownTiles(page, c);
  const tile = tiles.find((t) => t.productId === productId) ?? { productId };
  const rest = tiles.filter((t) => t.productId !== productId);
  const at = Math.max(0, Math.min(rest.length, index));
  return { ...page, tiles: [...rest.slice(0, at), tile, ...rest.slice(at)] };
}
/** Bağlı kategorinin ürünü çıkarılınca bağ da kalkar; yoksa ürün hemen geri gelirdi. */
export function removeTile(page: LayoutPage, c: Products, productId: string): LayoutPage {
  const tiles = shownTiles(page, c).filter((t) => t.productId !== productId);
  const { categoryId, ...rest } = page;
  const own = c.products.find((p) => p.id === productId)?.categoryId === categoryId;
  return categoryId && !own ? { ...rest, categoryId, tiles } : { ...rest, tiles };
}
export function setTile(page: LayoutPage, c: Products, productId: string, part: { color?: string | null; wide?: boolean }): LayoutPage {
  return { ...page, tiles: shownTiles(page, c).map((t) => {
    if (t.productId !== productId) return t;
    const { color = t.color, wide = t.wide } = part;
    return { productId, ...(color ? { color } : {}), ...(wide ? { wide } : {}) };
  }) };
}
export const pagesFromCategories = (c: Pick<CatalogView, 'categories' | 'products'>): LayoutPage[] =>
  c.categories.filter((x) => c.products.some((p) => p.categoryId === x.id)).map((x) => ({ id: newId(), name: x.name, color: x.color, categoryId: x.id, tiles: [] }));
export const copyPages = (pages: readonly LayoutPage[]): LayoutPage[] => pages.map((p) => ({ ...p, id: newId() }));
