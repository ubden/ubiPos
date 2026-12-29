import type { BillView, FiscalTrial, FiscalView, Quote } from '@ubipos/contracts';
import { newId } from '@ubipos/core';
import { eq } from 'drizzle-orm';
import { afterEach, describe, expect, it } from 'vitest';
import { fiscalConfig, patchConfig } from '../src/integrations/fiscal/config.ts';
import type { FiskalyAdapter } from '../src/integrations/fiscal/fiskaly.ts';
import { fiscalOutages, fiscalRecords } from '../src/integrations/fiscal/schema.ts';
import { fiscalTodo, validUntil } from '../src/integrations/fiscal/todo.ts';
import { Ctx } from '../src/kernel/app.ts';
import { auditLog } from '../src/modules/system/schema.ts';
import { CERTS, fakeEpson, fakeFiskaly, till } from './fiscal-fakes.ts';
import { type Client, type Harness, harness } from './helpers.ts';

let h: Harness;
let o: Client;
let t: Awaited<ReturnType<typeof till>>;
const closers: (() => Promise<void>)[] = [];
const start = async () => {
  h = await harness({ country: 'DE', language: 'de' });
  o = h.owner;
  t = await till(h);
  closers.push(h.close);
};
afterEach(async () => {
  for (const close of closers.splice(0).reverse()) await close().catch(() => {});
});


const names = () => {
  const food = t.cat.products.find((p) => p.taxClass === 'food')!.name;
  const drink = t.cat.products.find((p) => p.taxClass === 'soft_drink')!.name;
  return { food, drink };
};
const idle = () => h.server.app.fiscal.idle();
const blocks = (job: { document: { blocks: { t: string; v?: unknown; l?: unknown; r?: unknown }[] } } | undefined) => job?.document.blocks ?? [];
const text = (job: Parameters<typeof blocks>[0]) => blocks(job).map((b) => [b.v, b.l, b.r].filter((x) => typeof x === 'string').join(' ')).join('\n');
const euro = (s: string) => Math.round(Number(s) * 100);

describe('fiskaly SIGN DE', () => {
  const connect = async (env: 'TEST' | 'LIVE' = 'LIVE') => {
    await start();
    const f = await fakeFiskaly(env);
    closers.push(f.close);
    await o.post('/fiscal/fiskaly/keys', f.keys);
    await o.post('/fiscal/fiskaly/setup');
    await o.put('/fiscal/adapter', { adapter: 'de-fiskaly' });
    h.server.app.fiscal.tse.timeoutMs = 400;
    h.server.app.fiscal.tse.retryMs = 60_000;
    return f;
  };

  it('kurulum adım adım kaydedilir, yarım kalırsa kaldığı yerden sürer, sırlar geri dönmez', async () => {
    await start();
    const f = await fakeFiskaly();
    closers.push(f.close);
    expect((await o.req('POST', '/fiscal/fiskaly/keys', { ...f.keys, apiSecret: 'yanlis' })).body.error).toBe('FISCAL_KEYS');
    expect((await o.req('POST', '/fiscal/fiskaly/keys', { ...f.keys, baseUrl: 'http://ornek.test/api/v2' })).body.error).toBe('VALIDATION');
    let v = await o.post<FiscalView>('/fiscal/fiskaly/keys', f.keys);
    expect(v.fiskaly).toMatchObject({ hasKeys: true, env: 'LIVE', serial: null });
    f.state.failStep = '/admin';
    expect((await o.req('POST', '/fiscal/fiskaly/setup')).body.error).toBe('FISCAL_REFUSED');
    v = await t.status();
    expect(v.fiskaly?.steps.filter((s) => s.done).map((s) => s.key)).toEqual(['keys', 'tss', 'personalized']);
    v = await o.post<FiscalView>('/fiscal/fiskaly/setup');
    expect(v.fiskaly?.steps.every((s) => s.done)).toBe(true);
    expect(f.state.tss.size).toBe(1);
    expect(v.fiskaly?.serial).toBe([...f.state.tss.values()][0]!.serial_number);

    const { fiskaly } = fiscalConfig(h.server.app);
    const all = JSON.stringify([v, await t.status(), (await o.req('GET', '/bootstrap')).body, h.server.app.db.select().from(auditLog).all()]);
    for (const secret of [fiskaly!.apiSecret, fiskaly!.apiKey, fiskaly!.adminPin!, fiskaly!.adminPuk!]) expect(all).not.toContain(secret);
  });
  it('sertifikalı TSE eğitim kipini kaldırır; test ortamı kaldırmaz', async () => {
    await connect('TEST');
    expect((await o.get('/bootstrap')).venue.training).toBe(true);
    await h.close();
    await connect('LIVE');
    expect((await o.get('/bootstrap')).venue.training).toBe(false);
    expect(await o.post('/fiscal/test')).toMatchObject({ serial: expect.stringMatching(/^[0-9a-f]{64}$/) });
  });
  it('sipariş ve ödeme imzalanır; fişte işlem bilgileri ve karekod yer alır', async () => {
    const f = await connect();
    const { food, drink } = names();
    const x = await t.open([[food, 2000], [drink, 1000]]);
    await t.send(x);
    await idle();
    const order = t.records()[0]!;
    expect(order).toMatchObject({ kind: 'order_lines', status: 'ok', processType: 'Bestellung-V1' });
    expect(order.processData!.split('\r')).toHaveLength(2);
    expect(order.processData).toMatch(/^2;"/);
    const r = await t.settle(x, [t.pay('pay-cash', 500), t.pay('pay-card', x.due.total - 500, { tip: 200, tipFor: 'staff' })]);
    const job = await t.receipt(r.body.billId);
    const rec = t.records().find((q) => q.billId === r.body.billId)!;
    const b = await t.bill(r.body.billId);
    const [, vat, paid] = rec.processData!.split('^');
    expect(vat!.split('_').map(euro)).toEqual([b.taxes.find((q) => q.rateBp === 1900)!.gross, b.taxes.find((q) => q.rateBp === 700)!.gross, 0, 0, 200]);
    expect(paid).toMatch(/^5\.00:Bar_[\d.]+:Unbar$/);
    expect([...f.state.tx.values()].map((q) => [q.revision, q.state])).toEqual([[2, 'FINISHED'], [2, 'FINISHED']]);
    const schema = [...f.state.tx.values()][1]!.schema.standard_v1.receipt;
    expect(schema.amounts_per_payment_type.map((p: any) => p.payment_type)).toEqual(['CASH', 'NON_CASH']);
    expect(schema.amounts_per_vat_rate.map((p: any) => p.vat_rate)).toEqual(['NORMAL', 'REDUCED_1', 'SPECIAL_RATE_1', 'SPECIAL_RATE_2', 'NULL']);
    const s = rec.signature as { value: string; serial: string; counter: string };
    expect(text(job)).toContain(s.serial);
    expect(text(job)).toContain(s.value);
    expect(text(job)).toContain('Erste Bestellung');
    const qr = blocks(job).find((q) => q.t === 'qr')!.v as string;
    expect(qr.split(';')).toHaveLength(12);
    expect(qr).toContain(`;${s.counter};`);
    expect(qr).toContain(s.value);
    expect(text(job)).not.toContain('TSE ausgefallen');
    expect(b.training).toBe(false);
  });
  it('gerçek TSE bağlıyken fiş kapatılamaz; deneme ortamında kapatılabilir', async () => {
    for (const env of ['LIVE', 'TEST'] as const) {
      await connect(env);
      const x = await t.open([[names().food, 1000]]);
      await t.send(x);
      const r = await t.settle(x, [t.pay('pay-cash', x.due.total)], { printReceipt: false });
      expect((await o.get('/bootstrap')).venue.receiptRequired).toBe(env === 'LIVE');
      expect(!!(await t.receipt(r.body.billId)), env).toBe(env === 'LIVE');
      await h.close();
    }
  });
  it('ilk satıştan önceki eksikler tamamlandıkça kapanır; TSE değişince bildirim yeniden istenir', async () => {
    await start();
    const open = async () => (await t.status()).todo.filter((x) => !x.done).map((x) => x.key);
    expect(await open()).toEqual(['tse', 'venue', 'business', 'report']);
    const f = await fakeFiskaly();
    closers.push(f.close);
    await o.post('/fiscal/fiskaly/keys', f.keys);
    await o.post('/fiscal/fiskaly/setup');
    await o.put('/fiscal/adapter', { adapter: 'de-fiskaly' });
    const { app } = h.server;
    app.settings.set('venue', { ...app.settings.get('venue'), legalName: 'Weber GmbH', address: 'Hauptstraße 1, 10115 Berlin' });
    const business = { street: 'Hauptstraße 1', zip: '10115', city: 'Berlin', taxNumber: '12/345/67890', purchasedOn: '2027-01-31' };
    await o.put('/fiscal/business', business);
    expect((await t.status()).todo.find((x) => x.key === 'report')).toEqual({ key: 'report', done: false, due: '2027-02-28' });
    expect((await o.req('PUT', '/fiscal/business', { ...business, certId: 'BSI-1234' })).body.error).toBe('VALIDATION');
    const done = { ...business, certId: 'BSI-K-TR-0403-2021', reportedOn: '2027-02-10' };
    await o.put('/fiscal/business', done);
    expect(await t.status()).toMatchObject({ todo: [], business: done });
    expect((await o.req('GET', '/fiscal/documentation')).body.toString()).toMatch(/31\.01\.2027[\s\S]*10\.02\.2027[\s\S]*BSI-K-TR-0403-2021/);

    const { modules } = fiscalConfig(app);
    patchConfig(app, { modules: [...modules, { ...modules[0]!, serial: 'yeni', certId: '' }] });
    expect(await open()).toEqual(['report']);
    await o.put('/fiscal/business', { ...done, certId: '', city: 'Potsdam' });
    expect(await open()).toEqual(['report']);
    await o.put('/fiscal/business', { ...done, certId: '', reportedOn: '2027-03-01' });
    expect(await open()).toEqual([]);
    expect(fiscalConfig(app).modules[0]!.certId).toBe('BSI-K-TR-0403-2021');
  });
  it('sertifikanın bitişi okunur ve yaklaşınca uyarılır', async () => {
    const der = CERTS.a.cert.replace(/-----[^-]+-----|\s/g, '');
    const end = Date.parse('2126-12-04T13:30:05Z');
    expect([CERTS.a.cert, der, Buffer.from(CERTS.a.cert).toString('base64'), `${CERTS.b.cert}\n${CERTS.a.cert}`, 'C'.repeat(1500), ''].map(validUntil)).toEqual([end, end, end, expect.any(Number), null, null]);
    await connect();
    const { app } = h.server;
    patchConfig(app, { modules: fiscalConfig(app).modules.map((m) => ({ ...m, certificate: der })) });
    const at = (now: number) => fiscalTodo(new Ctx(app, null, null, now)).find((x) => x.key === 'certificate');
    expect(at(Date.now())).toEqual({ key: 'certificate', done: true, until: end });
    expect(at(end - 30 * 86_400_000)?.done).toBe(false);
  });
  it('sertifikasız TSE örnek kayıtlarla denenir; satış kaydı açılmaz, bozuk yanıt yakalanır', async () => {
    await connect('TEST');
    expect((await t.status()).canTry).toBe(true);
    const run = () => o.post<FiscalTrial>('/fiscal/try');
    expect(await run()).toMatchObject({ ok: true, steps: [{ key: 'order', failed: [] }, { key: 'sale', failed: [] }, { key: 'refund', failed: [] }] });
    expect(t.records()).toEqual([]);

    const a = h.server.app.fiscal.adapter as FiskalyAdapter;
    const sign = a.sign.bind(a);
    a.sign = async (tx, signal) => ({ ...(await sign(tx, signal)), qr: 'V0;baska-kasa', end: 0, serial: 'baska' });
    expect(await run()).toMatchObject({ ok: false, steps: [{ failed: ['time', 'serial'] }, { failed: ['time', 'serial', 'qr'] }, { failed: ['time', 'serial', 'qr'] }] });
    a.sign = async () => { throw new Error('kapalı'); };
    expect(await run()).toMatchObject({ ok: false, steps: [{ key: 'order', error: 'kapalı' }] });

    await h.close();
    await connect('LIVE');
    expect((await t.status()).canTry).toBe(false);
    expect((await o.req('POST', '/fiscal/try')).body.error).toBe('FISCAL_NOT_AVAILABLE');
  });
  it('gönderilen ürünün iptali eksi miktarlı yeni sipariş kaydıdır; taslak ürün hiç imzalanmaz', async () => {
    await connect();
    const { food } = names();
    const x = await t.open([[food, 3000]]);
    await idle();
    expect(t.records()).toHaveLength(0);
    await t.send(x);
    await o.post(`/orders/${x.id}/lines/${x.lines[0]!.id}/void`, { qty: 1000, reason: 'yanlış' });
    await idle();
    expect(t.records().map((r) => r.processData!.split(';')[0])).toEqual(['3', '-1']);
  });
  it('bölünen hesabın her parçası ayrı belgedir', async () => {
    await connect();
    const { food, drink } = names();
    const x = await t.open([[food, 1000], [drink, 1000]]);
    for (const l of x.lines) {
      const q = await o.get<Quote>(`/orders/${x.id}/quote?lines=${l.id}:1000`);
      const r = await o.req('POST', `/orders/${x.id}/settle`, { billId: newId(), expectedTotal: q.remaining, payments: [t.pay('pay-cash', q.remaining)], selection: [{ lineId: l.id, qty: 1000 }] });
      expect(r.status).toBe(200);
    }
    await idle();
    const sales = t.records().filter((r) => r.kind === 'sale');
    expect(sales).toHaveLength(2);
    expect(sales.map((r) => euro(/\^([\d.]+):Bar$/.exec(r.processData!)![1]!)).reduce((a, b) => a + b)).toBe(x.due.total);
  });
  it('iade ters işaretli yeni belgedir', async () => {
    await connect();
    const { food } = names();
    const x = await t.open([[food, 2000]]);
    const r = await t.settle(x, [t.pay('pay-cash', x.due.total)]);
    const b = await t.bill(r.body.billId);
    const back = await o.post<BillView>(`/bills/${b.id}/refund`, { id: newId(), lines: [{ id: b.lines[0]!.id, qty: 1000 }], methodId: 'pay-cash', reason: 'kalt' });
    await idle();
    const rec = t.records().find((q) => q.billId === back.id)!;
    expect(rec).toMatchObject({ kind: 'refund', status: 'ok' });
    expect(euro(/\^(-[\d.]+):Bar$/.exec(rec.processData!)![1]!)).toBe(back.total);
    // Kapanan hesabın ödeme türü değişmez: imzalanmış belge düzeltilemez.
    expect((await o.req('POST', `/bills/${b.id}/payments/${b.payments[0]!.id}/change`, { id: newId(), methodId: 'pay-card' })).body.error).toBe('BILL_LOCKED');
  });
  it('kesinti: satış durmaz, fişte "TSE ausgefallen" yazar, sonradan imzalanmaz; bağlantı gelince kesinti kapanır', async () => {
    const f = await connect();
    const { food } = names();
    f.state.mode = 'hang';
    const x = await t.open([[food, 1000]]);
    const at = Date.now();
    const r = await t.settle(x, [t.pay('pay-cash', x.due.total)]);
    expect(r.body.closed).toBe(true);
    const job = await t.receipt(r.body.billId);
    expect(Date.now() - at).toBeLessThan(5000);
    expect(text(job)).toContain('TSE ausgefallen');
    expect(blocks(job).some((q) => q.t === 'qr')).toBe(false);
    // Kesinti sürerken yeni satış süre dolmasını beklemez.
    const y = await t.open([[food, 1000]]);
    const s = await t.settle(y, [t.pay('pay-card', y.due.total)]);
    expect(text(await t.receipt(s.body.billId))).toContain('TSE ausgefallen');
    let v = await t.status();
    expect(v.outages).toMatchObject([{ endedAt: null, adapter: 'de-fiskaly' }]);
    expect(v.offlineCount).toBeGreaterThanOrEqual(2);
    expect(v.pending).toEqual([]);
    expect((await o.get('/cash/day')).issues.fiscalPending).toBe(0);

    f.state.mode = 'ok';
    await h.server.app.fiscal.tse.probe();
    v = await t.status();
    expect(v.outages[0]?.endedAt).not.toBeNull();
    const z = await t.open([[food, 1000]]);
    const u = await t.settle(z, [t.pay('pay-cash', z.due.total)]);
    expect(text(await t.receipt(u.body.billId))).not.toContain('TSE ausgefallen');
    expect(t.records().find((q) => q.billId === r.body.billId)!.status).toBe('offline');
    // Bitmemiş işlem modülde açık kalmaz.
    await (h.server.app.fiscal.adapter as FiskalyAdapter).maintain();
    expect([...f.state.tx.values()].filter((q) => q.state === 'ACTIVE')).toEqual([]);
    expect(h.server.app.db.select().from(auditLog).all().map((q) => q.action).filter((q) => q.startsWith('fiscal.outage'))).toEqual(['fiscal.outage', 'fiscal.outage_end']);
  });
  it('sunucu imza beklerken kapandıysa kayıt imzasız kapanır ve fişi basılır', async () => {
    const f = await connect();
    const { food } = names();
    const x = await t.open([[food, 1000]]);
    const r = await t.settle(x, [t.pay('pay-cash', x.due.total)]);
    await idle();
    const { db } = h.server.app;
    db.update(fiscalRecords).set({ status: 'pending' }).where(eq(fiscalRecords.billId, r.body.billId)).run();
    const calls = f.state.log.length;
    h.server.app.fiscal.tse.recover();
    expect(t.records().find((q) => q.billId === r.body.billId)).toMatchObject({ status: 'offline', error: 'RESTART' });
    expect(f.state.log.length).toBe(calls);
  });
  it('TSE dışa aktarması arka planda hazırlanır ve indirilir', async () => {
    await connect();
    (h.server.app.fiscal.adapter as FiskalyAdapter).pollScale = 0.001;
    await o.post('/fiscal/tse-export');
    await expect.poll(async () => (await t.status()).tseExport?.state).toBe('ready');
    const file = await o.req('GET', '/fiscal/tse-export/file');
    expect(file.body.toString()).toBe('TAR');
    expect(file.headers['content-disposition']).toContain('.tar');
  });
});

describe('Epson TSE', () => {
  const connect = async () => {
    await start();
    const e = await fakeEpson();
    closers.push(e.close);
    await o.post('/fiscal/epson/connect', { address: '127.0.0.1', port: e.port });
    await o.post('/fiscal/epson/setup');
    await o.put('/fiscal/adapter', { adapter: 'de-epson' });
    h.server.app.fiscal.tse.timeoutMs = 1000;
    h.server.app.fiscal.tse.retryMs = 60_000;
    return e;
  };
  const sell = async () => {
    const x = await t.open([[names().food, 1000]]);
    const r = await t.settle(x, [t.pay('pay-cash', x.due.total)]);
    await idle();
    return { x, rec: t.records().find((q) => q.billId === r.body.billId)!, billId: r.body.billId as string };
  };

  it('kurulum: PIN üretilir ve saklanır, varsayılan anahtar değişir, sırlar dönmez', async () => {
    const e = await connect();
    const v = await t.status();
    expect(v.epson).toMatchObject({ hasPins: true, development: false });
    expect(v.epson?.steps.every((s) => s.done)).toBe(true);
    expect(e.state.clients).toEqual([v.posSerial]);
    expect(e.state.secret).not.toBe('EPSONKEY');
    const { epson, modules } = fiscalConfig(h.server.app);
    for (const s of [epson!.puk!, epson!.adminPin!, epson!.timeAdminPin!, epson!.secretKey!]) expect(JSON.stringify(v)).not.toContain(`"${s}"`);
    expect(modules[0]).toMatchObject({ adapter: 'de-epson', certificate: 'QUJDREVG', algorithm: 'ecdsa-plain-SHA384' });
    expect((await o.get('/bootstrap')).venue.training).toBe(false);
    expect(await o.post('/fiscal/test')).toMatchObject({ serial: v.epson!.serial });
  });
  it('sipariş ve satış imzalanır; karekod metni kurala uyar', async () => {
    const e = await connect();
    const { rec, billId } = await sell();
    expect(rec.status).toBe('ok');
    expect(e.state.finished.map((f) => f.type)).toEqual(['Bestellung-V1', 'Kassenbeleg-V1']);
    expect(e.state.finished[1]!.data).toBe(rec.processData);
    const qr = String(blocks(await t.receipt(billId)).find((b) => b.t === 'qr')!.v).split(';');
    expect(qr).toHaveLength(12);
    expect(qr.slice(0, 5)).toEqual(['V0', (await t.status()).posSerial, 'Kassenbeleg-V1', rec.processData, rec.documentNo]);
    expect(qr[6]).toMatch(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/);
    expect(qr.slice(8, 10)).toEqual(['ecdsa-plain-SHA384', 'unixTime']);
  });
  it('bağlantı koparsa kesinti olur, eski bağlantı kapatılıp yeniden bağlanılır, yarım işlem kapatılır', async () => {
    const e = await connect();
    await sell();
    e.state.failOnce = { fn: 'FinishTransaction', result: 'TSE1_ERROR_TIMEOUT' };
    expect((await sell()).rec.status).toBe('offline');
    expect(e.state.started.size).toBe(1);
    e.cut();
    await h.server.app.fiscal.maintain();
    expect(e.state.started.size).toBe(0);
    expect(e.state.finished.at(-1)!.data).toMatch(/^AVBelegabbruch\^/);
    await h.server.app.fiscal.tse.probe();
    expect((await sell()).rec.status).toBe('ok');
    expect(e.state.opened).toBeGreaterThan(1);
    expect(h.server.app.db.select().from(fiscalOutages).all().every((x) => x.endedAt)).toBe(true);
  });
  it('boştayken kopan bağlantı satışı kesintiye düşürmez', async () => {
    const e = await connect();
    await sell();
    e.cut();
    expect((await sell()).rec.status).toBe('ok');
    expect((await t.status()).outages).toEqual([]);
  });
  it('oturum düşerse yeniden açılır; öz sınama süresi gelince yapılır', async () => {
    const e = await connect();
    await sell();
    e.state.timeAdmin = null;
    expect((await sell()).rec.status).toBe('ok');
    e.state.untilSelfTest = 3600;
    await h.server.app.fiscal.maintain();
    expect(e.state.log).toContain('RunTSESelfTest');
    expect((await sell()).rec.status).toBe('ok');
  });
  it('dışa aktarma parça parça alınır ve kayıtlar modülden silinmez', async () => {
    const e = await connect();
    await sell();
    await o.post('/fiscal/tse-export');
    await expect.poll(async () => (await t.status()).tseExport?.state).toBe('ready');
    expect((await o.req('GET', '/fiscal/tse-export/file')).body.toString()).toBe('ABCDEF');
    expect(e.state.log).toContain('FinalizeExport');
    await idle();
    expect((await sell()).rec.status).toBe('ok');
  });
  it('geliştirici modülü eğitim kipini kaldırmaz; meşgul modül açıkça söylenir', async () => {
    const e = await connect();
    await o.post('/fiscal/epson/connect', { address: '127.0.0.1', port: e.port, development: true }).catch(() => {});
    h.server.app.fiscal.adapter?.close();
    await expect.poll(async () => (await o.req('POST', '/fiscal/epson/connect', { address: '127.0.0.1', port: e.port, development: true })).status).toBe(200);
    expect((await o.get('/bootstrap')).venue.training).toBe(true);
    e.state.mode = 'inUse';
    expect((await o.req('POST', '/fiscal/epson/connect', { address: '127.0.0.1', port: e.port })).body.error).toBe('FISCAL_BUSY');
  });
});

describe('bağlantı yokken', () => {
  it('hiçbir mali kayıt açılmaz, fiş hemen basılır, uyarı durumu görünür', async () => {
    await start();
    const { food } = names();
    const x = await t.open([[food, 1000]]);
    await t.send(x);
    const r = await t.settle(x, [t.pay('pay-cash', x.due.total)]);
    expect(blocks(await t.receipt(r.body.billId)).length).toBeGreaterThan(0);
    expect(t.records()).toEqual([]);
    expect(await t.status()).toMatchObject({ adapter: 'none', ready: false, training: true, pending: [], failed: [] });
    expect(h.server.app.fiscal.locksBills).toBe(false);
    expect((await o.req('POST', '/fiscal/test')).body.error).toBe('FISCAL_NOT_READY');
    expect((await o.req('PUT', '/fiscal/adapter', { adapter: 'tr-hugin' })).body.error).toBe('FISCAL_NOT_AVAILABLE');
  });
});
