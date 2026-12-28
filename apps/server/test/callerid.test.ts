import { writeFileSync } from 'node:fs';
import { type AddressInfo, createServer as tcp, type Server as TcpServer, type Socket } from 'node:net';
import { join } from 'node:path';
import type { CallerIdView, CallView, ServerEvent } from '@ubipos/contracts';
import { newId } from '@ubipos/core';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { type CallEvent, cleanNumber } from '../src/integrations/callerid/adapter.ts';
import { CidshowSource, dllPathOk } from '../src/integrations/callerid/cidshow.ts';
import { FritzboxSource, fritzAddress } from '../src/integrations/callerid/fritzbox.ts';
import { NetgsmSource, splitJson } from '../src/integrations/callerid/netgsm.ts';
import { flatten, readHook } from '../src/integrations/callerid/webhook.ts';
import { calls } from '../src/modules/customers/schema.ts';
import { type Client, type Harness, harness } from './helpers.ts';

let h: Harness;
const seen: ServerEvent[] = [];
const list = () => h.owner.get<CallView[]>('/calls');
const ring = (e: Partial<CallEvent> = {}) => h.server.app.callerId.receive({ source: 'netgsm', line: '1', number: '05321112233', at: Date.now(), type: 'ringing', raw: null, ...e });
const until = (fn: () => void) => vi.waitFor(fn, { timeout: 8000, interval: 20 });

/** Yerelde çalışan sahte santral; gerçek servise bağlanılmaz. */
async function fakeServer(onClient: (s: Socket, n: number) => void): Promise<{ port: number; sockets: Socket[]; close: () => void }> {
  const sockets: Socket[] = [];
  const server: TcpServer = tcp((s) => {
    s.on('error', () => {});
    sockets.push(s);
    onClient(s, sockets.length);
  });
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
  return { port: (server.address() as AddressInfo).port, sockets, close: () => {
    for (const s of sockets) s.destroy();
    server.close();
  } };
}

beforeAll(async () => {
  h = await harness();
  h.server.app.bus.on((events) => void seen.push(...events));
  h.server.app.callerId.start();
  await h.owner.put(`/customers/${newId()}`, { name: 'Zeynep', phones: ['0532 111 22 33'], addresses: [{ id: newId(), label: 'Ev', text: 'Gül Sk. 5', district: 'Moda', isDefault: true }] });
});
afterAll(() => h.close());

describe('arama kaydı', () => {
  it('müşteri tanınır; haber yalnız paket yöneten rollere gider', () => {
    seen.length = 0;
    ring({ callId: 'a1' });
    const [e] = seen.filter((x) => x.topic === 'calls');
    expect(e).toMatchObject({ type: 'call', data: { number: '0532 111 22 33', status: 'ringing', customer: { name: 'Zeynep', address: 'Gül Sk. 5, Moda' } } });
    expect(e?.to).toContain('role-cashier');
    expect(e?.to).not.toContain('role-courier');
    expect(e?.to).not.toContain('role-waiter');
  });

  it('aynı arama bir kez kaydedilir', async () => {
    const at = Date.now() + 60_000;
    const n = (await list()).length;
    const id = ring({ callId: 'b1', number: '02161112233', at });
    // Aynı kimlik, başka kaynak, numaranın başka yazımı ve kimliksiz tekrar.
    expect(ring({ callId: 'b1', number: '02161112233', at: at + 30_000 })).toBe(id);
    expect(ring({ source: 'webhook', callId: 'w9', number: '+902161112233', line: '0850', at: at + 3000 })).toBe(id);
    expect(ring({ source: 'cidshow', number: '2161112233', line: '2', at: at + 9000 })).toBe(id);
    expect((await list()).length).toBe(n + 1);
    // Birleştirilen ikinci kimliğin haberleri de aynı kayda düşer.
    expect(ring({ source: 'webhook', callId: 'w9', number: null, type: 'answered', at: at + 12_000 })).toBe(id);
    expect((await list()).find((c) => c.id === id)?.status).toBe('answered');
    // On saniyeden sonra kimliksiz gelen yeni aramadır; başka hat da öyle.
    expect(ring({ number: '02161112233', at: at + 40_000 })).not.toBe(id);
    expect(ring({ number: '02161112233', line: '7', at: at + 41_000 })).not.toBe(id);
  });

  it('çalarken kapanan arama cevapsızdır, konuşulan biter; başını duymadığımız yok sayılır', async () => {
    const at = Date.now() + 200_000;
    const missed = ring({ callId: 'm1', number: '02120000001', at });
    ring({ callId: 'm1', number: null, type: 'ended', at: at + 5000 });
    const talked = ring({ callId: 't1', number: '02120000002', at });
    ring({ callId: 't1', type: 'answered', at: at + 5000 });
    ring({ callId: 't1', type: 'ended', at: at + 50_000 });
    expect(ring({ callId: 'none', number: '02120000001', type: 'answered', at: at + 6000 })).toBeNull();
    const by = new Map((await list()).map((c) => [c.id, c.status]));
    expect([by.get(missed as string), by.get(talked as string)]).toEqual(['missed', 'ended']);
  });

  it('gizli numara gizli kalır, deneme araması çalışır, ilgilenilen arama bağlanır', async () => {
    const id = ring({ number: null, callId: 'g1', at: Date.now() + 300_000 }) as string;
    expect((await list()).find((c) => c.id === id)).toMatchObject({ number: null, customer: null });
    await h.owner.post('/callerid/test', {});
    const test = (await list()).find((c) => c.source === 'simulator') as CallView;
    expect(test.customer?.name).toBe('Zeynep');
    const order = newId();
    await h.owner.put(`/deliveries/${order}`, { type: 'delivery', phone: test.number, address: 'Gül Sk. 5', callId: test.id });
    expect((await list()).find((c) => c.id === test.id)).toMatchObject({ orderId: order, handledAt: expect.any(Number) });
  });

  it('saklama süresi dolan aramalar silinir, silinen müşterinin numarası aramalarda kalmaz', async () => {
    const { app } = h.server;
    const old = ring({ number: '02129999999', at: Date.now() - 91 * 86_400_000 });
    const fresh = ring({ number: '02129999998', at: Date.now() - 89 * 86_400_000 });
    app.callerId.cleanup();
    const ids = app.db.select({ id: calls.id }).from(calls).all().map((c) => c.id);
    expect([ids.includes(old as string), ids.includes(fresh as string)]).toEqual([false, true]);
    const customer = newId();
    await h.owner.put(`/customers/${customer}`, { name: 'Cem', phones: ['0212 999 99 98'] });
    await h.owner.del(`/customers/${customer}`);
    expect(app.db.select().from(calls).all().find((c) => c.id === fresh)).toMatchObject({ number: null, normalized: null });
  });
});

describe('webhook', () => {
  let path: string;
  /** Dışarıdan gelen istek: çerez ve komut kimliği yoktur. */
  const hit = (o: { url?: string; method?: 'GET' | 'POST'; body?: string; type?: string; ip?: string } = {}) => h.server.staff.inject({
    method: o.method ?? 'POST', url: o.url ?? path, remoteAddress: o.ip ?? '10.0.0.5', headers: { host: '192.168.1.10:4100', ...(o.type ? { 'content-type': o.type } : {}) }, ...(o.body === undefined ? {} : { payload: o.body }),
  });
  const FORM = 'application/x-www-form-urlencoded';
  const save = (webhook: boolean) => h.owner.put('/callerid', { webhook: { on: webhook }, cidshow: { on: false, dllPath: '' }, netgsm: { on: false, username: '' }, fritzbox: { on: false, host: 'fritz.box' } });
  const count = async (number: string) => (await list()).filter((c) => c.number?.replace(/\D/g, '').endsWith(number)).length;
  beforeAll(async () => {
    await save(true);
    path = (await h.owner.get('/callerid/address')).path;
  });

  it('Verimor, Bulutfon ve telefon uygulaması tanınır; giden arama yok sayılır', async () => {
    expect((await hit({ type: FORM, body: '{}' })).statusCode).toBe(200);
    expect((await hit()).statusCode).toBe(200);
    expect((await h.owner.get<CallerIdView>('/callerid')).webhook.health).toMatchObject({ state: 'ready' });
    await hit({ type: FORM, body: 'event_type=ringing&direction=inbound&caller_id_number=02123205061&destination_number=1001&call_uuid=v-1' });
    await hit({ type: FORM, body: 'event_type=ringing&direction=inbound&caller_id_number=02123205061&destination_number=1002&call_uuid=v-1' });
    await hit({ type: FORM, body: 'event_type=user_hangup&direction=inbound&caller_id_number=02123205061&call_uuid=v-1' });
    expect((await list()).find((c) => c.number?.endsWith('50 61'))?.status).toBe('ringing');
    await hit({ type: FORM, body: 'event_type=hangup&direction=inbound&caller_id_number=02123205061&call_uuid=v-1&answered=false' });
    expect((await list()).find((c) => c.number?.endsWith('50 61'))?.status).toBe('missed');
    await hit({ type: 'application/json', body: JSON.stringify({ event_type: 'call_init', caller: 905321234567, callee: 908508850000, uuid: 'b-1', direction: 'IN' }) });
    await hit({ type: 'application/json', body: JSON.stringify({ event_type: 'call_hangup', caller: 905321234567, uuid: 'b-1', direction: 'IN', talk_duration: 35 }) });
    expect((await list()).find((c) => c.number === '0532 123 45 67')?.status).toBe('ended');
    await hit({ type: FORM, body: 'event_type=ringing&direction=outbound&caller_id_number=1001&call_uuid=v-2' });
    expect(await count('1001')).toBe(0);
    await hit({ method: 'GET', url: `${path}?number=${encodeURIComponent('+90 216 555 44 33')}` });
    expect(await count('2165554433')).toBe(1);
  });

  it('numara yerine değişken adı gelirse kart açılmaz, ekranda söylenir', async () => {
    const n = (await list()).length;
    await hit({ type: 'application/json', body: '{"number":"{call_number}"}' });
    expect((await list()).length).toBe(n);
    expect((await h.owner.get<CallerIdView>('/callerid')).webhook.health).toMatchObject({ state: 'error', code: 'UNFILLED' });
  });

  it('yanlış anahtar, kapalı kaynak, büyük gövde ve çok istek geri çevrilir', async () => {
    const wrong = await hit({ url: '/api/callerid/hook/yanlis', type: 'application/json', body: '{"number":"02120001122"}', ip: '10.0.0.6' });
    expect([wrong.statusCode, await count('2120001122')]).toEqual([404, 0]);
    expect((await hit({ type: 'application/json', body: `{"number":"${'1'.repeat(9000)}"}`, ip: '10.0.0.6' })).statusCode).toBe(413);
    const codes: number[] = [];
    for (let i = 0; i < 70; i++) codes.push((await hit({ url: '/api/callerid/hook/deneme', ip: '10.0.0.7' })).statusCode);
    expect([codes[0], codes.at(-1)]).toEqual([404, 429]);
    // Yenilenen adres eskisini geçersiz kılar.
    const old = path;
    path = (await h.owner.post('/callerid/address', {})).path;
    expect([(await hit({ url: old, ip: '10.0.0.8' })).statusCode, (await hit({ ip: '10.0.0.8' })).statusCode]).toEqual([404, 200]);
    await save(false);
    expect((await hit({ ip: '10.0.0.8' })).statusCode).toBe(404);
  });

  it('anahtar ve parola yanıtlarda, ayar kaydında ve komut günlüğünde açık durmaz', async () => {
    await h.owner.put('/callerid', { webhook: { on: true }, cidshow: { on: false, dllPath: '' }, netgsm: { on: false, username: '850', password: 'cok-gizli' }, fritzbox: { on: false, host: 'fritz.box' } });
    const key = path.split('/').at(-1) as string;
    const { sqlite } = h.server.app;
    const stored = ['settings', 'idempotency', 'audit_log'].map((t) => JSON.stringify(sqlite.prepare(`select * from ${t}`).all())).join();
    const view = JSON.stringify(await h.owner.get('/callerid'));
    for (const s of ['cok-gizli', key]) for (const text of [stored, view]) expect(text).not.toContain(s);
    expect(JSON.parse(view)).toMatchObject({ netgsm: { username: '850', hasPassword: true } });
    const waiter: Client = await h.staff('waiter', 'Elif', '1111');
    for (const [m, u] of [['GET', '/callerid'], ['GET', '/callerid/address'], ['POST', '/callerid/address'], ['GET', '/calls']] as const) expect((await waiter.req(m, u, m === 'GET' ? undefined : {})).status).toBe(403);
    expect((await h.owner.req('PUT', '/callerid', { webhook: { on: false }, cidshow: { on: true, dllPath: '\\\\uzak\\paylasim\\cid.dll' }, netgsm: { on: false, username: '' }, fritzbox: { on: false, host: '' } })).body.error).toBe('BAD_DLL_PATH');
  });

  it('alanlar tek tek okunur', () => {
    expect(readHook({})).toEqual({ kind: 'empty' });
    expect(readHook(flatten({ event: 'call_init', data: { caller: 'anonymous', uuid: 'x' } }))).toMatchObject({ kind: 'events', events: [{ number: null, callId: 'x', type: 'ringing' }] });
    expect(readHook({ number: '0532', state: 'OFFHOOK' })).toMatchObject({ kind: 'events', events: [{ type: 'answered' }] });
    expect(['anonymous', '', '-1', '12', 'sip:0532@x', '+49 (0)30 123', '444 0 333'].map(cleanNumber)).toEqual([null, null, null, null, '0532', '+49030123', '4440333']);
  });
});

describe('sürekli bağlantılar', () => {
  it('Netgsm: oturum açar, bitişik ve bölünmüş iletileri ayırır, kopunca yeniden bağlanır', async () => {
    expect(splitJson('{"a":"}{"}{"b":{"c":1}}{"d"')).toEqual({ items: ['{"a":"}{"}', '{"b":{"c":1}}'], rest: '{"d"' });
    const events: CallEvent[] = [];
    const logins: string[] = [];
    const f = await fakeServer((s, n) => s.on('data', (d) => {
      logins.push(String(d));
      s.write('{"response":"login","crm_id":"ubipos","status":"success","message":"ok"}{"scenario":"Inbound');
      setTimeout(() => {
        s.write(`toPBX","customer_num":"0532111223${n}","pbx_num":"0850","unique_id":"u${n}"}{"scenario":"Outbound_call","customer_num":"1","unique_id":"o"}{"scenario":"Hangup","customer_num":"0532111223${n}","unique_id":"u${n}"}`);
        if (n === 1) setTimeout(() => s.destroy(), 30);
      }, 20);
    }));
    const src = new NetgsmSource({ username: 'u', password: 'p"1', host: '127.0.0.1', port: f.port, retryMs: 20 });
    src.start((e) => events.push(e));
    await until(() => expect(events).toHaveLength(4));
    expect(JSON.parse(logins[0] as string)).toMatchObject({ command: 'login', username: 'u', password: 'p"1' });
    expect(events.map((e) => [e.type, e.callId, e.number, e.line])).toEqual([['ringing', 'u1', '05321112231', '0850'], ['ended', 'u1', '05321112231', ''], ['ringing', 'u2', '05321112232', '0850'], ['ended', 'u2', '05321112232', '']]);
    expect(src.health().state).toBe('ready');
    src.stop();
    expect(src.health().state).toBe('off');
    f.close();
  });

  it('Netgsm: parola yanlışsa söyler ve sık sık denemez', async () => {
    const f = await fakeServer((s) => s.on('data', () => s.write('{"response":"login","status":"error","message":"Hatalı kullanıcı"}')));
    const src = new NetgsmSource({ username: 'u', password: 'x', host: '127.0.0.1', port: f.port, retryMs: 10 });
    src.start(() => {});
    await until(() => expect(src.health()).toMatchObject({ state: 'error', code: 'AUTH', detail: 'Hatalı kullanıcı' }));
    await new Promise((ok) => setTimeout(ok, 120));
    expect(f.sockets).toHaveLength(1);
    src.stop();
    f.close();
  });

  it('Fritz!Box: gelen, cevaplanan, cevapsız ve giden aramayı ayırır', async () => {
    const events: CallEvent[] = [];
    const f = await fakeServer((s) => {
      s.write('28.11.20 15:17:43;RING;2;03012345;5551;SIP0;\r\n28.11.20 15:17:50;CONN');
      s.write('ECT;2;4;03012345;\r\n28.11.20 15:18:43;DISCONNECT;2;53;\r\n28.11.20 15:20:00;CALL;2;4;5551;040999;SIP0;\r\n28.11.20 15:20:04;CONNECT;2;4;040999;\r\n28.11.20 15:21:00;DISCONNECT;2;56;\r\n');
      s.write('28.11.20 15:30:00;RING;2;;5552;SIP1;\r\n28.11.20 15:30:09;DISCONNECT;2;0;\r\n');
    });
    const src = new FritzboxSource(`127.0.0.1:${f.port}`);
    src.start((e) => events.push(e));
    await until(() => expect(events).toHaveLength(5));
    expect(events.map((e) => [e.type, e.number, e.line])).toEqual([['ringing', '03012345', '5551'], ['answered', '03012345', '5551'], ['ended', '03012345', '5551'], ['ringing', null, '5552'], ['missed', null, '5552']]);
    expect(events[0]?.callId).not.toBe(events[3]?.callId);
    src.stop();
    f.close();
    expect(fritzAddress('fritz.box')).toEqual({ host: 'fritz.box', port: 1012 });
  });

  it('kapalı cihazda ne olduğunu söyler, cihaz açılınca kendiliğinden bağlanır', async () => {
    const f = await fakeServer(() => {});
    const { port } = f;
    f.close();
    const src = new FritzboxSource(`127.0.0.1:${port}`, { retryMs: 30 });
    src.start(() => {});
    await until(() => expect(src.health()).toMatchObject({ state: 'error', code: 'REFUSED' }));
    const server = tcp((s) => s.on('error', () => {}));
    await new Promise<void>((ok) => server.listen(port, '127.0.0.1', ok));
    await until(() => expect(src.health().state).toBe('ready'));
    src.stop();
    server.close();
  });
});

describe('CIDSHOW kutusu', () => {
  it('dosya yoksa ve yanlış yerdeyse söyler', () => {
    const health = (dllPath: string, platform = 'win32') => {
      const src = new CidshowSource({ dllPath, platform });
      src.start(() => {});
      const { code } = src.health();
      src.stop();
      return code;
    };
    expect([health(''), health('C:\\yok\\cid.dll'), health('', 'linux')]).toEqual(['DLL_UNSET', 'DLL_MISSING', 'WINDOWS_ONLY']);
    if (process.platform === 'win32') expect([dllPathOk('C:\\cid\\cid.dll'), dllPathOk('cid.dll'), dllPathOk('\\\\sunucu\\cid.dll'), dllPathOk('C:\\cid\\cid.exe')]).toEqual([true, false, false, false]);
  });

  it.runIf(process.platform === 'win32')('çöken süreç kendiliğinden yeniden başlar; bozuk dosya sunucuyu düşürmez', async () => {
    const dll = join(h.dir, 'cid.dll');
    writeFileSync(dll, 'bu bir dll değil');
    const events: CallEvent[] = [];
    const src = new CidshowSource({ dllPath: dll, script: join(import.meta.dirname, 'fixtures/fake-cid.ts'), retryMs: 20 });
    src.start((e) => events.push(e));
    await until(() => expect(events.length).toBeGreaterThanOrEqual(2));
    expect(events[0]).toMatchObject({ source: 'cidshow', line: '2', number: '05321112233', type: 'ringing' });
    src.stop();
    const bad = new CidshowSource({ dllPath: dll });
    bad.start(() => {});
    await until(() => expect(bad.health()).toMatchObject({ state: 'error', code: 'DLL_BAD' }));
    bad.stop();
  });
});
