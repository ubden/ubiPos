import type { BillView, FiscalView, OrderView } from '@ubipos/contracts';
import { newId } from '@ubipos/core';
import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Ctx } from '../src/kernel/app.ts';
import { type HuginAdapter, huginCall } from '../src/integrations/fiscal/hugin.ts';
import { fiscalConfig } from '../src/integrations/fiscal/config.ts';
import { auditLog } from '../src/modules/system/schema.ts';
import { fakeHugin, till } from './fiscal-fakes.ts';
import { type Client, type Harness, harness } from './helpers.ts';

let h: Harness;
let o: Client;
type Till = Awaited<ReturnType<typeof till>>;
let t: Till;
let hugin: Awaited<ReturnType<typeof fakeHugin>>;
const PAIR = { address: '127.0.0.1', softwareId: '1234567890', hardwareId: 'AA:BB:CC:DD:EE:FF' };

beforeEach(async () => {
  h = await harness();
  o = h.owner;
  t = await till(h);
  hugin = await fakeHugin();
  await o.post('/fiscal/hugin/pair', { ...PAIR, port: hugin.port });
  await o.put('/fiscal/adapter', { adapter: 'tr-hugin' });
  (h.server.app.fiscal.adapter as HuginAdapter).finishDelay = 5;
});
afterEach(async () => {
  await h.close();
  await hugin.close();
});

const open = (lines: [string, number][] = [['Adana kebap', 1000]]) => t.open(lines);
const pay: Till['pay'] = (...a) => t.pay(...a);
const settle: Till['settle'] = (...a) => t.settle(...a);
const status = () => t.status();
const add = (x: OrderView) => t.add(x, [['Künefe', 1000]]);

describe('Hugin PC Link', () => {
  it('nakit ve kart satışı: önce cihaz satar, fiş numarası hesaba yazılır', async () => {
    const x = await open([['Adana kebap', 2000], ['Künefe', 1000]]);
    const r = await settle(x, [pay('pay-card', x.due.total - 10_000), pay('pay-cash', 10_000)]);
    expect(r.body).toMatchObject({ closed: true, orderClosed: true });
    const b = await o.get<BillView>(`/bills/${r.body.billId}`);
    expect(b.fiscal).toMatchObject({ status: 'ok', documentNo: '0001_0001' });
    const { body } = hugin.state.done[0]!;
    expect(hugin.state.headers).toMatchObject({ 'x-softwareid': '1234567890', 'x-hardwareid': 'AA:BB:CC:DD:EE:FF', 'x-serialno': 'FT1234567' });
    expect(body!.saleType).toBe('RECEIPT');
    expect(body!.items.reduce((a: number, i: any) => a + Math.round(Number(i.amount) * 100), 0)).toBe(x.due.total);
    expect(body!.items.every((i: any) => typeof i.amount === 'string' && Number.isInteger(i.vatRate))).toBe(true);
    expect(body!.payments.map((p: any) => p.type).sort()).toEqual(['CASH', 'EFT_POS']);
    expect(await status()).toMatchObject({ pending: [], ready: true, training: false });
  });
  it('kart reddedilirse satış yapılmaz, belge iptal edilir ve sipariş açık kalır', async () => {
    const x = await open();
    hugin.state.finish = ['refuse'];
    const r = await settle(x, [pay('pay-card', x.due.total)]);
    expect(r).toMatchObject({ status: 409, body: { error: 'FISCAL_REFUSED' } });
    expect(r.body.params.detail).toContain('CARD DECLINED');
    expect(hugin.state).toMatchObject({ active: null, sales: 0 });
    expect((await o.get<OrderView>(`/orders/${x.id}`)).status).toBe('open');
    expect(t.records().map((f) => f.status)).toEqual(['failed']);
    expect((await add(x)).status).toBe(200);
  });
  it('yanıt kaybolursa aynı hesapla yeniden deneme ikinci satış yapmaz', async () => {
    const x = await open();
    const billId = newId();
    hugin.state.finish = ['lost'];
    expect((await settle(x, [pay('pay-card', x.due.total)], { billId })).body.error).toBe('FISCAL_UNKNOWN');
    expect(await status()).toMatchObject({ pending: [{ kind: 'sale', amount: x.due.total }] });
    expect((await o.get('/cash/day')).issues.fiscalPending).toBe(1);
    // Sonuç belli olana kadar sipariş değişmez, başka hesapla ödenmez, birleştirilmez.
    expect((await add(x)).body.error).toBe('FISCAL_PENDING');
    expect((await settle(x, [pay('pay-cash', x.due.total)])).body.error).toBe('FISCAL_PENDING');
    const other = await open();
    expect((await o.req('POST', `/orders/${other.id}/move`, { tableId: x.tableId, ifOccupied: 'merge' })).body.error).toBe('FISCAL_PENDING');
    expect((await o.req('PUT', '/fiscal/adapter', { adapter: 'none' })).body.error).toBe('FISCAL_PENDING');

    const again = await settle(x, [pay('pay-card', x.due.total)], { billId });
    expect(again.body).toMatchObject({ billId, closed: true });
    expect(hugin.state.sales).toBe(1);
    expect(hugin.state.charges).toHaveLength(1);
    expect((await o.get<BillView>(`/bills/${billId}`)).payments).toHaveLength(1);
    expect((await status()).pending).toEqual([]);
  });
  it('aynı istek aynı anda iki kez gelirse cihaz bir kez satar', async () => {
    const x = await open();
    const body = { billId: newId(), expectedTotal: x.due.total, payments: [pay('pay-cash', x.due.total)] };
    const all = await Promise.all([1, 2, 3].map(() => o.req('POST', `/orders/${x.id}/settle`, body)));
    expect(all.map((r) => r.status)).toEqual([200, 200, 200]);
    expect(hugin.state.sales).toBe(1);
    expect((await o.get<BillView>(`/bills/${body.billId}`)).payments).toHaveLength(1);
  });
  it('cihaz kapalıyken satış yapılmaz; açılınca aynı ödeme geçer', async () => {
    const x = await open();
    const billId = newId();
    await hugin.close();
    expect((await settle(x, [pay('pay-cash', x.due.total)], { billId })).body.error).toBe('FISCAL_OFFLINE');
    expect((await status()).pending).toEqual([]);
    await hugin.reopen();
    expect((await settle(x, [pay('pay-cash', x.due.total)], { billId })).body.closed).toBe(true);
  });
  it('409: başkasının açık belgesine dokunulmaz, kendi yarım belgemiz iptal edilir', async () => {
    const x = await open();
    hugin.state.active = { documentId: 'baska', cards: [] };
    expect((await settle(x, [pay('pay-cash', x.due.total)])).body.error).toBe('FISCAL_BUSY');
    expect(hugin.state.active?.documentId).toBe('baska');
    h.server.app.fiscal.adapter && (h.server.app.fiscal.adapter as HuginAdapter).abandoned.add('baska');
    expect((await settle(x, [pay('pay-cash', x.due.total)])).body.closed).toBe(true);
    expect(hugin.state.done[0]).toMatchObject({ documentId: 'baska', documentStatus: 'CANCELLED' });
  });
  it('iki kartla ödeme: ikinci kart reddedilirse birincisi iptal edilir', async () => {
    const x = await open();
    const half = Math.floor(x.due.total / 2);
    hugin.state.cards = ['ok', 'refuse'];
    expect((await settle(x, [pay('pay-card', half), pay('pay-card', x.due.total - half)])).body.error).toBe('FISCAL_REFUSED');
    expect(hugin.state.charges).toMatchObject([{ void: true }]);
    expect((await settle(x, [pay('pay-card', half), pay('pay-card', x.due.total - half)])).body.closed).toBe(true);
    expect(hugin.state.charges.filter((c) => !c.void)).toHaveLength(2);
  });
  it('kart çekildi, kâğıt bitti: kart ikinci kez çekilmeden fiş tamamlanır', async () => {
    const x = await open();
    const billId = newId();
    hugin.state.finish = ['paper', 'paper', 'paper'];
    expect((await settle(x, [pay('pay-card', x.due.total)], { billId })).body.error).toBe('FISCAL_UNFINISHED');
    expect((await status()).pending).toHaveLength(1);
    expect((await settle(x, [pay('pay-card', x.due.total)], { billId })).body.closed).toBe(true);
    expect(hugin.state).toMatchObject({ sales: 1 });
    expect(hugin.state.charges).toHaveLength(1);
  });
  it('cihaz sattı ama yerel kayıt patladı: kayıt bekler, yeniden denemede cihaza gidilmez', async () => {
    const x = await open();
    const billId = newId();
    // Cihaz beklerken hesap numarası kapılıyormuş gibi yerel kayıt engellenir.
    hugin.state.onFinish = async () => {
      h.server.app.sqlite.exec("CREATE TRIGGER t_fail BEFORE UPDATE ON bills BEGIN SELECT RAISE(ABORT, 'disk'); END");
    };
    expect((await settle(x, [pay('pay-cash', x.due.total)], { billId })).body.error).toBe('FISCAL_NOT_SAVED');
    hugin.state.onFinish = null;
    h.server.app.sqlite.exec('DROP TRIGGER t_fail');
    expect((await status()).pending[0]?.error).toContain('disk');
    const calls = hugin.state.log.length;
    expect((await settle(x, [pay('pay-cash', x.due.total)], { billId })).body.closed).toBe(true);
    expect(hugin.state.log.length).toBe(calls);
    expect(hugin.state.sales).toBe(1);
  });
  it('yarım kalan kayıt kasiyerce çözülür: sorgula, satış yapıldı, satış yapılmadı', async () => {
    const pendingOf = async () => (await status()).pending[0]!;
    const a = await open();
    hugin.state.finish = ['lost'];
    await settle(a, [pay('pay-cash', a.due.total)]);
    expect(await o.post(`/fiscal/records/${(await pendingOf()).id}/resolve`, { action: 'check' })).toMatchObject({ status: 'ok', unknown: false });
    expect((await o.get<OrderView>(`/orders/${a.id}`)).status).toBe('closed');

    const lose = async () => {
      const x = await open();
      hugin.state.finish = ['lost'];
      await settle(x, [pay('pay-cash', x.due.total)]);
      // Araya giren satışlar yüzünden cihaz bu belgeyi artık bilmiyor.
      hugin.state.done = [];
      const p = await pendingOf();
      expect(await o.post(`/fiscal/records/${p.id}/resolve`, { action: 'check' })).toMatchObject({ status: 'pending', unknown: true });
      return { x, p };
    };
    const b = await lose();
    expect(await o.post(`/fiscal/records/${b.p.id}/resolve`, { action: 'sold', documentNo: '0001_0077', reason: 'fiş elde' })).toMatchObject({ status: 'ok', documentNo: '0001_0077' });
    expect((await o.get<OrderView>(`/orders/${b.x.id}`)).status).toBe('closed');
    const c = await lose();
    expect(await o.post(`/fiscal/records/${c.p.id}/resolve`, { action: 'not_sold', reason: 'fiş çıkmadı' })).toMatchObject({ status: 'failed' });
    expect((await o.get<OrderView>(`/orders/${c.x.id}`)).status).toBe('open');
    expect((await add(c.x)).status).toBe(200);
    expect(h.server.app.db.select().from(auditLog).where(eq(auditLog.action, 'fiscal.resolve')).all().map((r) => (r.details as any).action)).toEqual(['check', 'sold', 'not_sold']);

    const waiter = await h.staff('waiter', 'Can', '2222');
    expect((await waiter.req('POST', `/fiscal/records/${c.p.id}/resolve`, { action: 'sold' })).body).toMatchObject({ error: 'FORBIDDEN', permission: 'cash.day_close' });
  });
  it('sunucu yeniden başlayınca bekleyen satış listede kalır ve çözülür', async () => {
    const x = await open();
    hugin.state.finish = ['lost'];
    await settle(x, [pay('pay-cash', x.due.total)]);
    h.server.app.fiscal.start();
    const [p] = (await status()).pending;
    expect(p).toMatchObject({ userName: 'Ayşe', amount: x.due.total });
    expect((await o.post(`/fiscal/records/${p!.id}/resolve`, { action: 'check' })).status).toBe('ok');
  });
  it('parçalı ödeme: nakit parça alınır, kart parçası hesabın sonuna kalır', async () => {
    const x = await open();
    expect((await settle(x, [pay('pay-card', 1000)], { allowPartial: true })).body.error).toBe('FISCAL_PARTIAL_CARD');
    expect((await settle(x, [pay('pay-cash', 1000)], { allowPartial: true })).body).toMatchObject({ closed: false });
    expect(hugin.state.sales).toBe(0);
    const rest = x.due.total - 1000;
    expect((await o.req('POST', `/orders/${x.id}/settle`, { billId: newId(), expectedTotal: rest, payments: [pay('pay-card', rest)] })).body.closed).toBe(true);
    expect(hugin.state.done[0]!.body!.payments).toMatchObject([{ type: 'CASH', amount: '10.00' }, { type: 'EFT_POS' }]);
    expect((await o.get('/bootstrap')).venue.collectAll).toBe(true);
  });
  it('iade: kartın tamamı iptal, kısmi iade ancak gün sonundan sonra; nakit iade yalnız kayıt', async () => {
    const x = await open([['Künefe', 2000]]);
    const sale = await settle(x, [pay('pay-card', x.due.total)]);
    const bill = await o.get<BillView>(`/bills/${sale.body.billId}`);
    const part = { lines: [{ id: bill.lines[0]!.id, qty: 1000 }], reason: 'soğuk' };
    expect((await o.req('POST', `/bills/${bill.id}/refund`, { id: newId(), methodId: 'pay-card', ...part })).body.error).toBe('FISCAL_REFUND_PARTIAL');
    const id = newId();
    const back = await o.post<BillView>(`/bills/${bill.id}/refund`, { id, methodId: 'pay-card', reason: 'yanlış' });
    expect(back.total).toBe(-bill.total);
    expect(hugin.state.charges[0]).toMatchObject({ void: true });
    expect((await o.post<BillView>(`/bills/${bill.id}/refund`, { id, methodId: 'pay-card', reason: 'yanlış' })).id).toBe(id);
  });
  it('gün sonu Z raporunu tetikler; alınamazsa listelenir ve yeniden denenir', async () => {
    const x = await open();
    await settle(x, [pay('pay-cash', x.due.total)]);
    hugin.state.zFails = true;
    await o.post('/cash/day/close', { id: newId(), print: false });
    await h.server.app.fiscal.idle();
    const [f] = (await status()).failed;
    expect(f).toMatchObject({ kind: 'day_close' });
    expect((await o.get('/cash/day')).issues.fiscalPending).toBe(1);
    hugin.state.zFails = false;
    expect(await o.post(`/fiscal/records/${f!.id}/resolve`, { action: 'check' })).toMatchObject({ status: 'ok', documentNo: '1' });
    expect((await o.get('/cash/day')).issues.fiscalPending).toBe(0);
  });
  it('sertifika değişirse hiçbir veri gitmez; yeniden eşleme açıkça istenir', async () => {
    const { port } = hugin;
    await hugin.close();
    const thief = await fakeHugin('b');
    const link = { ...fiscalConfig(h.server.app).hugin!, port: thief.port };
    await expect(huginCall(link, 'GET', '/v1/settings')).rejects.toMatchObject({ code: 'FISCAL_CERT_CHANGED', certain: true });
    expect(thief.state.log).toEqual([]);
    expect((await o.req('POST', '/fiscal/hugin/pair', { ...PAIR, port: thief.port })).body.error).toBe('FISCAL_CERT_CHANGED');
    expect((await o.post<FiscalView>('/fiscal/hugin/pair', { ...PAIR, port: thief.port, replace: true })).hugin?.fingerprint).not.toBe(link.fingerprint);
    await thief.close();
    await hugin.reopen();
    expect(hugin.port).toBe(port);
  });
  it('bağlantı sınaması cihaz bilgisini verir; kodu olmayan ödeme türü cihaza gitmez', async () => {
    expect(await o.post('/fiscal/test')).toMatchObject({ serial: 'FT1234567' });
    const x = await open();
    expect((await settle(x, [pay('pay-transfer', x.due.total)])).body).toMatchObject({ error: 'FISCAL_METHOD' });
    expect(hugin.state.log).not.toContain('POST /v1/documents');
    await o.put('/fiscal/register-options', { printCopy: false, paymentTypes: { transfer: 'BANK_TRANSFER', account: '', platform: '' } });
    expect((await settle(x, [pay('pay-transfer', x.due.total)])).body.closed).toBe(true);
    expect(hugin.state.done[0]!.body!.payments).toEqual([{ type: 'BANK_TRANSFER', amount: expect.any(String) }]);
  });
});

describe('sınama modu (yazarkasa)', () => {
  it('çevrimdışıyken satış yapılmaz, geri gelince aynı ödeme geçer', async () => {
    await o.put('/fiscal/adapter', { adapter: 'simulator' });
    await o.put('/fiscal/simulator', { offline: true, failPercent: 0 });
    const x = await open();
    const billId = newId();
    expect((await settle(x, [pay('pay-cash', x.due.total)], { billId })).body.error).toBe('FISCAL_OFFLINE');
    await o.put('/fiscal/simulator', { offline: false, failPercent: 0 });
    expect((await settle(x, [pay('pay-cash', x.due.total)], { billId })).body.closed).toBe(true);
    expect(new Ctx(h.server.app).app.fiscal.receiptBlocks(new Ctx(h.server.app), billId)).toMatchObject({ isFiscal: false, blocks: [{ v: expect.stringContaining('0001_0001') }] });
  });
  it('arıza oranı yüksekken bile hiçbir hesap iki kez satılmaz', async () => {
    await o.put('/fiscal/adapter', { adapter: 'simulator' });
    await o.put('/fiscal/simulator', { offline: false, failPercent: 60 });
    const x = await open();
    const billId = newId();
    for (let i = 0; i < 60; i++) if ((await settle(x, [pay('pay-cash', x.due.total)], { billId })).body.closed) break;
    const ok = t.records().filter((r) => r.status === 'ok');
    expect(ok).toHaveLength(1);
    expect((await o.get<BillView>(`/bills/${billId}`)).payments).toHaveLength(1);
  });
});
