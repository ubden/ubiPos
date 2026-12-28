import type { CatalogView, LayoutPage } from '@ubipos/contracts';
import { describe, expect, it } from 'vitest';
import { pagesFromCategories, placeTile, removeTile, setTile, shownTiles } from '../src/features/catalog/layout-model.ts';

const c = {
  categories: [{ id: 'k1', name: 'Çorba', color: '#111111' }, { id: 'k2', name: 'Boş', color: '#222222' }],
  products: ['a', 'b', 'x', 'd'].map((id) => ({ id, categoryId: id === 'x' ? 'k3' : 'k1' })),
} as unknown as CatalogView;
const page = (tiles: string[], categoryId?: string): LayoutPage => ({ id: 's', name: 'S', color: '#111111', tiles: tiles.map((productId) => ({ productId })), ...(categoryId ? { categoryId } : {}) });
const ids = (p: LayoutPage) => shownTiles(p, c).map((t) => t.productId);

describe('düğme yerleşimi', () => {
  it('arşivlenen ürün düşer, bağlı kategorinin ürünleri sona eklenir', () => {
    expect(ids(page(['x', 'silinen', 'b']))).toEqual(['x', 'b']);
    expect(ids(page(['b'], 'k1'))).toEqual(['b', 'a', 'd']);
  });
  it('taşır, ekler; sınır dışı sıra sona gider', () => {
    expect(ids(placeTile(page(['a', 'b', 'd']), c, 'a', 1))).toEqual(['b', 'a', 'd']);
    expect(ids(placeTile(page(['a', 'b', 'd']), c, 'd', 0))).toEqual(['d', 'a', 'b']);
    expect(ids(placeTile(page(['a']), c, 'x', Number.POSITIVE_INFINITY))).toEqual(['a', 'x']);
    expect(placeTile(page([], 'k1'), c, 'd', 0)).toMatchObject({ categoryId: 'k1', tiles: [{ productId: 'd' }, { productId: 'a' }, { productId: 'b' }] });
  });
  it('bağlı kategorinin ürünü çıkarılınca bağ kalkar, sonradan eklenen ürününki kalkmaz', () => {
    const own = removeTile(page([], 'k1'), c, 'b');
    expect(own.categoryId).toBeUndefined();
    expect(ids(own)).toEqual(['a', 'd']);
    const other = removeTile(page(['x'], 'k1'), c, 'x');
    expect(other.categoryId).toBe('k1');
    expect(ids(other)).toEqual(['a', 'b', 'd']);
  });
  it('renk ve genişlik yazılır, varsayılana dönünce alan kalmaz', () => {
    const p = setTile(page(['a', 'b']), c, 'a', { color: '#abcdef', wide: true });
    expect(p.tiles[0]).toEqual({ productId: 'a', color: '#abcdef', wide: true });
    expect(setTile(setTile(p, c, 'a', { color: null }), c, 'a', { wide: false }).tiles[0]).toEqual({ productId: 'a' });
  });
  it('boş kategori sayfa olmaz', () => {
    expect(pagesFromCategories(c).map((p) => [p.name, p.categoryId])).toEqual([['Çorba', 'k1']]);
  });
});
