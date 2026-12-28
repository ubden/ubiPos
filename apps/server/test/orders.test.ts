import type { CatalogView, FloorView, OrderView } from '@ubipos/contracts';
import { newId } from '@ubipos/core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type Client, type Harness, harness } from './helpers.ts';

let h: Harness;
let o: Client;
let cat: CatalogView;
let floor: FloorView;
beforeAll(async () => {
  h = await harness();
  o = h.owner;
  cat = await o.get('/catalog');
  floor = await o.get('/floor');
});
afterAll(() => h.close());

const p = (name: string) => cat.products.find((x) => x.name === name)!;
let used = 0;
const nextTable = () => floor.tables.filter((t) => !t.order)[used++]!;
const open = async (c: Client = o, tableId = nextTable().id) => c.post<OrderView>('/orders', { id: newId(), type: 'dine_in', tableId });
const line = (name: string, qty = 1000, extra: object = {}) => ({ id: newId(), productId: p(name).id, qty, ...extra });
const add = (id: string, ...lines: object[]) => o.post<OrderView>(`/orders/${id}/lines`, { lines });
const table = async (id: string) => (await o.get<FloorView>('/floor')).tables.find((t) => t.id === id)!;
const kitchen = async () => (await o.get('/kitchen')).tickets as any[];

describe('sipariş', () => {
  it('iki garson aynı masayı açarsa tek adisyon oluşur', async () => {
    const t = nextTable();
    const [a, b] = await Promise.all([open(o, t.id), open(o, t.id)]);
    expect(a.id).toBe(b.id);
    expect((await table(t.id)).state).toBe('occupied');
  });
  it('aynı ürüne basmak adedi artırır; not farklıysa ayrı satır olur', async () => {
    const x = await open();
    await add(x.id, line('Künefe'), line('Künefe'), line('Künefe', 1000, { note: 'Az şerbetli' }));
    const v = await o.get<OrderView>(`/orders/${x.id}`);
    expect(v.lines.map((l) => [l.qty, l.note])).toEqual([[2000, ''], [1000, 'Az şerbetli']]);
  });
  it('yarım porsiyon ve seçenek fiyatı sunucuda hesaplanır', async () => {
    const x = await open();
    const adana = p('Adana kebap');
    const big = adana.portions[1]!;
    const v = await add(x.id, line('Adana kebap', 1500, { portionId: big.id, price: 1 }));
    expect(v.lines[0]).toMatchObject({ unitPrice: big.price, portionName: big.name });
    expect(v.due.total).toBe(Math.round(big.price * 1.5));
  });
  it('gönderilen sipariş istasyonlara ayrılır, fişler basılır ve ekranda görünür', async () => {
    const x = await open();
    await add(x.id, line('Adana kebap'), line('Ayran'), line('Künefe'));
    const v = await o.post<OrderView>(`/orders/${x.id}/send`);
    expect(v.lines.every((l) => l.status === 'sent' && l.kitchen === 'new')).toBe(true);
    const mine = (await kitchen()).filter((t) => t.orderId === x.id);
    expect(new Set(mine.map((t) => t.stationId)).size).toBe(2);
    await h.server.app.printing.idle();
    const jobs = h.server.app.sqlite.prepare("select state from print_jobs where order_id = ? and kind = 'kitchen'").all(x.id) as { state: string }[];
    expect(jobs.length).toBe(mine.length);
    expect(jobs.every((j) => j.state === 'sent')).toBe(true);
    const slip = h.server.app.sqlite.prepare("select document from print_jobs where order_id = ? limit 1").get(x.id) as { document: string };
    expect(slip.document).toContain('MALİ DEĞERİ YOKTUR');
    expect(slip.document).not.toMatch(/\d+,\d{2}/);
  });
  it('bir garsonun gönderimi, aynı masada başkasının bitmemiş satırını götürmez', async () => {
    const w = await h.staff('waiter', 'Selma', '4477');
    const x = await open();
    await add(x.id, line('Künefe'));
    await w.post(`/orders/${x.id}/lines`, { lines: [line('Ayran')] });
    const state = (v: OrderView) => Object.fromEntries(v.lines.map((l) => [l.name, l.status]));
    expect(state(await w.post<OrderView>(`/orders/${x.id}/send`))).toEqual({ Künefe: 'draft', Ayran: 'sent' });
    // Kendi satırı olmayan kişi, bekleyenleri gönderebilir: garson masayı yarım bırakıp gitmiş olabilir.
    expect(state(await w.post<OrderView>(`/orders/${x.id}/send`))).toEqual({ Künefe: 'sent', Ayran: 'sent' });
  });
  it('gönderilmiş satır değişmez, silinmez; iptal neden ister ve mutfağa düşer', async () => {
    const x = await open();
    const v = await add(x.id, line('Künefe', 3000));
    const id = v.lines[0]!.id;
    await o.post(`/orders/${x.id}/send`);
    expect((await o.req('PATCH', `/orders/${x.id}/lines/${id}`, { qty: 1000 })).body).toMatchObject({ error: 'LINE_SENT' });
    expect(() => h.server.app.sqlite.prepare('delete from order_lines where id = ?').run(id)).toThrow(/append_only/);
    const after = await o.post<OrderView>(`/orders/${x.id}/lines/${id}/void`, { qty: 1000, reason: 'Yanlış ürün' });
    expect(after.lines[0]).toMatchObject({ qty: 3000, voidedQty: 1000 });
    expect(after.due.total).toBe(p('Künefe').portions[0]!.price * 2);
    const mine = (await kitchen()).filter((t) => t.orderId === x.id);
    expect(mine.map((t) => t.kind).sort()).toEqual(['order', 'void']);
    expect(mine.find((t) => t.kind === 'order').items[0].voided).toBe(1000);
  });
  it('garson iptal için yönetici onayı ister', async () => {
    const w = await h.staff('waiter', 'Selin', '5555');
    const x = await open(w);
    const v = await w.post<OrderView>(`/orders/${x.id}/lines`, { lines: [line('Künefe')] });
    const id = v.lines[0]!.id;
    expect((await w.req('POST', `/orders/${x.id}/lines/${id}/void`, { reason: 'x' })).status).toBe(200); // Gönderilmemiş satır serbest
    const again = await w.post<OrderView>(`/orders/${x.id}/lines`, { lines: [line('Künefe')] });
    await w.post(`/orders/${x.id}/send`);
    const sent = again.lines[0]!.id;
    expect((await w.req('POST', `/orders/${x.id}/lines/${sent}/void`, { reason: 'x' })).body).toMatchObject({ permission: 'orders.void' });
    const { token } = await w.post('/auth/approve', { pin: '1234', permission: 'orders.void' });
    expect((await w.req('POST', `/orders/${x.id}/lines/${sent}/void`, { reason: 'x' }, { 'x-approval': token })).status).toBe(200);
  });
  it('bekletilen servis mutfakta "beklet" görünür, marş verilince başlar', async () => {
    const x = await open();
    await add(x.id, line('Adana kebap', 1000, { course: 2 }));
    const v = await o.post<OrderView>(`/orders/${x.id}/send`, { hold: true });
    expect(v.heldCourses).toEqual([2]);
    expect((await kitchen()).find((t) => t.orderId === x.id).status).toBe('held');
    const f = await o.post<OrderView>(`/orders/${x.id}/fire`, { course: 2 });
    expect(f.lines[0]).toMatchObject({ status: 'sent', kitchen: 'new' });
  });
  it('ikram tek adet için satırı böler', async () => {
    const x = await open();
    const v = await add(x.id, line('Künefe', 3000));
    await o.post(`/orders/${x.id}/send`);
    const c = await o.post<OrderView>(`/orders/${x.id}/lines/${v.lines[0]!.id}/comp`, { qty: 1000, reason: 'Gecikme' });
    expect(c.lines.map((l) => [l.qty, l.comped]).sort()).toEqual([[1000, true], [2000, false]]);
    expect(c.due.total).toBe(p('Künefe').portions[0]!.price * 2);
    const part = c.lines.find((l) => l.comped)!;
    const back = await o.del<OrderView>(`/orders/${x.id}/lines/${part.id}/comp`);
    expect(back.due.total).toBe(p('Künefe').portions[0]!.price * 3);
  });
  it('mutfakta hazır olunca masa "hazır" olur; son ürün işaretlenince fiş kendiliğinden hazırlanır', async () => {
    const x = await open();
    await add(x.id, line('Künefe'));
    await o.post(`/orders/${x.id}/send`);
    const t = (await kitchen()).find((k) => k.orderId === x.id);
    await o.post(`/kitchen/tickets/${t.id}/items/${t.items[0].lineId}`, { done: true });
    expect((await table(x.tableId!)).state).toBe('ready');
    await o.post(`/kitchen/tickets/${t.id}/status`, { to: 'served' });
    expect((await table(x.tableId!)).state).toBe('occupied');
    await o.post(`/kitchen/tickets/${t.id}/status`, { to: 'ready' });
    expect((await o.req('POST', `/kitchen/tickets/${t.id}/status`, { to: 'held' })).status).toBe(409);
  });
  it('tükenen ürün siparişe eklenemez', async () => {
    const x = await open();
    await o.post(`/products/${p('Künefe').id}/sold-out`, { soldOut: true });
    expect((await o.req('POST', `/orders/${x.id}/lines`, { lines: [line('Künefe')] })).body).toMatchObject({ error: 'SOLD_OUT', params: { product: 'Künefe' } });
    await o.post(`/products/${p('Künefe').id}/sold-out`, { soldOut: false });
  });
});

describe('masa işlemleri', () => {
  it('dolu masaya taşırken önce sorar, sonra birleştirir', async () => {
    const a = await open();
    const b = await open();
    await add(a.id, line('Künefe'));
    await add(b.id, line('Ayran'));
    expect((await o.req('POST', `/orders/${a.id}/move`, { tableId: b.tableId })).body).toMatchObject({ error: 'TABLE_OCCUPIED' });
    const m = await o.post<OrderView>(`/orders/${a.id}/move`, { tableId: b.tableId, ifOccupied: 'merge' });
    expect(m.id).toBe(b.id);
    expect(m.lines).toHaveLength(2);
    expect((await table(a.tableId!)).state).toBe('free');
  });
  it('boş masaya taşınınca mutfak yeni masayı öğrenir, sipariş yinelenmez', async () => {
    const a = await open();
    await add(a.id, line('Künefe'));
    await o.post(`/orders/${a.id}/send`);
    const to = nextTable();
    const m = await o.post<OrderView>(`/orders/${a.id}/move`, { tableId: to.id });
    expect(m).toMatchObject({ id: a.id, tableName: to.name });
    const mine = (await kitchen()).filter((t) => t.orderId === a.id);
    expect(mine.map((t) => [t.kind, t.title]).sort()).toEqual([['move', to.name], ['order', to.name]]);
  });
  it('yalnız seçilen ürünün bir kısmı taşınır', async () => {
    const a = await open();
    const v = await add(a.id, line('Künefe', 3000), line('Ayran'));
    const to = nextTable();
    const m = await o.post<OrderView>(`/orders/${a.id}/move`, { tableId: to.id, lines: [{ id: v.lines.find((l) => l.name === 'Künefe')!.id, qty: 1000 }] });
    expect(m.lines.map((l) => [l.name, l.qty])).toEqual([['Künefe', 1000]]);
    expect((await o.get<OrderView>(`/orders/${a.id}`)).lines.map((l) => [l.name, l.qty]).sort()).toEqual([['Ayran', 1000], ['Künefe', 2000]]);
  });
  it('birleşen masalar tek adisyondur, ayrılınca kendi siparişine döner', async () => {
    const a = await open();
    const b = await open();
    await add(a.id, line('Künefe'));
    await add(b.id, line('Ayran'));
    const j = await o.post<OrderView>(`/orders/${a.id}/join`, { tableIds: [b.tableId] });
    expect(j.lines).toHaveLength(2);
    expect((await table(b.tableId!)).joinedToId).toBe(a.tableId);
    expect((await open(o, b.tableId!)).id).toBe(a.id);
    await o.post(`/tables/${b.tableId}/unjoin`);
    expect((await o.get<OrderView>(`/orders/${a.id}`)).lines.map((l) => l.name)).toEqual(['Künefe']);
    expect((await o.get<OrderView>(`/orders/${b.id}`))).toMatchObject({ status: 'open', lines: [{ name: 'Ayran' }] });
  });
});
