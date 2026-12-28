import { createDecipheriv, createECDH, createPublicKey, generateKeyPairSync, hkdfSync, verify, X509Certificate } from 'node:crypto';
import { createServer, type IncomingMessage } from 'node:http';
import { request } from 'node:https';
import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, expect, test } from 'vitest';
import WebSocket from 'ws';
import { pushSubscriptions } from '../src/integrations/push/schema.ts';
import { encrypt, makeKeys, vapid } from '../src/integrations/push/webpush.ts';
import { makeServerCert, pem } from '../src/kernel/x509.ts';
import { type Harness, harness } from './helpers.ts';

let h: Harness;
beforeEach(async () => {
  h = await harness();
  h.server.app.config.httpsPort = -1;
  h.server.app.config.guestHttpsPort = -1;
  h.server.app.network.attach(h.server.staff, h.server.guest);
});
afterEach(async () => {
  await h.server.app.network.stop();
  await h.close();
});
const cookieOf = (c: { cookies: Map<string, string> }) => [...c.cookies].map(([k, v]) => `${k}=${v}`).join('; ');
const get = (port: number, path: string, o: { ca: string; host?: string; cookie?: string }) => new Promise<{ status: number; body: string }>((ok, fail) => {
  request({ host: '127.0.0.1', servername: o.host ?? 'localhost', port, path, ca: o.ca, agent: false, headers: { host: `localhost:${port}`, ...(o.cookie ? { cookie: o.cookie } : {}) } }, (res) => {
    let body = '';
    res.on('data', (d) => { body += d; }).on('end', () => ok({ status: res.statusCode ?? 0, body }));
  }).on('error', fail).end();
});

test('güvenli kapı ayardan açılır; aynı uçlar ve canlı bağlantı oradan da çalışır', async () => {
  const { app } = h.server;
  expect((await h.owner.req('GET', '/trust/QrAdisyon.crt')).status).toBe(404);
  expect(await h.owner.get('/trust')).toMatchObject({ securePort: null });
  expect(await h.owner.put('/network', { secure: true, push: false })).toEqual({ state: 'on' });
  const { securePort, fingerprint } = await h.owner.get('/trust');
  expect(securePort).toBeGreaterThan(0);
  expect(fingerprint).toMatch(/^([0-9A-F]{2} ){7}[0-9A-F]{2}$/);

  const crt = await h.owner.req('GET', '/trust/QrAdisyon.crt');
  expect(crt.headers['content-type']).toBe('application/x-x509-ca-cert');
  const root = new X509Certificate(crt.body as Buffer);
  expect(root.ca).toBe(true);
  expect(root.verify(root.publicKey)).toBe(true);
  const ca = pem(root.raw);

  const cookie = cookieOf(h.owner);
  const boot = await get(securePort, '/api/bootstrap', { ca, cookie });
  expect(JSON.parse(boot.body)).toMatchObject({ securePort, user: { name: 'Ayşe' } });
  // Kök kurulmamış cihaz bağlanamaz.
  await expect(get(securePort, '/api/health', { ca: '' })).rejects.toThrow();

  const ws = new WebSocket(`wss://localhost:${securePort}/ws`, { ca, headers: { cookie, origin: `https://localhost:${securePort}` } });
  const first = await new Promise<string>((ok, fail) => ws.once('message', (d) => ok(String(d))).once('error', fail));
  expect(JSON.parse(first)).toBeTruthy();
  ws.close();

  expect(await h.owner.put('/network', { secure: false, push: false })).toEqual({ state: 'off' });
  await expect(get(securePort, '/api/health', { ca })).rejects.toThrow();
  // Kök aynı kalır: telefonlara yeniden kurmak gerekmez.
  await h.owner.put('/network', { secure: true, push: false });
  expect(app.network.fingerprint).toBe(fingerprint);
});

test('kök sertifika yalnız yerel adresler için geçerlidir', async () => {
  const { network } = h.server.app;
  const root = network.root();
  const { privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const make = (dns: string[], ips: string[]) => makeServerCert({ key: privateKey, rootKey: root.key, rootName: root.name, subject: 'deneme', dns, ips, from: Date.now() - 1000, to: Date.now() + 86_400_000 });
  const tryWith = async (der: Buffer, host: string) => {
    const { createServer: tls } = await import('node:https');
    const s = tls({ key: privateKey.export({ type: 'pkcs8', format: 'pem' }), cert: pem(der) }, (_q, r) => r.end('tamam'));
    await new Promise<void>((ok) => s.listen(0, '127.0.0.1', ok));
    try {
      return (await get((s.address() as AddressInfo).port, '/', { ca: pem(root.cert.raw), host })).body;
    } finally {
      s.closeAllConnections();
      s.close();
    }
  };
  expect(await tryWith(make(['kasa.local'], ['192.168.1.20']), 'kasa.local')).toBe('tamam');
  await expect(tryWith(make(['banka.example'], []), 'banka.example')).rejects.toThrow(/permitted subtree/i);
  await expect(tryWith(make(['kasa.local'], ['8.8.8.8']), 'kasa.local')).rejects.toThrow(/permitted subtree/i);
});

test('bildirim şifrelemesi RFC 8291 örneğiyle aynı sonucu verir', () => {
  const out = encrypt('When I grow up, I want to be a watermelon', { p256dh: 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4', auth: 'BTBZMqHH6r4Tts7J_aSIgg' },
    { salt: Buffer.from('DGv6ra1nlYgDCS1FRnbzlw', 'base64url'), privateKey: Buffer.from('yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw', 'base64url') });
  expect(out.toString('base64url')).toBe('DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN');
  const keys = makeKeys();
  const [jwt = '', k = ''] = vapid('https://fcm.googleapis.com/fcm/send/abc', keys).replace('vapid t=', '').split(', k=');
  const [head, body, sig] = jwt.split('.') as [string, string, string];
  expect(JSON.parse(Buffer.from(body, 'base64url').toString()).aud).toBe('https://fcm.googleapis.com');
  const pub = Buffer.from(k, 'base64url');
  const key = createPublicKey({ key: { kty: 'EC', crv: 'P-256', x: pub.subarray(1, 33).toString('base64url'), y: pub.subarray(33).toString('base64url') }, format: 'jwk' });
  expect(verify('sha256', Buffer.from(`${head}.${body}`), { key, dsaEncoding: 'ieee-p1363' }, Buffer.from(sig, 'base64url'))).toBe(true);
});

/** Tarayıcının bildirim sunucusu yerine geçer ve gövdeyi alıcı gibi açar. */
async function pushServer() {
  const e = createECDH('prime256v1');
  const publicKey = e.generateKeys();
  const auth = Buffer.alloc(16, 7);
  const got: { path: string; data: { title: string; body: string; url?: string } }[] = [];
  let status = 201;
  const open = (b: Buffer) => {
    const [salt, sender, body] = [b.subarray(0, 16), b.subarray(21, 86), b.subarray(86)];
    const derive = (key: Buffer, s: Buffer, info: Buffer, n: number) => Buffer.from(hkdfSync('sha256', key, s, info, n));
    const secret = derive(e.computeSecret(sender), auth, Buffer.concat([Buffer.from('WebPush: info\0'), publicKey, sender]), 32);
    const d = createDecipheriv('aes-128-gcm', derive(secret, salt, Buffer.from('Content-Encoding: aes128gcm\0'), 16), derive(secret, salt, Buffer.from('Content-Encoding: nonce\0'), 12));
    d.setAuthTag(body.subarray(-16));
    return JSON.parse(Buffer.concat([d.update(body.subarray(0, -16)), d.final()]).subarray(0, -1).toString());
  };
  const s = createServer(async (req: IncomingMessage, res) => {
    const parts: Buffer[] = [];
    for await (const c of req) parts.push(c as Buffer);
    if (status < 300) got.push({ path: req.url ?? '', data: open(Buffer.concat(parts)) });
    res.writeHead(status).end();
  });
  await new Promise<void>((ok) => s.listen(0, '127.0.0.1', ok));
  const base = `http://127.0.0.1:${(s.address() as AddressInfo).port}`;
  return { got, base, keys: { p256dh: publicKey.toString('base64url'), auth: auth.toString('base64url') }, answer: (n: number) => { status = n; }, close: () => s.close() };
}

test('hazır sipariş garsonuna, çağrı yetkililere gider; geçersiz abonelik silinir', async () => {
  const { app } = h.server;
  app.push.start();
  const p = await pushServer();
  const waiter = await h.staff('waiter', 'Mehmet', '5678', 'waiter');
  const cook = await h.staff('kitchen', 'Usta', '4321', 'kitchen');
  const devices = app.sqlite.prepare('select id from devices').all() as { id: string }[];
  const add = (userId: string, i: number) => app.db.insert(pushSubscriptions).values({ endpoint: `${p.base}/${userId}`, ...p.keys, userId, deviceId: (devices[i] as { id: string }).id, createdAt: Date.now() }).run();
  add(waiter.userId, 1);
  add(cook.userId, 2);
  const fire = async (type: string, data: object) => {
    app.bus.publish([{ topic: 'kitchen', type, data }]);
    await app.push.settled();
    return p.got.splice(0);
  };
  // Kapalıyken hiçbir şey dışarı çıkmaz.
  expect(await fire('ticket_ready', { waiterId: waiter.userId, title: 'Masa 4' })).toEqual([]);
  await h.owner.put('/network', { secure: false, push: true });
  expect(await fire('ticket_ready', { waiterId: waiter.userId, title: 'Masa 4', station: 'Mutfak', orderId: 'o1', ticketId: 't1' })).toEqual([{ path: `/${waiter.userId}`, data: { title: 'Masa 4 hazır', body: 'Mutfak', tag: 'ready:t1', url: '/order/o1' } }]);
  expect((await fire('guest_call', { kind: 'waiter', table: '7' })).map((x) => [x.path, x.data.title])).toEqual([[`/${waiter.userId}`, 'Masa 7 garson çağırıyor']]);

  const good = { endpoint: 'https://fcm.googleapis.com/fcm/send/x', ...p.keys };
  expect((await waiter.req('PUT', '/push/subscription', { ...good, endpoint: 'https://192.168.1.1/x' })).status).toBe(400);
  expect((await waiter.req('PUT', '/push/subscription', { ...good, endpoint: 'http://fcm.googleapis.com/x' })).status).toBe(400);
  expect((await h.owner.get('/push/key')).key).toMatch(/^[\w-]{87}$/);

  p.answer(410);
  await fire('ticket_ready', { waiterId: waiter.userId, title: 'Masa 4' });
  expect(app.push.count()).toBe(1);
  await waiter.put('/push/subscription', good);
  await waiter.put('/push/subscription', { ...good, endpoint: `${good.endpoint}2` });
  expect(app.push.count()).toBe(2);
  await waiter.post('/push/unsubscribe', { endpoint: `${good.endpoint}2` });
  expect(app.push.count()).toBe(1);
  p.close();
});
