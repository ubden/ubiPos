import { mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Bootstrap, CatalogView, FloorView } from '@ubipos/contracts';
import { newId } from '@ubipos/core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { loadConfig } from '../src/config.ts';
import { newDevice } from '../src/modules/auth/reset.ts';
import { createServer } from '../src/server.ts';
import { client, type Harness, harness, onPostgres, SETUP } from './helpers.ts';

let h: Harness;
beforeAll(async () => {
  h = await harness();
});
afterAll(() => h.close());

describe('kurulum ve oturum', () => {
  it('sihirbaz çalışan bir işletme kurar', async () => {
    const b = await h.owner.get<Bootstrap>('/bootstrap');
    expect(b).toMatchObject({ setupDone: true, venue: { name: 'Deneme Lokantası', currency: 'TRY', training: false }, user: { name: 'Ayşe', isOwner: true }, device: { mode: 'register' } });
    const f = await h.owner.get<FloorView>('/floor');
    expect(f.areas.map((a) => a.name)).toEqual(['Salon', 'Bahçe']);
    expect(f.tables).toHaveLength(20);
    expect(f.tables.every((t) => t.state === 'free')).toBe(true);
    const c = await h.owner.get<CatalogView>('/catalog');
    expect(c.categories.length).toBe(7);
    const adana = c.products.find((p) => p.name === 'Adana kebap');
    expect(adana?.portions.map((p) => [p.name, p.price])).toEqual([['1 porsiyon', 42_000], ['1½ porsiyon', 59_000]]);
    expect(adana?.translations.de?.name).toBe('Adana Kebap');
  });
  it('ikinci kurulum reddedilir', async () => expect((await h.owner.req('POST', '/setup', SETUP)).body).toMatchObject({ error: 'SETUP_DONE' }));
  it('iPhone ana ekran uygulaması telefonun yerini alır; yeniden eşleme gerekmez', async () => {
    const { code } = await h.owner.post<{ code: string }>('/devices/pairings', { name: 'Elif telefon', mode: 'waiter', stationId: null });
    const safari = client(h.server, '192.168.1.51', '192.168.1.10:4100');
    await safari.post('/auth/pair', { code });
    const before = (await safari.get<Bootstrap>('/bootstrap')).device;
    const move = await safari.post<{ code: string }>('/auth/move', {});
    const app = client(h.server, '192.168.1.51', '192.168.1.10:4100');
    expect(await app.get(`/app.webmanifest?lang=de&pair=${move.code}`)).toMatchObject({ lang: 'de', start_url: `/?pair=${move.code}`, shortcuts: [{ name: 'Tische' }, {}, {}, {}] });
    expect(await app.get('/app.webmanifest?lang=xx&pair=%22%3E')).toMatchObject({ start_url: '/' });
    await app.post('/auth/pair', { code: move.code });
    expect((await app.get<Bootstrap>('/bootstrap')).device).toEqual(before);
    expect((await safari.get<Bootstrap>('/bootstrap')).device).toBeNull();
    expect((await client(h.server, '192.168.1.52', '192.168.1.10:4100').req('POST', '/auth/pair', { code: move.code })).status).toBe(400);
    expect((await client(h.server, '192.168.1.52', '192.168.1.10:4100').req('POST', '/auth/move', {})).status).toBe(401);
  });
  it('ekranı olmayan sunucu ağdan kurulur; yalnız ilk cihaz kodsuz eşlenir', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'qr-lan-'));
    const server = await createServer(loadConfig({ dataDir: dir, webDir: 'yok', menuDir: 'yok', logLevel: 'error', allowLanSetup: true }));
    const first = client(server, '172.18.0.1', '192.168.1.10:4100');
    expect(await first.get('/bootstrap')).toMatchObject({ setupDone: false, canSelfPair: true });
    await first.post('/setup', SETUP);
    await first.post('/auth/self-pair', { name: 'Kasa' });
    expect(await first.get('/bootstrap')).toMatchObject({ device: { mode: 'register' }, canSelfPair: false });
    const second = client(server, '172.18.0.1', '192.168.1.10:4100');
    expect((await second.req('POST', '/auth/self-pair', {})).status).toBe(403);
    // Eşleme kaybolursa sunucuda çalıştırılan komut yeni kod verir.
    const code = newDevice(dir, server.app.config.databaseUrl);
    await second.post('/auth/pair', { code });
    expect(await second.get('/bootstrap')).toMatchObject({ device: { mode: 'register' } });
    await server.stop();
    rmSync(dir, { recursive: true, force: true });
  });
  it('eşlenmemiş cihaz kişileri ve verileri göremez', async () => {
    const phone = client(h.server, '192.168.1.50', '192.168.1.10:4100');
    const b = await phone.get<Bootstrap>('/bootstrap');
    expect(b).toMatchObject({ users: [], device: null, canSelfPair: false });
    expect((await phone.req('GET', '/floor')).status).toBe(401);
    expect((await phone.req('POST', '/auth/self-pair', {})).status).toBe(403);
    // Tünel ve vekil sunucu, sunucunun kendisi gibi davranamaz.
    const tunnel = client(h.server);
    expect((await tunnel.req('POST', '/auth/self-pair', {}, { 'cf-connecting-ip': '8.8.8.8' })).status).toBe(403);
    expect((await client(h.server, '127.0.0.1', 'kotu.example').req('POST', '/auth/self-pair', {})).status).toBe(403);
  });
  it('eşleme kodu bir kez kullanılır', async () => {
    const { code } = await h.owner.post('/devices/pairings', { name: 'Tablet', mode: 'waiter' });
    const a = client(h.server, '192.168.1.51');
    await a.post('/auth/pair', { code: ` ${code.toLowerCase().slice(0, 4)}-${code.slice(4)} ` });
    expect((await client(h.server, '192.168.1.52').req('POST', '/auth/pair', { code })).body).toMatchObject({ error: 'PAIRING_INVALID' });
  });
  it('hatalı PIN denemeleri yavaşlatılır', async () => {
    const { code } = await h.owner.post('/devices/pairings', { name: 'Deneme', mode: 'terminal' });
    const c = client(h.server, '192.168.1.60');
    await c.post('/auth/pair', { code });
    const tries = [];
    for (let i = 0; i < 6; i++) tries.push((await c.req('POST', '/auth/login', { userId: h.ownerId, pin: '9999' })).body.error);
    expect(tries).toEqual(['WRONG_PIN', 'WRONG_PIN', 'WRONG_PIN', 'WRONG_PIN', 'WRONG_PIN', 'TOO_MANY_TRIES']);
  });
  it('başka siteden gelen istek reddedilir', async () => expect((await h.owner.req('POST', '/auth/logout', {}, { origin: 'http://kotu.example' })).body).toMatchObject({ error: 'BAD_ORIGIN' }));
});

describe('yetki', () => {
  it('garson ayarlara giremez; yetkisi kişiye özel açılabilir', async () => {
    const w = await h.staff('waiter', 'Mehmet', '2222');
    const id = newId();
    const cat = { name: 'Yeni', color: '#123456' };
    expect((await w.req('PUT', `/categories/${id}`, cat)).body).toMatchObject({ error: 'FORBIDDEN', permission: 'catalog.manage' });
    await h.owner.put(`/users/${w.userId}`, { name: 'Mehmet', color: '#0f8b8d', roleId: 'role-waiter', grants: ['catalog.manage'] });
    expect((await w.req('PUT', `/categories/${id}`, cat)).status).toBe(200);
  });
  it('yönetici onayı tek kullanımlıktır ve yalnız istenen yetkiyi verir', async () => {
    const w = await h.staff('waiter', 'Can', '3333');
    const { token } = await w.post('/auth/approve', { pin: '1234', permission: 'cash.drawer' });
    expect((await w.req('POST', '/drawer', {}, { 'x-approval': token })).status).toBe(200);
    expect((await w.req('POST', '/drawer', {}, { 'x-approval': token })).status).toBe(403);
    const other = await w.post('/auth/approve', { pin: '1234', permission: 'cash.drawer' });
    expect((await w.req('GET', '/audit', undefined, { 'x-approval': other.token })).status).toBe(403);
    const log = await h.owner.get<any[]>('/audit?action=drawer.open');
    expect(log[0]).toMatchObject({ userName: 'Can', approverName: 'Ayşe' });
  });
  it('kimse kendisinde olmayan yetkiyi dağıtamaz, sahibin kaydına dokunamaz', async () => {
    const m = await h.staff('waiter', 'Derya', '6161');
    await h.owner.put(`/users/${m.userId}`, { name: 'Derya', color: '#0f8b8d', roleId: 'role-waiter', grants: ['users.manage'] });
    const put = (id: string, body: object) => m.req('PUT', `/users/${id}`, { color: '#0f8b8d', roleId: 'role-waiter', ...body });
    expect((await put(newId(), { name: 'Yeni', pin: '7171' })).status).toBe(200);
    expect((await put(newId(), { name: 'Yeni', pin: '7171', roleId: 'role-manager' })).body).toMatchObject({ error: 'GRANT_TOO_HIGH' });
    expect((await put(m.userId, { name: 'Derya', grants: ['users.manage', 'reports.financial'] })).body).toMatchObject({ error: 'GRANT_TOO_HIGH' });
    expect((await put(h.ownerId, { name: 'Ayşe', pin: '7171' })).body).toMatchObject({ error: 'OWNER_ONLY' });
  });
  it('cihazın eşleşmesi kaldırılınca erişimi biter', async () => {
    const w = await h.staff('waiter', 'Ece', '4444');
    const { device } = await w.get<Bootstrap>('/bootstrap');
    await h.owner.del(`/devices/${device?.id}`);
    expect((await w.req('GET', '/floor')).body).toMatchObject({ error: 'DEVICE_REQUIRED' });
  });
});

describe('sağlamlık', () => {
  it('aynı komut iki kez gelirse bir kez işlenir', async () => {
    const headers = { 'x-command-id': 'ayni-komut' };
    const one = await h.owner.req('POST', '/devices/pairings', { name: 'X', mode: 'waiter' }, headers);
    const two = await h.owner.req('POST', '/devices/pairings', { name: 'X', mode: 'waiter' }, headers);
    expect(two.body).toEqual(one.body);
    expect(two.headers['x-replayed']).toBe('1');
  });
  it('denetim kaydı değiştirilemez ve silinemez', () => {
    expect(() => h.server.app.sqlite.exec("update audit_log set action = 'x'")).toThrow(/append_only/);
    expect(() => h.server.app.sqlite.exec('delete from audit_log')).toThrow(/append_only/);
  });
  it('dolu masa planından masa silinirken adlar tekil kalır', async () => {
    const f = await h.owner.get<FloorView>('/floor');
    const area = f.areas[0]!;
    const mine = f.tables.filter((t) => t.areaId === area.id);
    const plan = { width: 1200, height: 800, decor: [{ id: newId(), kind: 'wall', x: 0, y: 0, w: 400, h: 12 }], tables: mine.slice(0, 5).map(({ id, name, seats, shape, x, y, w, h: hh, rotation }) => ({ id, name, seats, shape, x, y, w, h: hh, rotation })) };
    await h.owner.put(`/areas/${area.id}/plan`, plan);
    expect((await h.owner.get<FloorView>('/floor')).tables.filter((t) => t.areaId === area.id)).toHaveLength(5);
    plan.tables[1]!.name = plan.tables[0]!.name;
    expect((await h.owner.req('PUT', `/areas/${area.id}/plan`, plan)).body).toMatchObject({ error: 'TABLE_NAME_TWICE' });
  });
  it('Excel aktarımı ekler ve günceller', async () => {
    const rows = [{ category: 'Özel', name: 'Lahmacun', price: 12_000 }, { category: 'Özel', name: 'Pide', price: 25_000, portion: 'Büyük' }];
    expect(await h.owner.post('/catalog/import', { rows })).toEqual({ created: 2, updated: 0 });
    expect(await h.owner.post('/catalog/import', { rows: [{ ...rows[0], price: 13_000 }] })).toEqual({ created: 0, updated: 1 });
    const c = await h.owner.get<CatalogView>('/catalog');
    expect(c.products.find((p) => p.name === 'Lahmacun')?.portions[0]?.price).toBe(13_000);
  });
  it('görsel küçültülüp saklanır, sahte görsel reddedilir', async () => {
    const { createCanvas, loadImage } = await import('@napi-rs/canvas');
    const send = (data: Buffer) => {
      const b = '----sinir';
      const payload = Buffer.concat([Buffer.from(`--${b}\r\nContent-Disposition: form-data; name="file"; filename="a.png"\r\nContent-Type: image/png\r\n\r\n`), data, Buffer.from(`\r\n--${b}--\r\n`)]);
      return h.server.staff.inject({ method: 'POST', url: '/api/files', payload, headers: { host: 'localhost:4100', cookie: [...h.owner.cookies].map(([k, v]) => `${k}=${v}`).join('; '), 'content-type': `multipart/form-data; boundary=${b}` } });
    };
    const res = await send(createCanvas(3000, 1500).toBuffer('image/png'));
    const file = await h.owner.req('GET', `/files/${res.json().id}`);
    expect(file.headers['content-type']).toBe('image/webp');
    const small = await h.server.staff.inject({ url: `/api/files/${res.json().id}?w=150`, headers: { host: 'localhost:4100' } });
    expect((await loadImage(small.rawPayload)).width).toBe(200);
    expect((await h.owner.req('GET', '/files/yok?w=150')).status).toBe(404);
    expect((await send(Buffer.from('<svg onload=alert(1)>'))).json()).toMatchObject({ error: 'BAD_IMAGE' });
  });
  it('yeni sürüm açılmadan önce veritabanı yedeklenir; daha yeni veritabanı açılmaz', async () => {
    const x = await harness();
    const cfg = loadConfig({ dataDir: x.dir, webDir: 'yok', logLevel: 'error' });
    x.server.app.sqlite.exec('delete from __drizzle_migrations where created_at = (select max(created_at) from __drizzle_migrations)');
    for (const t of x.server.app.sqlite.prepare(onPostgres ? "select t.tgname name from pg_trigger t join pg_class c on c.oid = t.tgrelid where not t.tgisinternal and c.relnamespace = current_schema()::regnamespace" : "select name from sqlite_master where type='trigger'").all() as { name: string }[]) x.server.app.sqlite.exec(`drop trigger ${t.name}`);
    await x.server.stop();
    const again = await createServer(cfg);
    expect(readdirSync(x.dir).some((f) => f.includes('guncelleme-oncesi'))).toBe(true);
    again.app.sqlite.exec("insert into __drizzle_migrations(hash, created_at) values ('ileri', 9999999999999)");
    await again.stop();
    await expect(createServer(cfg)).rejects.toThrow(/daha yeni/);
    writeFileSync(join(x.dir, 'bitti'), '');
  });
});
