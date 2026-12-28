import type { CourierAccount, DeliveryBoard, DeliveryCard, DeliveryLookup } from '@ubipos/contracts';
import { newId } from '@ubipos/core';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { printJobs } from '../src/integrations/printing/schema.ts';
import { payments } from '../src/modules/billing/schema.ts';
import { deliveries } from '../src/modules/delivery/schema.ts';
import { type Client, type Harness, harness } from './helpers.ts';

let h: Harness;
let cashier: Client & { userId: string };
let courier: Client & { userId: string };
let menu: { id: string; name: string; portions: { id: string; price: number }[] }[];
const ali = newId();
const session = newId();
const idOf = (name: string) => (menu.find((p) => p.name === name) as (typeof menu)[number]).id;
const priceOf = (name: string) => (menu.find((p) => p.name === name) as (typeof menu)[number]).portions[0]!.price;
const card = async (c: Client, id: string) => (await c.get<DeliveryBoard>('/deliveries')).cards.find((x) => x.id === id) as DeliveryCard;
const expected = async () => (await h.owner.get('/cash/current')).session.expected as number;
const day = async () => (await h.owner.get('/cash/day')).summary;

/** Paketi açar, ürünleri ekler ve mutfağa gönderir. */
async function open(o: Record<string, unknown> = {}, items: string[] = ['Adana kebap']): Promise<string> {
  const id = newId();
  await cashier.put(`/deliveries/${id}`, { type: 'delivery', customerName: 'Zeynep', phone: '0532 111 22 33', address: 'Gül Sk. 5', district: 'Moda', ...o });
  if (items.length) {
    await cashier.post(`/orders/${id}/lines`, { lines: items.map((n) => ({ id: newId(), productId: idOf(n) })) });
    await cashier.post(`/orders/${id}/send`, {});
  }
  return id;
}
const pay = (amount: number, methodId = 'pay-cash') => ({ payment: { id: newId(), billId: newId(), methodId, amount } });

beforeAll(async () => {
  h = await harness();
  cashier = await h.staff('cashier', 'Kerem', '2222', 'register');
  courier = await h.staff('courier', 'Ali', '4444');
  menu = (await h.owner.get('/catalog')).products;
  await cashier.put(`/couriers/${ali}`, { name: 'Ali', phone: '0555 000 00 00', userId: courier.userId });
  const [reg] = await h.owner.get('/registers');
  await h.owner.post('/cash/sessions', { id: session, registerId: reg.id, openingFloat: 50_000 });
}, 40_000);
afterAll(() => h.close());

describe('paket siparişi', () => {
  it('yeni müşteri ve adres aynı komutla deftere yazılır, numara tekrar yazılınca bulunur', async () => {
    const customer = newId();
    const id = await open({ phone: '0533 444 55 66', customerName: 'Mert', newCustomerId: customer, newAddressId: newId(), addressLabel: 'Ev', directions: 'Mavi kapı' }, []);
    expect(await card(cashier, id)).toMatchObject({ status: 'new', customerName: 'Mert', customerId: customer, address: 'Gül Sk. 5', items: [], total: 0 });
    const found = await cashier.get<DeliveryLookup>('/deliveries/lookup?phone=%2B905334445566');
    expect(found.customer).toMatchObject({ id: customer, name: 'Mert', addresses: [{ label: 'Ev', text: 'Gül Sk. 5', isDefault: true }] });
    // Aynı adres ikinci kez eklenmez, yeni adres eklenir.
    await open({ phone: '905334445566', newCustomerId: newId(), newAddressId: newId() }, []);
    await open({ phone: '0533 444 55 66', newAddressId: newId(), address: 'Çam Cd. 9' }, []);
    expect((await cashier.get<DeliveryLookup>(`/deliveries/lookup?customer=${customer}`)).customer?.addresses.map((a) => a.text)).toEqual(['Gül Sk. 5', 'Çam Cd. 9']);
    expect((await cashier.req('PUT', `/deliveries/${newId()}`, { type: 'delivery', customerName: 'X' })).body.error).toBe('ADDRESS_REQUIRED');
  });

  it('teslimat ücreti ayrı satırdır, mutfağa gitmez ve vergisi malları izler', async () => {
    const id = await open({ fee: 3000 });
    const o = await cashier.get(`/orders/${id}`);
    const fee = o.lines.find((l: { productId: string | null }) => !l.productId);
    expect(fee).toMatchObject({ name: 'Teslimat ücreti', unitPrice: 3000, status: 'sent', kitchen: null });
    expect(o.due.total).toBe(priceOf('Adana kebap') + 3000);
    expect(o.due.taxes).toHaveLength(1);
    const tickets = (await h.owner.get('/kitchen')).tickets.filter((t: { orderId: string }) => t.orderId === id);
    expect(tickets.flatMap((t: { items: { name: string }[] }) => t.items.map((i) => i.name))).toEqual(['Adana kebap']);
    // Gönderilmiş ücret değişince eski satır iptal edilir; kasiyerde iptal yetkisi yoktur.
    const edit = { customerName: 'Zeynep', phone: '0532 111 22 33', address: 'Gül Sk. 5', district: 'Moda', fee: 5000 };
    expect((await cashier.req('PATCH', `/deliveries/${id}`, edit)).body).toMatchObject({ error: 'FORBIDDEN', permission: 'orders.void' });
    await h.owner.patch(`/deliveries/${id}`, edit);
    expect((await cashier.get(`/orders/${id}`)).due.total).toBe(priceOf('Adana kebap') + 5000);
    expect((await cashier.req('PUT', `/deliveries/${newId()}`, { type: 'takeaway', fee: 100 })).body.error).toBe('FEE_NOT_ALLOWED');
  });

  it('müşteri kartı açık siparişi gerçek tutarıyla gösterir; ücret ve iptal edilen ürün listede yazmaz', async () => {
    const customer = newId();
    const id = await open({ phone: '0541 222 33 44', customerName: 'Ece', newCustomerId: customer, newAddressId: newId(), fee: 3000 }, ['Adana kebap', 'Ayran']);
    const ayran = (await cashier.get(`/orders/${id}`)).lines.find((l: { name: string }) => l.name === 'Ayran');
    const recent = async () => (await cashier.get(`/customers/${customer}`)).orders[0];
    expect(await recent()).toMatchObject({ id, items: 'Adana kebap, Ayran', total: priceOf('Adana kebap') + priceOf('Ayran') + 3000 });
    await h.owner.post(`/orders/${id}/lines/${ayran.id}/void`, { qty: 1000, reason: 'Vazgeçti' });
    expect(await recent()).toMatchObject({ items: 'Adana kebap', total: priceOf('Adana kebap') + 3000 });
    await cashier.post('/deliveries/assign', { orderIds: [id], courierId: null, leave: true });
    await cashier.post(`/deliveries/${id}/deliver`, pay(priceOf('Adana kebap') + 3000, 'pay-card'));
    // Ödenen sipariş iki kez toplanmaz.
    expect(await recent()).toMatchObject({ total: priceOf('Adana kebap') + 3000 });
  });

  it('son sipariş bugünkü fiyatla yinelenir, satılamayan ürün söylenir', async () => {
    const first = await open({}, ['Adana kebap', 'Künefe', 'Ayran']);
    const kebap = menu.find((p) => p.name === 'Adana kebap')!;
    const full = (await h.owner.get('/catalog')).products.find((p: { id: string }) => p.id === kebap.id);
    await h.owner.put(`/products/${kebap.id}`, { ...full, portions: full.portions.map((x: { price: number }) => ({ ...x, price: x.price + 1000 })) });
    await h.owner.post(`/products/${idOf('Künefe')}/sold-out`, { soldOut: true });
    await h.owner.del(`/products/${idOf('Ayran')}`);
    const id = newId();
    const out = await cashier.put(`/deliveries/${id}`, { type: 'delivery', phone: '0532 111 22 33', address: 'Gül Sk. 5', repeatOf: first });
    expect(out.skipped).toEqual([{ name: 'Künefe', reason: 'sold_out' }, { name: 'Ayran', reason: 'gone' }]);
    const o = await cashier.get(`/orders/${id}`);
    expect(o.lines.map((l: { name: string; unitPrice: number; status: string }) => [l.name, l.unitPrice, l.status])).toEqual([['Adana kebap', kebap.portions[0]!.price + 1000, 'draft']]);
    menu = (await h.owner.get('/catalog')).products;
  });

  it('platform siparişinin ödeme türü ilk seferde açılır, müşteri defteri kirlenmez', async () => {
    const before = (await cashier.get('/customers')).length;
    const id = await open({ platform: 'Getir', platformRef: 'G-91', expectedMethodId: 'platform', phone: '0850 000 11 22', newCustomerId: newId(), address: '' });
    const c = await card(cashier, id);
    expect(c).toMatchObject({ platform: 'Getir', platformRef: 'G-91', expectedMethod: 'Getir', expectedKind: 'platform' });
    await open({ platform: 'getir', expectedMethodId: 'platform' });
    expect((await cashier.get('/payment-methods')).filter((m: { kind: string }) => m.kind === 'platform')).toHaveLength(1);
    expect((await cashier.get('/customers')).length).toBe(before);
    expect((await cashier.get(`/orders/${id}`)).source).toBe('platform');
  });
});

describe('durum ve kurye', () => {
  it('mutfak ilerledikçe paket ilerler', async () => {
    const id = await open();
    const [t] = (await h.owner.get('/kitchen')).tickets.filter((x: { orderId: string }) => x.orderId === id);
    await h.owner.post(`/kitchen/tickets/${t.id}/status`, { to: 'preparing' });
    expect((await card(cashier, id)).status).toBe('preparing');
    await h.owner.post(`/kitchen/tickets/${t.id}/status`, { to: 'ready' });
    expect((await card(cashier, id)).status).toBe('ready');
  });

  it('birkaç paket birden kuryeye verilir; kurye yalnız kendininkini görür', async () => {
    const [a, b, other] = [await open(), await open({ customerName: 'Ece' }), await open()];
    await cashier.post('/deliveries/assign', { orderIds: [a, b], courierId: ali, leave: true, print: true });
    const mine = await courier.get<DeliveryBoard>('/deliveries');
    expect(mine).toMatchObject({ mode: 'courier', me: { name: 'Ali' }, couriers: [] });
    expect(mine.cards.map((c) => c.id).sort()).toEqual([a, b].sort());
    expect((await courier.req('POST', `/deliveries/${other}/deliver`, {})).body.error).toBe('NOT_YOUR_DELIVERY');
    for (const [method, url] of [['GET', '/deliveries/lookup?phone=05321112233'], ['PUT', `/deliveries/${newId()}`], ['GET', '/calls'], ['GET', `/couriers/${ali}/account`]] as const) expect((await courier.req(method, url, method === 'GET' ? undefined : { address: 'x' })).status).toBe(403);
    // Yanlış dokunuş geri alınır.
    await cashier.post(`/deliveries/${a}/move`, { status: 'ready' });
    expect(await card(cashier, a)).toMatchObject({ status: 'ready', courierName: 'Ali', leftAt: null });
    const slip = h.server.app.db.select().from(printJobs).where(eq(printJobs.kind, 'delivery')).all().at(-1)!;
    const text = JSON.stringify(slip.document);
    for (const s of ['Ece', 'Gül Sk. 5, Moda', 'Kurye: Ali', 'Tahsil edilecek']) expect(text).toContain(s);
    await courier.post(`/deliveries/${b}/return`, { reason: 'Adreste yok' });
    expect(await card(cashier, b)).toMatchObject({ status: 'returned', returnReason: 'Adreste yok', paid: false });
  });
});

describe('kurye hesabı', () => {
  it('kapıda alınan nakit kasaya ancak hesaplaşınca girer, gün toplamı kaymaz', async () => {
    const [cash0, day0] = [await expected(), await day()];
    const total = priceOf('Adana kebap');
    const [a, b, c] = [await open({ expectedMethodId: 'pay-cash' }), await open(), await open()];
    await cashier.post('/deliveries/assign', { orderIds: [a, b, c], courierId: ali, leave: true });
    await courier.post(`/deliveries/${a}/deliver`, pay(total));
    await courier.post(`/deliveries/${b}/deliver`, pay(total));
    await courier.post(`/deliveries/${c}/deliver`, pay(total, 'pay-card'));
    expect(await card(courier, a)).toMatchObject({ status: 'delivered', paid: true, paidWith: ['Nakit'], locked: true });

    // Satış ciroya girer, çekmeceye girmez.
    expect(await expected()).toBe(cash0);
    const mid = await h.owner.get('/cash/day');
    expect(mid.summary.net).toBe(day0.net + 3 * total);
    expect(mid.summary.cash).toMatchObject({ sales: day0.cash.sales + 2 * total, courier: -2 * total, expected: day0.cash.expected });
    expect(mid.issues.courierCash).toBe(2 * total);
    // Para kuryedeyken teslim geri alınamaz.
    expect((await cashier.req('POST', `/deliveries/${a}/move`, { status: 'on_way' })).body.error).toBe('DELIVERY_PAID');
    expect((await cashier.req('PUT', `/couriers/${ali}`, { name: 'Ali', userId: courier.userId, active: false })).body.error).toBe('COURIER_HAS_CASH');

    // Yanlış girilen tür düzeltilince kuryenin borcu düşer, kasa değişmez.
    const bill = (await h.owner.get('/bills')).find((x: { methods: string[] }) => x.methods[0] === 'Nakit');
    const view = await h.owner.get(`/bills/${bill.id}`);
    await h.owner.post(`/bills/${bill.id}/payments/${view.payments[0].id}/change`, { id: newId(), methodId: 'pay-card' });
    expect(await expected()).toBe(cash0);

    const account = await cashier.get<CourierAccount>(`/couriers/${ali}/account`);
    expect(account).toMatchObject({ expected: total, sessionOpen: true });
    expect(account.items).toHaveLength(3);
    const body = { id: newId(), received: total - 500, expected: total, note: 'bozuk çıkmadı' };
    expect((await cashier.req('POST', `/couriers/${ali}/settle`, { ...body, expected: total + 1 })).body.error).toBe('TOTAL_CHANGED');
    expect(await cashier.post(`/couriers/${ali}/settle`, body)).toEqual({ difference: -500 });
    // Aynı istek yeniden gelirse ikinci kez işlenmez; yeni istek kapatacak bir şey bulamaz.
    expect(await cashier.post(`/couriers/${ali}/settle`, body)).toEqual({ difference: -500 });
    expect((await cashier.req('POST', `/couriers/${ali}/settle`, { ...body, id: newId(), expected: 0 })).body.error).toBe('NOTHING_TO_SETTLE');
    expect(await expected()).toBe(cash0 + total - 500);
    const after = await day();
    expect(after.net).toBe(day0.net + 3 * total);
    expect(after.cash).toMatchObject({ courier: -500, in: day0.cash.in, expected: day0.cash.expected + total - 500 });

    // Hesap kapandıktan sonra düzeltme kasadan yapılır.
    const bills = await h.owner.get('/bills');
    const cashBill = bills.find((x: { methods: string[] }) => x.methods.length === 1 && x.methods[0] === 'Nakit');
    const p = (await h.owner.get(`/bills/${cashBill.id}`)).payments[0];
    await h.owner.post(`/bills/${cashBill.id}/payments/${p.id}/change`, { id: newId(), methodId: 'pay-card' });
    expect(await expected()).toBe(cash0 - 500);
    expect((await cashier.get<CourierAccount>(`/couriers/${ali}/account`)).expected).toBe(0);
  });

  it('gün kuryede para varken kapanırsa tutar ertesi güne doğru geçer', async () => {
    const total = priceOf('Adana kebap');
    const id = await open();
    await cashier.post('/deliveries/assign', { orderIds: [id], courierId: ali, leave: true });
    await courier.post(`/deliveries/${id}/deliver`, pay(total));
    const s = await expected();
    await h.owner.post(`/cash/sessions/${session}/close`, { counted: s });
    const before = await day();
    expect(before.cash).toMatchObject({ expected: s, counted: s, difference: 0 });
    await h.owner.post('/cash/day/close', { id: newId(), print: false, carryOpen: true });
    expect((await cashier.req('POST', `/couriers/${ali}/settle`, { id: newId(), received: total, expected: total })).body.error).toBe('SESSION_NEEDED');
    const [reg] = await h.owner.get('/registers');
    await h.owner.post('/cash/sessions', { id: newId(), registerId: reg.id, openingFloat: 10_000 });
    await cashier.post(`/couriers/${ali}/settle`, { id: newId(), received: total, expected: total });
    expect(await expected()).toBe(10_000 + total);
    expect((await day()).cash).toMatchObject({ opening: 10_000, sales: 0, courier: total, expected: 10_000 + total });
  });

  it('kurye adı yalnız teslim ekranından yazılır, tekrar gelen teslim ikinci ödeme açmaz', async () => {
    const total = priceOf('Adana kebap');
    const id = await open();
    await cashier.post(`/orders/${id}/settle`, { billId: newId(), payments: [{ id: newId(), methodId: 'pay-cash', amount: total, courierId: ali }], expectedTotal: total });
    expect(h.server.app.db.select().from(payments).all().at(-1)!.courierId).toBeNull();
    const again = await open();
    await cashier.post('/deliveries/assign', { orderIds: [again], courierId: ali, leave: true });
    const body = pay(total);
    await courier.post(`/deliveries/${again}/deliver`, body);
    await courier.post(`/deliveries/${again}/deliver`, body);
    expect((await cashier.get<CourierAccount>(`/couriers/${ali}/account`)).expected).toBe(total);
    expect(h.server.app.db.select().from(deliveries).where(eq(deliveries.orderId, again)).get()!.status).toBe('delivered');
  });
});

describe('gel-al', () => {
  it('satış ekranından açılan gel-al listede görünür ve tek adımda ödenip teslim edilir', async () => {
    const id = newId();
    await cashier.post('/orders', { id, type: 'takeaway' });
    await cashier.post(`/orders/${id}/lines`, { lines: [{ id: newId(), productId: idOf('Adana kebap') }] });
    await cashier.post(`/orders/${id}/send`, {});
    const c = await card(cashier, id);
    expect(c).toMatchObject({ type: 'takeaway', status: 'new' });
    expect((await cashier.req('POST', '/deliveries/assign', { orderIds: [id], courierId: ali })).body.error).toBe('DELIVERY_MOVED');
    await cashier.post(`/deliveries/${id}/move`, { status: 'ready' });
    const s = await expected();
    await cashier.post(`/deliveries/${id}/deliver`, { ...pay(c.total), receipt: true });
    expect(await card(cashier, id)).toMatchObject({ status: 'delivered', paid: true, locked: false });
    expect(await expected()).toBe(s + c.total);
  });
});
