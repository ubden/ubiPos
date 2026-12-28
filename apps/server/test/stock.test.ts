import type { CatalogView, IngredientDetail, OrderView, StockDocumentView, StockView } from '@ubipos/contracts';
import { newId } from '@ubipos/core';
import { eq, inArray, sql } from 'drizzle-orm';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { orderLines } from '../src/modules/orders/schema.ts';
import { ruleRuns } from '../src/modules/rules/schema.ts';
import { stockHooks } from '../src/modules/stock/hooks.ts';
import { stockLevels, stockMovements } from '../src/modules/stock/schema.ts';
import { Ctx } from '../src/kernel/app.ts';
import { products } from '../src/modules/catalog/schema.ts';
import { type Harness, harness } from './helpers.ts';

let h: Harness;
let cat: CatalogView;
let tables: { id: string }[];
let depot: string;
let table = 0;
const KG = 1_000_000;

beforeAll(async () => {
  h = await harness();
  cat = await h.owner.get('/catalog');
  tables = (await h.owner.get('/floor')).tables;
  depot = (await h.owner.get<StockView>('/stock')).warehouses[0]?.id as string;
});
afterAll(() => h.close());

const db = () => h.server.app.db;
const ingredient = async (name: string, over: object = {}) => {
  const id = newId();
  await h.owner.put(`/stock/ingredients/${id}`, { name, unit: 'g', ...over });
  return id;
};
const buy = (ingredientId: string, qty: number, cost = 0, warehouseId = depot) => h.owner.post<StockDocumentView>('/stock/purchases', { id: newId(), warehouseId, lines: [{ ingredientId, qty, cost }] });
const recipe = (ownerId: string, items: [string, number, number?][], kind = 'product') => h.owner.put(`/stock/recipes/${kind}/${ownerId}`, { items: items.map(([ingredientId, qty, wasteBp = 0]) => ({ id: newId(), ingredientId, qty, wasteBp })) });
const item = async (id: string) => (await h.owner.get<StockView>('/stock')).ingredients.find((i) => i.id === id)!;
const level = async (id: string, warehouseId = depot) => (await item(id)).levels[warehouseId] ?? 0;
const moves = (id: string) => db().select().from(stockMovements).where(eq(stockMovements.ingredientId, id)).all();
/** Seçeneksiz, tek porsiyonlu yeni ürün. */
const product = async (name: string, over: object = {}) => {
  const id = newId();
  await h.owner.put(`/products/${id}`, { categoryId: cat.categories[0]?.id, name, taxClass: 'food', portions: [{ id: newId(), name: '1', price: 10_000, isDefault: true }], ...over });
  return id;
};
const order = async (lines: object[], send = true) => {
  const id = newId();
  await h.owner.post('/orders', { id, type: 'dine_in', tableId: tables[table++ % tables.length]?.id, guests: 1 });
  await h.owner.post(`/orders/${id}/lines`, { lines: lines.map((l) => ({ id: newId(), ...l })) });
  if (send) await h.owner.post(`/orders/${id}/send`, { hold: false });
  return h.owner.get<OrderView>(`/orders/${id}`);
};
const close = (id: string) => h.owner.post(`/orders/${id}/cancel`, { reason: 'test' });
const voidLine = (o: OrderView, i: number, qty?: number) => h.owner.post(`/orders/${o.id}/lines/${o.lines[i]?.id}/void`, { reason: 'yanlış', ...(qty ? { qty } : {}) });

it('gönderimde reçete, adet, porsiyon çarpanı ve kayıp kadar düşer; ikram da düşer', async () => {
  const beans = await ingredient('Kahve çekirdeği');
  const milk = await ingredient('Süt', { unit: 'ml' });
  await buy(beans, 2 * KG, 80_000);
  const full = newId();
  const half = newId();
  const p = await product('Filtre', { portions: [{ id: full, name: 'Tam', price: 9000, isDefault: true }, { id: half, name: 'Yarım', price: 5000, factor: 500 }] });
  await recipe(p, [[beans, 18_000, 1000], [milk, 200_000]]);
  const o = await order([{ productId: p, portionId: full, qty: 2000 }, { productId: p, portionId: half, qty: 1000 }]);
  // 18 g, %10 kayıpla 20 g: iki tam ve bir yarım porsiyon 50 g.
  expect(await level(beans)).toBe(2 * KG - 50_000);
  expect(await level(milk)).toBe(-500_000);
  expect(moves(beans).filter((m) => m.kind === 'sale').map((m) => [m.qty, m.cost]).sort()).toEqual([[-10_000, -400], [-40_000, -1600]].sort());
  await h.owner.post(`/orders/${o.id}/lines/${o.lines[0]?.id}/comp`, { on: true, reason: 'ikram' });
  expect(await level(beans)).toBe(2 * KG - 50_000);
  await close(o.id);
});

it('seçeneğin reçetesi seçilen adet kadar, porsiyondan bağımsız düşer', async () => {
  const syrup = await ingredient('Şurup', { unit: 'ml' });
  const group = newId();
  const shot = newId();
  await h.owner.put(`/modifier-groups/${group}`, { name: 'Ek', min: 0, max: 3, modifiers: [{ id: shot, name: 'Şurup', price: 500 }, { id: newId(), name: 'Sade' }] });
  const half = newId();
  const p = await product('Latte', { modifierGroupIds: [group], portions: [{ id: half, name: 'Küçük', price: 5000, factor: 500, isDefault: true }] });
  await recipe(shot, [[syrup, 20_000]], 'modifier');
  const o = await order([{ productId: p, qty: 3000, modifiers: [{ id: shot, qty: 2 }] }]);
  expect(await level(syrup)).toBe(-120_000);
  await close(o.id);
});

it('taslak satır ve reçetesiz ürün deftere yazmaz', async () => {
  const x = await ingredient('Taslak malzemesi');
  const p = await product('Taslak');
  const plain = await product('Reçetesiz');
  await recipe(p, [[x, 1000]]);
  const before = db().select({ n: sql<number>`count(*)` }).from(stockMovements).get()?.n;
  const draft = await order([{ productId: p }], false);
  const sent = await order([{ productId: plain }]);
  await voidLine(sent, 0);
  expect(db().select({ n: sql<number>`count(*)` }).from(stockMovements).get()?.n).toBe(before);
  await close(draft.id);
});

it('hazırlanmamış iptal stoku geri getirir, hazırlanmış iptal fire olur', async () => {
  const x = await ingredient('Kıyma');
  await buy(x, KG, 50_000);
  const p = await product('Köfte');
  await recipe(p, [[x, 100_000]]);
  const o = await order([{ productId: p, qty: 3000 }]);
  await voidLine(o, 0, 1000);
  expect(await level(x)).toBe(KG - 200_000);
  await recipe(p, [[x, 500_000]]); // Reçete sonradan değişse de satışta düşülen döner.
  const line = o.lines[0]!.id;
  db().update(orderLines).set({ kitchen: 'preparing' }).where(eq(orderLines.id, line)).run();
  await voidLine(o, 0, 1000);
  expect(await level(x)).toBe(KG - 200_000);
  const mine = moves(x);
  expect(mine.filter((m) => m.kind === 'waste').map((m) => [m.qty, m.cost])).toEqual([[-100_000, -5000]]);
  expect(mine.filter((m) => m.kind === 'sale_void').map((m) => m.qty)).toEqual([100_000, 100_000]);
  // Tek kalan ürün için satış net 100 g görünür.
  expect(mine.filter((m) => m.kind.startsWith('sale')).reduce((a, m) => a + m.qty, 0)).toBe(-100_000);
  await close(o.id);
});

it('üçe bölünmeyen miktar parça parça iptalde kuruşu kuruşuna döner; bölünen satır da kendi payını bulur', async () => {
  const x = await ingredient('Safran');
  await buy(x, KG, 1_000_000);
  const p = await product('Pilav', { portions: [{ id: newId(), name: '1', price: 1000, factor: 333, isDefault: true }] });
  await recipe(p, [[x, 1001]]);
  const o = await order([{ productId: p, qty: 3000 }]);
  const sold = moves(x).find((m) => m.kind === 'sale')!;
  // Bir adedi ayrı satıra bölünüp ikram edilir, sonra hepsi iptal edilir.
  await h.owner.post(`/orders/${o.id}/lines/${o.lines[0]?.id}/comp`, { on: true, reason: 'ikram', qty: 1000 });
  const after = await h.owner.get<OrderView>(`/orders/${o.id}`);
  expect(after.lines).toHaveLength(2);
  await voidLine(after, 1);
  await voidLine(after, 0, 1000);
  await voidLine(after, 0, 1000);
  const back = moves(x).filter((m) => m.kind === 'sale_void');
  expect(back).toHaveLength(3);
  expect(back.reduce((a, m) => a + m.qty, 0)).toBe(-sold.qty);
  expect(back.reduce((a, m) => a + m.cost, 0)).toBe(-sold.cost);
  expect(await level(x)).toBe(KG);
});

it('aynı satır iki kez gönderilse de bir kez düşer', async () => {
  const x = await ingredient('Pirinç');
  const p = await product('Sütlaç');
  await recipe(p, [[x, 50_000]]);
  const id = newId();
  await h.owner.post('/orders', { id, type: 'takeaway' });
  await h.owner.post(`/orders/${id}/lines`, { lines: [{ id: newId(), productId: p }] });
  const key = { 'x-command-id': newId() };
  await h.owner.post(`/orders/${id}/send`, { hold: false }, key);
  await h.owner.post(`/orders/${id}/send`, { hold: false }, key);
  expect(await level(x)).toBe(-50_000);
  const rows = db().select().from(orderLines).where(eq(orderLines.orderId, id)).all();
  const ctx = new Ctx(h.server.app);
  ctx.run(() => stockHooks.consume(ctx, rows));
  expect(await level(x)).toBe(-50_000);
  expect(moves(x)).toHaveLength(1);
  await close(id);
});

it('maliyet son alıştan gelir, geçmiş satışınki değişmez; bedelsiz mal maliyeti bozmaz', async () => {
  const x = await ingredient('Peynir', { costPerThousand: 10_000 });
  const p = await product('Tost');
  await recipe(p, [[x, 100_000]]);
  const o = await order([{ productId: p }]);
  await buy(x, 2 * KG, 60_000);
  expect((await item(x)).costPerThousand).toBe(30_000);
  await buy(x, KG, 0);
  expect((await item(x)).costPerThousand).toBe(30_000);
  const o2 = await order([{ productId: p }]);
  expect(moves(x).filter((m) => m.kind === 'sale').map((m) => m.cost)).toEqual([-1000, -3000]);
  await close(o.id);
  await close(o2.id);
});

it('alış belgesi aynı kimlikle iki kez kaydedilmez, iptali miktarı ve maliyeti geri alır', async () => {
  const x = await ingredient('Un', { costPerThousand: 2000 });
  const body = { id: newId(), warehouseId: depot, invoiceNo: 'A-1', lines: [{ ingredientId: x, qty: 10 * KG, cost: 25_000 }] };
  const first = await h.owner.post<StockDocumentView>('/stock/purchases', body);
  const again = await h.owner.post<StockDocumentView>('/stock/purchases', body);
  expect(again.number).toBe(first.number);
  expect(await level(x)).toBe(10 * KG);
  const second = await buy(x, 10 * KG, 35_000);
  expect((await item(x)).costPerThousand).toBe(3500);
  // Önce eski alış iptal edilir: güncel maliyet son alışta kalır. Sonra o da iptal edilince ilk maliyete dönülür.
  const cancelId = newId();
  const cancel = await h.owner.post<StockDocumentView>(`/stock/documents/${first.id}/reverse`, { id: cancelId });
  expect(cancel).toMatchObject({ kind: 'purchase', total: -25_000, reversesId: first.id, lines: [{ qty: -10 * KG, cost: -25_000 }] });
  expect((await item(x)).costPerThousand).toBe(3500);
  await h.owner.post(`/stock/documents/${second.id}/reverse`, { id: newId() });
  expect(await item(x)).toMatchObject({ costPerThousand: 2000, total: 0 });
  expect((await h.owner.post<StockDocumentView>(`/stock/documents/${first.id}/reverse`, { id: cancelId })).id).toBe(cancelId);
  expect((await h.owner.req('POST', `/stock/documents/${first.id}/reverse`, { id: newId() })).body.error).toBe('DOCUMENT_REVERSED');
  expect((await h.owner.req('POST', `/stock/documents/${cancelId}/reverse`, { id: newId() })).body.error).toBe('DOCUMENT_REVERSED');
  expect(moves(x).reduce((a, m) => a + m.cost, 0)).toBe(0);
});

it('sayım sürerken yapılan satış farkı bozmaz', async () => {
  const x = await ingredient('Kola', { unit: 'pcs', costPerThousand: 1_000_000 });
  await buy(x, 50_000);
  const p = await product('Kola');
  await recipe(p, [[x, 1000]]);
  const { app } = h.server;
  const sell = (at: number) => {
    const ctx = new Ctx(app, null, null, at);
    ctx.run(() => stockHooks.consume(ctx, [{ ...db().select().from(orderLines).limit(1).get()!, id: newId(), productId: p, modifiers: [], qty: 1000, portionFactor: 1000 }]));
  };
  const now = Date.now();
  // Alış da geçmişte olmalı; defter değişmediği için satışlar ileri tarihe yazılır ve sayım en sonda kaydedilir.
  sell(now + 60_000); // sayım başladı, dolap henüz sayılmadı
  const counted = 47_000; // rafta 47 var; defter o anda 49 diyor
  const countedAt = now + 120_000;
  sell(now + 180_000); // dolap sayıldıktan sonra
  sell(now + 240_000);
  const savedAt = now + 300_000;
  const { count } = await import('../src/modules/stock/documents.ts');
  const save = (at: number, qty: number, seenAt: number) => {
    const ctx = new Ctx(app, null, null, at);
    const id = newId();
    ctx.run(() => count(ctx, { id, warehouseId: depot, reason: '', lines: [{ ingredientId: x, counted: qty, agoMs: at - seenAt }] }));
    return id;
  };
  const doc = await h.owner.get<StockDocumentView>(`/stock/documents/${save(savedAt, counted, countedAt)}`);
  expect(doc).toMatchObject({ total: -2000, lines: [{ expected: 49_000, qty: 47_000, cost: -2000 }] });
  expect(await level(x)).toBe(45_000);
  // Aynı dolabı aynı anda sayan ikinci kişi farkı bir daha düşürmez.
  const twin = await h.owner.get<StockDocumentView>(`/stock/documents/${save(savedAt + 60_000, counted, countedAt)}`);
  expect(twin.lines[0]).toMatchObject({ expected: 47_000, qty: 47_000 });
  expect(await level(x)).toBe(45_000);
  // Sayımın iptali farkı geri yazar.
  await h.owner.post(`/stock/documents/${doc.id}/reverse`, { id: newId() });
  expect(await level(x)).toBe(47_000);
});

it('sayım sırasında iptal edilen yanlış alış, sayılan miktarı bozmaz', async () => {
  const x = await ingredient('Çay');
  await buy(x, 5 * KG);
  const wrong = await buy(x, 100 * KG);
  await new Promise((r) => setTimeout(r, 5));
  const countedAt = Date.now();
  await new Promise((r) => setTimeout(r, 5));
  await h.owner.post(`/stock/documents/${wrong.id}/reverse`, { id: newId() });
  await h.owner.post('/stock/counts', { id: newId(), warehouseId: depot, lines: [{ ingredientId: x, counted: 5 * KG, agoMs: Date.now() - countedAt }] });
  expect(await level(x)).toBe(5 * KG);
});

it('transfer toplamı değiştirmez; varsayılan depo değişince satış oradan düşer', async () => {
  const bar = newId();
  await h.owner.put(`/stock/warehouses/${bar}`, { name: 'Bar' });
  const x = await ingredient('Rakı', { unit: 'ml', minLevel: 500_000 });
  await buy(x, KG, 90_000);
  const doc = await h.owner.post<StockDocumentView>('/stock/transfers', { id: newId(), warehouseId: depot, targetWarehouseId: bar, lines: [{ ingredientId: x, qty: 700_000 }] });
  expect(await item(x)).toMatchObject({ total: KG, levels: { [depot]: 300_000, [bar]: 700_000 } });
  expect((await h.owner.req('POST', '/stock/transfers', { id: newId(), warehouseId: bar, targetWarehouseId: bar, lines: [{ ingredientId: x, qty: 1 }] })).body.error).toBe('SAME_WAREHOUSE');
  expect((await h.owner.req('DELETE', `/stock/warehouses/${bar}`)).body.error).toBe('WAREHOUSE_NOT_EMPTY');
  await h.owner.put(`/stock/warehouses/${bar}`, { name: 'Bar', isDefault: true });
  const p = await product('Tek rakı');
  await recipe(p, [[x, 40_000]]);
  const o = await order([{ productId: p }]);
  expect(await level(x, bar)).toBe(660_000);
  // Varsayılan depo değişse bile iptal, düştüğü depoya döner.
  await h.owner.put(`/stock/warehouses/${depot}`, { name: 'Ana depo', isDefault: true });
  await voidLine(o, 0);
  expect(await level(x, bar)).toBe(700_000);
  await h.owner.post(`/stock/documents/${doc.id}/reverse`, { id: newId() });
  expect(await item(x)).toMatchObject({ total: KG, levels: { [depot]: KG, [bar]: 0 } });
  expect((await h.owner.req('DELETE', `/stock/warehouses/${depot}`)).body.error).toBe('DEFAULT_WAREHOUSE');
  await h.owner.del(`/stock/warehouses/${bar}`);
  expect((await h.owner.req('POST', '/stock/wastes', { id: newId(), warehouseId: bar, lines: [{ ingredientId: x, qty: 1000 }] })).body.error).toBe('WAREHOUSE_CLOSED');
});

it('stok azalınca ve bitince kural bir kez, dolup yeniden bitince yine çalışır; ürün tükendi olur', async () => {
  const low = newId();
  const out = newId();
  await h.owner.put(`/rules/${low}`, { trigger: 'stock_low', action: 'notify' });
  await h.owner.put(`/rules/${out}`, { trigger: 'stock_out', action: 'sold_out' });
  const runs = (id: string) => db().select().from(ruleRuns).where(eq(ruleRuns.ruleId, id)).all();
  const x = await ingredient('Limon', { unit: 'pcs', minLevel: 3000 });
  const p = await product('Limonata');
  const other = await product('Limonsuz');
  const group = newId();
  const slice = newId();
  await h.owner.put(`/modifier-groups/${group}`, { name: 'Dilim', min: 0, max: 1, modifiers: [{ id: slice, name: 'Limon dilimi' }] });
  await recipe(slice, [[x, 1000]], 'modifier');
  await recipe(p, [[x, 1000]]);
  await buy(x, 4000);
  const o = await order([{ productId: p }]);
  expect(runs(low)).toHaveLength(0); // tam kritik seviyede
  const o2 = await order([{ productId: p }]);
  expect(runs(low)).toHaveLength(1);
  expect(runs(low)[0]?.message).toContain('Limon');
  const o3 = await order([{ productId: p, qty: 2000 }]);
  expect([runs(low).length, runs(out).length]).toEqual([1, 1]);
  const soldOut = () => db().select().from(products).where(inArray(products.id, [p, other])).all().filter((q) => q.soldOut).map((q) => q.id);
  expect(soldOut()).toEqual([p]);
  await buy(x, 1000);
  await h.owner.post(`/products/${p}/sold-out`, { soldOut: false });
  // Eksiye düşmek satışı durdurmaz.
  const o4 = await order([{ productId: p, qty: 5000 }]);
  expect(await level(x)).toBe(-4000);
  expect([runs(low).length, runs(out).length]).toEqual([1, 2]);
  await h.owner.post(`/products/${p}/sold-out`, { soldOut: false });
  const o5 = await order([{ productId: p }]);
  expect(runs(out)).toHaveLength(2);
  for (const q of [o, o2, o3, o4, o5]) await close(q.id);
});

it('malzeme kuralları: birim sabitlenir, ad tekrarlanmaz, reçetedeki malzeme arşivlenmez', async () => {
  const x = await ingredient('Tereyağı');
  const p = await product('Pide');
  expect((await h.owner.req('PUT', `/stock/ingredients/${newId()}`, { name: ' tereyağı ', unit: 'g' })).body.error).toBe('INGREDIENT_NAME_TWICE');
  await h.owner.put(`/stock/ingredients/${x}`, { name: 'Tereyağı', unit: 'ml' });
  await recipe(p, [[x, 1000]]);
  expect((await h.owner.req('PUT', `/stock/ingredients/${x}`, { name: 'Tereyağı', unit: 'g' })).body.error).toBe('INGREDIENT_UNIT_FIXED');
  expect((await h.owner.req('DELETE', `/stock/ingredients/${x}`)).body).toMatchObject({ error: 'INGREDIENT_IN_USE', params: { product: 'Pide' } });
  await recipe(p, []);
  await h.owner.del(`/stock/ingredients/${x}`);
  expect((await h.owner.get('/stock/archive')).ingredients.map((i: { id: string }) => i.id)).toContain(x);
  await h.owner.post(`/stock/archive/ingredients/${x}/restore`);
  expect((await item(x)).name).toBe('Tereyağı');
});

it('ayrıntı, satışın ürününü ve kullanan ürünleri gösterir', async () => {
  const x = await ingredient('Nane');
  const p = await product('Ayran');
  await recipe(p, [[x, 2000, 500]]);
  const o = await order([{ productId: p }]);
  await h.owner.post('/stock/wastes', { id: newId(), warehouseId: depot, reason: 'Bozuldu', lines: [{ ingredientId: x, qty: 5000 }] });
  const d = await h.owner.get<IngredientDetail>(`/stock/ingredients/${x}`);
  expect(d.movements.map((m) => [m.kind, m.what])).toEqual([['waste', 'Bozuldu'], ['sale', 'Ayran']]);
  expect(d.usedIn).toEqual([{ kind: 'product', id: p, name: 'Ayran', qty: 2000, wasteBp: 500 }]);
  await close(o.id);
});

it('yetki: mutfak görür, değiştiremez; menü yöneten reçete yazar', async () => {
  const cook = await h.staff('kitchen', 'Aşçı', '4444', 'kitchen');
  expect((await cook.get<StockView>('/stock')).ingredients.length).toBeGreaterThan(0);
  expect((await cook.req('POST', '/stock/wastes', { id: newId(), warehouseId: depot, lines: [{ ingredientId: 'x', qty: 1 }] })).status).toBe(403);
  const waiter = await h.staff('waiter', 'Garson', '5555');
  expect((await waiter.req('GET', '/stock')).status).toBe(403);
  await h.owner.put('/roles/role-menu', { name: 'Menü', permissions: ['catalog.manage'] });
  const menu = await h.staff('menu', 'Menücü', '6666');
  const x = newId();
  const p = await product('Kısır');
  await menu.put(`/stock/ingredients/${x}`, { name: 'Bulgur', unit: 'g' });
  await menu.put(`/stock/recipes/product/${p}`, { items: [{ id: newId(), ingredientId: x, qty: 80_000 }] });
  expect((await menu.req('POST', '/stock/counts', { id: newId(), warehouseId: depot, lines: [{ ingredientId: x, counted: 1000 }] })).status).toBe(403);
  expect((await menu.req('DELETE', `/stock/ingredients/${x}`)).status).toBe(403);
});

it('defterin toplamı her zaman bakiyeye eşittir', () => {
  const ledger = db().select({ i: stockMovements.ingredientId, w: stockMovements.warehouseId, qty: sql<number>`sum(${stockMovements.qty})` }).from(stockMovements).groupBy(stockMovements.ingredientId, stockMovements.warehouseId).all();
  const levels = new Map(db().select().from(stockLevels).all().map((l) => [`${l.ingredientId}|${l.warehouseId}`, l.qty]));
  expect(ledger.length).toBeGreaterThan(10);
  expect(levels.size).toBe(ledger.length);
  for (const l of ledger) expect(levels.get(`${l.i}|${l.w}`)).toBe(l.qty);
});
