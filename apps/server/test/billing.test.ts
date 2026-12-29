import type { BillView, CatalogView, CustomerView, DayView, FloorView, OrderView, Quote, SessionView } from '@ubipos/contracts';
import { newId, splitEven, sum } from '@ubipos/core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type Client, type Harness, harness } from './helpers.ts';

let h: Harness;
let o: Client;
let cat: CatalogView;
beforeAll(async () => {
  h = await harness({ areas: [{ name: 'Salon', tables: 60 }] });
  o = h.owner;
  cat = await o.get('/catalog');
});
afterAll(() => h.close());

const p = (name: string) => cat.products.find((x) => x.name === name)!;
const price = (name: string) => p(name).portions.find((x) => x.isDefault)!.price;
let n = 0;
const open = async (lines: [string, number][] = [], c: Client = o) => {
  const floor = await o.get<FloorView>('/floor');
  const t = floor.tables.filter((x) => x.state === 'free')[n++ % 5]!;
  const x = await c.post<OrderView>('/orders', { id: newId(), type: 'dine_in', tableId: t.id, guests: 2 });
  return lines.length ? c.post<OrderView>(`/orders/${x.id}/lines`, { lines: lines.map(([name, qty]) => ({ id: newId(), productId: p(name).id, qty })) }) : x;
};
const pay = (methodId: string, amount: number, extra: object = {}) => ({ id: newId(), methodId, amount, ...extra });
const settle = (id: string, expectedTotal: number, payments: object[], extra: object = {}, c: Client = o) => c.req('POST', `/orders/${id}/settle`, { billId: newId(), expectedTotal, payments, ...extra });
const seed = (s: number) => () => {
  s = (s * 1664525 + 1013904223) % 4294967296;
  return s / 4294967296;
};

describe('ödeme', () => {
  it('karışık ödeme, para üstü ve bahşiş; masa boşalır, gönderilmemiş ürün mutfağa gider', async () => {
    const x = await open([['Adana kebap', 1000], ['Künefe', 1000]]);
    const total = x.due.total;
    const r = await settle(x.id, total, [pay('pay-card', 40_000), pay('pay-cash', total - 40_000, { tendered: 50_000, tip: 1000 })]);
    expect(r.body).toMatchObject({ closed: true, orderClosed: true, change: 50_000 - (total - 40_000) - 1000 });
    const b = await o.get<BillView>(`/bills/${r.body.billId}`);
    expect(b).toMatchObject({ status: 'paid', total, paid: total, tips: 1000 });
    expect(sum(b.taxes.map((t) => t.gross))).toBe(total);
    expect((await o.get('/kitchen')).tickets.some((t: any) => t.orderId === x.id)).toBe(true);
    expect((await o.get<FloorView>('/floor')).tables.find((t) => t.id === x.tableId)?.state).toBe('free');
  });
  it('ekrandaki tutar eskimişse durur; aynı ödeme iki kez gelirse bir kez işlenir', async () => {
    const x = await open([['Künefe', 1000]]);
    expect((await settle(x.id, 1, [pay('pay-cash', 1)])).body).toMatchObject({ error: 'TOTAL_CHANGED', params: { total: x.due.total } });
    const body = { billId: newId(), expectedTotal: x.due.total, payments: [pay('pay-cash', x.due.total)] };
    const [a, b] = await Promise.all([o.req('POST', `/orders/${x.id}/settle`, body), o.req('POST', `/orders/${x.id}/settle`, body)]);
    expect([a.status, b.status]).toEqual([200, 200]);
    expect((await o.get<BillView>(`/bills/${body.billId}`)).payments).toHaveLength(1);
  });
  it('eksik, fazla ve yetersiz nakit reddedilir', async () => {
    const x = await open([['Künefe', 1000]]);
    const t = x.due.total;
    expect((await settle(x.id, t, [pay('pay-cash', t - 1)])).body.error).toBe('UNDERPAID');
    expect((await settle(x.id, t, [pay('pay-cash', t + 1)])).body.error).toBe('OVERPAID');
    expect((await settle(x.id, t, [pay('pay-cash', t, { tendered: t - 1 })])).body.error).toBe('TENDERED_LOW');
  });
  it('üçe bölünen hesap parça parça ödenir ve kuruş kaybolmaz', async () => {
    const x = await open([['Künefe', 1000]]);
    await o.post(`/orders/${x.id}/discount`, { discount: { kind: 'amount', amount: 1 }, reason: 'küsurat' });
    let left = x.due.total - 1;
    const parts = splitEven(left, 3);
    for (const [i, amount] of parts.entries()) {
      const r = await settle(x.id, left, [pay(i ? 'pay-card' : 'pay-cash', amount)], { allowPartial: true });
      left -= amount;
      expect(r.body).toMatchObject({ closed: i === 2, remaining: left });
    }
  });
  it('ürüne göre bölünen hesapların toplamı, bölünmemiş hesaba eşittir (rastgele 25 deneme)', async () => {
    const rnd = seed(42);
    const names = ['Adana kebap', 'Künefe', 'Ayran', 'Çay'];
    for (let k = 0; k < 25; k++) {
      const x = await open(names.slice(0, 2 + Math.floor(rnd() * 3)).map((name) => [name, (1 + Math.floor(rnd() * 6)) * 500]));
      const base = x.due.total;
      const off = Math.floor(rnd() * base * 0.4) + 1;
      const v = await o.post<OrderView>(`/orders/${x.id}/discount`, { discount: { kind: 'amount', amount: off }, reason: 't' });
      expect(v.due.total).toBe(base - off);
      let paid = 0;
      for (const l of v.lines) {
        const half = l.qty > 500 ? Math.floor(l.qty / 1000) * 500 || 500 : l.qty;
        for (const qty of [half, l.qty - half].filter((q) => q > 0)) {
          const q = await o.get<Quote>(`/orders/${x.id}/quote?lines=${l.id}:${qty}`);
          const r = await settle(x.id, q.remaining, q.remaining ? [pay('pay-cash', q.remaining)] : [], { selection: [{ lineId: l.id, qty }], printReceipt: false });
          expect(r.status, JSON.stringify(r.body)).toBe(200);
          paid += q.remaining;
        }
      }
      expect(paid).toBe(base - off);
      expect((await o.get<OrderView>(`/orders/${x.id}`)).status).toBe('closed');
    }
  }, 60_000);
  it('yüzde indirimli ve ikramlı hesap; ikram ciroya girmez', async () => {
    const x = await open([['Künefe', 2000], ['Çay', 1000]]);
    await o.post(`/orders/${x.id}/send`);
    await o.post(`/orders/${x.id}/lines/${x.lines.find((l) => l.name === 'Çay')!.id}/comp`, { reason: 'ikram' });
    const v = await o.post<OrderView>(`/orders/${x.id}/discount`, { discount: { kind: 'percent', bp: 1000 }, reason: 'öğrenci' });
    expect(v.due.total).toBe(Math.round(price('Künefe') * 2 * 0.9));
    const r = await settle(x.id, v.due.total, [pay('pay-cash', v.due.total)]);
    expect(await o.get<BillView>(`/bills/${r.body.billId}`)).toMatchObject({ comps: price('Çay'), total: v.due.total });
  });
  it('tamamı ikram olan hesap ödemesiz kapanır', async () => {
    const x = await open([['Çay', 1000]]);
    await o.post(`/orders/${x.id}/send`);
    await o.post(`/orders/${x.id}/lines/${x.lines[0]!.id}/comp`, { reason: 'ikram' });
    expect((await settle(x.id, 0, [])).body).toMatchObject({ closed: true, orderClosed: true });
  });
});

describe('düzeltme ve iade', () => {
  it('yanlış ödeme türü düzeltilir, iki kayıt da kalır', async () => {
    const x = await open([['Künefe', 1000]]);
    const r = await settle(x.id, x.due.total, [pay('pay-cash', x.due.total)]);
    const b = await o.get<BillView>(`/bills/${r.body.billId}`);
    const c = await o.post<BillView>(`/bills/${b.id}/payments/${b.payments[0]!.id}/change`, { id: newId(), methodId: 'pay-card' });
    expect(c.payments.map((x) => [x.kind, x.amount])).toEqual([['cash', b.total], ['cash', -b.total], ['card', b.total]]);
    expect(c.paid).toBe(b.total);
    expect((await o.req('POST', `/bills/${b.id}/payments/${b.payments[0]!.id}/change`, { id: newId(), methodId: 'pay-card' })).body.error).toBe('PAYMENT_REVERSED');
  });
  it('parça parça iade toplamı aşmaz ve vergi eksi yazılır', async () => {
    const x = await open([['Künefe', 3000]]);
    await o.post(`/orders/${x.id}/discount`, { discount: { kind: 'amount', amount: 1 }, reason: '' });
    const total = x.due.total - 1;
    const r = await settle(x.id, total, [pay('pay-card', total)]);
    const b = await o.get<BillView>(`/bills/${r.body.billId}`);
    let back = 0;
    for (let i = 0; i < 3; i++) back += (await o.post<BillView>(`/bills/${b.id}/refund`, { id: newId(), lines: [{ id: b.lines[0]!.id, qty: 1000 }], methodId: 'pay-card', reason: 'bozuk' })).total;
    expect(back).toBe(-total);
    expect((await o.get<BillView>(`/bills/${b.id}`)).status).toBe('refunded');
    expect((await o.req('POST', `/bills/${b.id}/refund`, { id: newId(), methodId: 'pay-card', reason: 'x' })).status).toBe(409);
  });
});

describe('cari hesap', () => {
  it('limit kapalıysa yazılmaz; limit açılınca yazılır, tahsilat düşer, silme bakiye varken olmaz', async () => {
    const id = newId();
    const base = { name: 'Kemal Öztürk', phones: ['0532 123 45 67'], addresses: [] };
    await o.put(`/customers/${id}`, base);
    const x = await open([['Künefe', 1000]]);
    const t = x.due.total;
    expect((await settle(x.id, t, [pay('pay-account', t)])).body.error).toBe('CUSTOMER_REQUIRED');
    expect((await settle(x.id, t, [pay('pay-account', t)], { customerId: id })).body.error).toBe('ACCOUNT_CLOSED');
    await o.put(`/customers/${id}`, { ...base, creditLimit: t });
    expect((await settle(x.id, t, [pay('pay-account', t)], { customerId: id })).status).toBe(200);
    expect((await o.get('/customers?q=5321234567'))[0]).toMatchObject({ id, balance: t, phone: '0532 123 45 67' });
    expect((await o.get('/customers?q=0532 123'))[0]?.id).toBe(id);
    expect((await o.get<CustomerView>(`/customers/${id}`)).orders[0]).toMatchObject({ total: t, items: 'Künefe' });
    expect((await o.req('DELETE', `/customers/${id}`)).body.error).toBe('CUSTOMER_HAS_BALANCE');
    const c = await o.post<CustomerView>(`/customers/${id}/collect`, { id: newId(), methodId: 'pay-cash', amount: t });
    expect(c.balance).toBe(0);
    await o.del(`/customers/${id}`);
    expect(await o.get('/customers?q=Kemal')).toEqual([]);
  });
});

describe('kasa ve gün sonu', () => {
  it('kasa sayımı, gün sonu ve değişmez kayıt', async () => {
    const x = await harness({ sampleMenu: 'cafe' });
    const c = x.owner;
    const menu = await c.get<CatalogView>('/catalog');
    const [reg] = await c.get('/registers');
    const id = newId();
    await c.post('/cash/sessions', { id, registerId: reg.id, openingFloat: 100_000 });
    expect((await c.req('POST', '/cash/sessions', { id: newId(), registerId: reg.id, openingFloat: 0 })).body.error).toBe('SESSION_OPEN');
    const floor = await c.get<FloorView>('/floor');
    const sell = async (method: string, tip = 0) => {
      const ord = await c.post<OrderView>('/orders', { id: newId(), type: 'quick' });
      const v = await c.post<OrderView>(`/orders/${ord.id}/lines`, { lines: [{ id: newId(), productId: menu.products[0]!.id }] });
      await c.post(`/orders/${ord.id}/settle`, { billId: newId(), expectedTotal: v.due.total, payments: [pay(method, v.due.total, { tip })] });
      return v.due.total;
    };
    const cash = await sell('pay-cash', 500);
    const card = await sell('pay-card');
    await c.post(`/cash/sessions/${id}/movements`, { id: newId(), kind: 'expense', amount: 2500, category: 'Market' });
    const s = await c.get<SessionView>(`/cash/sessions/${id}`);
    expect(s.expected).toBe(100_000 + cash + 500 - 2500);
    const table = floor.tables[0]!;
    const waiting = await c.post<OrderView>('/orders', { id: newId(), type: 'dine_in', tableId: table.id });
    expect((await c.req('POST', '/cash/day/close', { id: newId() })).body.error).toBe('SESSIONS_OPEN');
    expect(await c.post(`/cash/sessions/${id}/close`, { counted: s.expected - 100 })).toMatchObject({ difference: -100 });
    expect((await c.req('POST', '/cash/day/close', { id: newId() })).body.error).toBe('ORDERS_OPEN');
    await c.post(`/orders/${waiting.id}/cancel`, { reason: 'kalktı' });
    const day = await c.get<DayView>('/cash/day');
    expect(day.summary).toMatchObject({ net: cash + card, bills: 2, orders: 2, tips: 500, cash: { difference: -100, expenses: 2500 } });
    const z = newId();
    expect(await c.post('/cash/day/close', { id: z })).toMatchObject({ zNumber: 1 });
    expect(await c.post('/cash/day/close', { id: z })).toMatchObject({ zNumber: 1 });
    expect(() => x.server.app.sqlite.exec('update day_closures set z_number = 5')).toThrow(/append_only/);
    await sell('pay-cash');
    await c.post('/cash/day/close', { id: newId() });
    expect((await c.get('/cash/closures')).map((k: any) => [k.zNumber, k.summary.net])).toEqual([[2, cash], [1, cash + card]]);
    await x.server.app.printing.idle();
    expect(x.server.app.sqlite.prepare("select count(*) n from print_jobs where kind = 'z' and state = 'sent'").get()).toEqual({ n: 2 });
    await x.close();
  });
  it('yedek alınır, geri yüklenince o anki kayıtlara dönülür', async () => {
    const x = await harness();
    const c = x.owner;
    const rows = () => x.server.app.sqlite.prepare('select (select count(*) from products) p, (select count(*) from audit_log) a').get();
    const before = rows();
    const f = await c.post('/backups');
    await c.put(`/customers/${newId()}`, { name: 'Sonradan' });
    const { createServer } = await import('../src/server.ts');
    await x.server.app.backup.stage(x.server.app.backup.path(f.name)!);
    await x.server.stop();
    const again = await createServer(x.server.app.config);
    expect(again.app.sqlite.prepare('select (select count(*) from products) p, (select count(*) from audit_log) a').get()).toEqual(before);
    expect(again.app.sqlite.prepare('select count(*) n from customers').get()).toEqual({ n: 0 });
    await again.stop();
  });
});

describe('Almanya profili', () => {
  it('TSE yokken eğitim kipidir; yemek %7, içecek %19; parça ödeme kapalıdır', async () => {
    const x = await harness({ country: 'DE', language: 'de' });
    const c = x.owner;
    const menu = await c.get<CatalogView>('/catalog');
    const food = menu.products.find((q) => q.taxClass === 'food')!;
    const drink = menu.products.find((q) => q.taxClass === 'soft_drink')!;
    const ord = await c.post<OrderView>('/orders', { id: newId(), type: 'quick' });
    const v = await c.post<OrderView>(`/orders/${ord.id}/lines`, { lines: [food, drink].map((q) => ({ id: newId(), productId: q.id })) });
    expect((await settle(ord.id, v.due.total, [pay('pay-cash', 1)], { allowPartial: true }, c)).body.error).toBe('PARTIAL_NOT_ALLOWED');
    const r = await settle(ord.id, v.due.total, [pay('pay-cash', v.due.total)], {}, c);
    const b = await c.get<BillView>(`/bills/${r.body.billId}`);
    expect(b.training).toBe(true);
    expect(b.taxes.map((t) => t.rateBp)).toEqual([1900, 700]);
    expect((await c.get<DayView>('/cash/day')).training).toBe(true);
    await x.close();
  });
});
