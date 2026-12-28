import type { ArchivedProductView, CatalogView, FloorView, LayoutPage, ProductInput } from '@ubipos/contracts';
import { adjustPrice, newId } from '@ubipos/core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type Harness, harness } from './helpers.ts';

let h: Harness;
beforeAll(async () => {
  h = await harness();
});
afterAll(() => h.close());
const catalog = () => h.owner.get<CatalogView>('/catalog');
const product = (categoryId: string, name: string, price: number, more: Partial<ProductInput> = {}): ProductInput => ({ categoryId, name, taxClass: 'food', portions: [{ id: newId(), name: '1 porsiyon', price, isDefault: true }], ...more });
async function add(name: string, price: number, more: Partial<ProductInput> = {}) {
  const id = newId();
  await h.owner.put(`/products/${id}`, product((await catalog()).categories[0]!.id, name, price, more));
  return id;
}

describe('fiyat', () => {
  it('yüzde ve yuvarlama tam sayıyla hesaplanır', () => {
    expect([adjustPrice(4000, 1200, 500), adjustPrice(4000, 1200), adjustPrice(3333, 1000), adjustPrice(1005, 1000, 50), adjustPrice(200, -9000, 500)]).toEqual([4500, 4480, 3666, 1100, 0]);
  });
  it('toplu değişiklik yalnız seçilen ürünlere uygulanır ve geri yazılabilir', async () => {
    const a = await add('Toplu A', 10_000, { portions: [{ id: newId(), name: 'Tek', price: 10_000, takeawayPrice: 9000, isDefault: true }] });
    const b = await add('Toplu B', 10_000);
    expect(await h.owner.post('/products/bulk-price', { productIds: [a], bp: 1500, roundTo: 500 })).toEqual({ changed: 1 });
    const c = await catalog();
    const pa = c.products.find((p) => p.id === a)!.portions[0]!;
    expect([pa.price, pa.takeawayPrice, pa.deliveryPrice]).toEqual([11_500, 10_500, null]);
    expect(c.products.find((p) => p.id === b)!.portions[0]!.price).toBe(10_000);
    await h.owner.put('/portions/prices', { items: [{ id: pa.id, price: 10_000, takeawayPrice: 9000 }] });
    const back = (await catalog()).products.find((p) => p.id === a)!.portions[0]!;
    expect([back.price, back.takeawayPrice]).toEqual([10_000, 9000]);
    expect((await h.owner.req('POST', '/products/bulk-price', { bp: 100 })).status).toBe(400);
  });
  it('satır içi fiyat yalnız o alanı yazar; bilinmeyen porsiyon hepsini geri alır', async () => {
    const a = await add('Satır', 5000, { portions: [{ id: newId(), name: 'Tek', price: 5000, deliveryPrice: 6000, isDefault: true }] });
    const p = (await catalog()).products.find((x) => x.id === a)!.portions[0]!;
    await h.owner.put('/portions/prices', { items: [{ id: p.id, price: 5500 }] });
    expect((await catalog()).products.find((x) => x.id === a)!.portions[0]).toMatchObject({ price: 5500, deliveryPrice: 6000 });
    expect((await h.owner.req('PUT', '/portions/prices', { items: [{ id: p.id, price: 1 }, { id: 'yok', price: 1 }] })).status).toBe(404);
    expect((await catalog()).products.find((x) => x.id === a)!.portions[0]!.price).toBe(5500);
  });
});

describe('ürün listesi', () => {
  it('toplu taşıma, gizleme ve arşivleme; arşivden kategorisiyle döner', async () => {
    const from = newId();
    await h.owner.put(`/categories/${from}`, { name: 'Geçici', color: '#1746a2' });
    const ids = [newId(), newId()];
    for (const [i, id] of ids.entries()) await h.owner.put(`/products/${id}`, product(from, `Geçici ${i}`, 1000));
    await h.owner.post('/products/bulk', { ids, showOnQr: false });
    expect((await catalog()).products.filter((p) => ids.includes(p.id)).map((p) => p.showOnQr)).toEqual([false, false]);
    expect((await h.owner.req('DELETE', `/categories/${from}`)).body).toMatchObject({ error: 'CATEGORY_NOT_EMPTY', params: { count: 2 } });
    await h.owner.post('/products/bulk', { ids, archived: true });
    await h.owner.del(`/categories/${from}`);
    expect((await h.owner.get<ArchivedProductView[]>('/products/archived')).filter((p) => ids.includes(p.id)).map((p) => [p.categoryName, p.price])).toEqual([['Geçici', 1000], ['Geçici', 1000]]);
    await h.owner.post(`/products/${ids[0]}/restore`);
    const c = await catalog();
    expect(c.categories.some((x) => x.id === from)).toBe(true);
    expect(c.products.filter((p) => ids.includes(p.id)).map((p) => p.id)).toEqual([ids[0]]);
    await h.owner.post('/products/bulk', { ids, archived: false, categoryId: c.categories[0]!.id });
    expect((await catalog()).products.filter((p) => ids.includes(p.id)).map((p) => p.categoryId)).toEqual([c.categories[0]!.id, c.categories[0]!.id]);
  });
  it('garson toplu değişiklik yapamaz', async () => {
    const w = await h.staff('waiter', 'Mehmet', '4321');
    expect((await w.req('POST', '/products/bulk', { ids: ['x'], archived: true })).body).toMatchObject({ error: 'FORBIDDEN', permission: 'catalog.manage' });
    expect((await w.req('GET', '/products/archived')).status).toBe(403);
  });
});

it('seçenek grubunun ürünleri tek seferde yazılır, öbür grupların sırası korunur', async () => {
  const [g1, g2] = [newId(), newId()];
  for (const [id, name] of [[g1, 'Boy'], [g2, 'Sos']] as const) await h.owner.put(`/modifier-groups/${id}`, { name, min: 0, max: 1, modifiers: [{ id: newId(), name: 'Bir' }] });
  const a = await add('Seçenekli A', 1000, { modifierGroupIds: [g1] });
  const b = await add('Seçenekli B', 1000, { modifierGroupIds: [g2] });
  await h.owner.put(`/modifier-groups/${g2}/products`, { productIds: [a] });
  const c = await catalog();
  expect(c.products.find((p) => p.id === a)!.modifierGroupIds).toEqual([g1, g2]);
  expect(c.products.find((p) => p.id === b)!.modifierGroupIds).toEqual([]);
});

it('aktarımda porsiyonlar tek ürün sayılır, büyük-küçük harf farkı yeni kayıt açmaz', async () => {
  const rows = [
    { category: 'Kır pidesi', name: 'ISPANAKLI PİDE', portion: 'Tek', price: 20_000 }, { category: 'KIR PİDESİ', name: 'Ispanaklı Pide', portion: 'Duble', price: 32_000 },
    { category: 'İÇKİ', name: 'Bira', price: 15_000, taxClass: 'alcohol' },
  ];
  expect(await h.owner.post('/catalog/import', { rows })).toEqual({ created: 2, updated: 0 });
  expect(await h.owner.post('/catalog/import', { rows: [{ category: 'içki', name: 'BİRA', price: 16_000, description: '50 cl' }] })).toEqual({ created: 0, updated: 1 });
  const c = await catalog();
  expect(c.categories.filter((x) => x.name.startsWith('K') && /pidesi/i.test(x.name.replaceAll('İ', 'i')))).toHaveLength(1);
  expect(c.products.find((p) => p.name === 'ISPANAKLI PİDE')!.portions.map((p) => [p.name, p.price])).toEqual([['Tek', 20_000], ['Duble', 32_000]]);
  expect(c.products.find((p) => p.name === 'Bira')).toMatchObject({ taxClass: 'alcohol', description: '50 cl', portions: [{ price: 16_000 }] });
});

it('düğme düzeni kasa ve garson için ayrı saklanır', async () => {
  const p = (await catalog()).products[0]!;
  const pages: LayoutPage[] = [{ id: newId(), name: 'Hızlı', color: '#1746a2', tiles: [{ productId: p.id, wide: true, color: '#b23a2e' }] }];
  await h.owner.put('/layouts/pos', { pages });
  expect((await catalog()).layouts).toEqual({ pos: pages, waiter: [] });
  await h.owner.put('/layouts/pos', { pages: [] });
  expect((await catalog()).layouts.pos).toEqual([]);
});

describe('masa planı', () => {
  it('hata hangi masada olduğunu söyler; silinen bölge aynı masalarla geri gelir', async () => {
    const f = await h.owner.get<FloorView>('/floor');
    const area = f.areas[1]!;
    const mine = f.tables.filter((t) => t.areaId === area.id).map(({ id, name, seats, shape, x, y, w, h: hh, rotation }) => ({ id, name, seats, shape, x, y, w, h: hh, rotation }));
    const plan = { width: area.width, height: area.height, decor: [], tables: mine };
    await h.owner.post('/orders', { id: newId(), type: 'dine_in', tableId: mine[0]!.id, guests: 2 });
    expect((await h.owner.req('PUT', `/areas/${area.id}/plan`, { ...plan, tables: mine.slice(1) })).body).toMatchObject({ error: 'TABLE_HAS_ORDER', params: { tableId: mine[0]!.id } });
    expect((await h.owner.req('PUT', `/areas/${area.id}/plan`, { ...plan, tables: mine.map((t, i) => (i === 2 ? { ...t, name: mine[1]!.name } : t)) })).body).toMatchObject({ error: 'TABLE_NAME_TWICE', params: { tableId: mine[2]!.id } });

    const extra = newId();
    await h.owner.put(`/areas/${extra}`, { name: 'Teras', color: '#1746a2', sort: 2 });
    const t = { id: newId(), name: 'T1', seats: 2, shape: 'round', x: 64, y: 64, w: 96, h: 96, rotation: 0 };
    await h.owner.put(`/areas/${extra}/plan`, { width: 800, height: 600, tables: [t], decor: [] });
    await h.owner.del(`/areas/${extra}`);
    expect((await h.owner.get<FloorView>('/floor')).tables.some((x) => x.id === t.id)).toBe(false);
    await h.owner.put(`/areas/${extra}`, { name: 'Teras', color: '#1746a2', sort: 2 });
    await h.owner.put(`/areas/${extra}/plan`, { width: 800, height: 600, tables: [t], decor: [] });
    await h.owner.put('/areas-order', { ids: [extra, f.areas[0]!.id, area.id] });
    const g = await h.owner.get<FloorView>('/floor');
    expect(g.areas.map((a) => a.name)).toEqual(['Teras', 'Salon', 'Bahçe']);
    expect(g.tables.find((x) => x.id === t.id)).toMatchObject({ name: 'T1', areaId: extra });
  });
});
