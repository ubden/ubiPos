import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { loadConfig } from '../src/config.ts';
import { DEMO_STAFF, INGREDIENTS, RECIPES } from '../src/modules/system/demo-data.ts';
import { imageKey, MENUS } from '../src/modules/system/sample-menus.ts';
import { createServer, type Server } from '../src/server.ts';
import { type Client, client } from './helpers.ts';

const products = Object.values(MENUS).flatMap((m) => m.flatMap((c) => c.items));

describe('örnek menü', () => {
  it('her ürünün görseli ve reçetedeki her malzemenin karşılığı vardır', () => {
    const missing = products.map(imageKey).filter((k) => !existsSync(join(import.meta.dirname, '../assets/samples', `${k}.webp`)));
    expect(missing).toEqual([]);
    const keys = new Set(products.map(imageKey));
    expect(Object.keys(RECIPES).filter((k) => !keys.has(k))).toEqual([]);
    expect(Object.values(RECIPES).flatMap((r) => Object.keys(r)).filter((k) => !(k in INGREDIENTS))).toEqual([]);
  });
});

describe.each([['TR', 'tr', 'restaurant'], ['DE', 'de', 'cafe']] as const)('demo işletmesi %s', (country, language, menu) => {
  let server: Server;
  let owner: Client;
  let ownerId: string;
  const dir = mkdtempSync(join(tmpdir(), 'qr-demo-'));
  const open = async () => {
    server = await createServer(loadConfig({ dataDir: dir, webDir: join(dir, 'yok'), menuDir: join(dir, 'yok'), logLevel: 'error' }));
    await server.staff.ready();
  };
  beforeAll(async () => {
    await open();
    owner = client(server);
    await owner.post('/auth/self-pair', { name: 'Kasa' });
    const t = performance.now();
    ({ ownerId } = await owner.post('/setup/demo', { language, country, ownerName: 'Deniz', ownerPin: '9876', menu }));
    if (process.env.UBIPOS_TEST_LOG) console.log(country, menu, Math.round(performance.now() - t), 'ms');
    await owner.post('/auth/login', { userId: ownerId, pin: '9876' });
  }, 60_000);
  afterAll(async () => {
    await server.stop();
    rmSync(dir, { recursive: true, force: true });
  });
  const n = (sql: string) => (server.app.sqlite.prepare(sql).get() as { n: number }).n;

  it('geçmiş satışlar, gün sonları ve süren servis birlikte gelir', async () => {
    expect(n('select count(*) n from bills where training = 0')).toBeGreaterThan(400);
    expect(n('select count(*) n from day_closures')).toBe(45);
    expect(n("select count(*) n from orders where status = 'open' and type = 'dine_in'")).toBe(7);
    expect(n("select count(*) n from orders where status = 'open' and type = 'delivery'")).toBe(3);
    // Kapanmış hesabın mutfakta bekleyen fişi kalmaz.
    expect(n("select count(*) n from kitchen_tickets t join orders o on o.id = t.order_id where o.status = 'closed' and t.status <> 'served' and t.kind = 'order'")).toBe(0);
    expect(n('select count(*) n from products where image_id is null')).toBe(0);
    expect(n('select count(*) n from reservations')).toBe(8);
    // Günün başında alış yapıldığı için depo eksiye düşmez.
    expect(n('select count(*) n from stock_levels where qty < 0')).toBe(0);
    const day = await owner.get('/cash/day');
    expect(day.training).toBe(false);
  });
  it('kayıtlar birbirini tutar: hesap satırları ve ödemeler toplamı', () => {
    expect(n('select count(*) n from bills b where b.total <> (select sum(l.total) from bill_lines l where l.bill_id = b.id)')).toBe(0);
    expect(n("select count(*) n from bills b where b.status <> 'open' and b.total <> (select sum(p.amount) from payments p where p.bill_id = b.id)")).toBe(0);
    expect(n('select count(*) n from (select number, lag(number) over (order by closed_at, number) prev from bills where closed_at is not null) where prev is not null and number <> prev + 1')).toBe(0);
  });
  it('örnek kişiler ekranda yazan PIN ile girer', async () => {
    const boot = await owner.get('/bootstrap');
    expect(boot.venue.demo).toBe(true);
    const shown = boot.users.filter((u: any) => u.demoPin);
    expect(shown).toHaveLength(DEMO_STAFF.length);
    const waiter = shown.find((u: any) => u.roleKey === 'waiter');
    const phone = client(server);
    await phone.post('/auth/self-pair', { name: 'Telefon' });
    expect((await phone.req('POST', '/auth/login', { userId: waiter.id, pin: waiter.demoPin })).status).toBe(200);
  });
  it('mali cihaz bağlanamaz, belgede deneme ibaresi durur', async () => {
    const r = await owner.req('PUT', '/fiscal/adapter', { adapter: 'simulator' });
    expect([r.status, r.body.error]).toEqual([409, 'DEMO_NO_FISCAL']);
    const id = (server.app.sqlite.prepare("select id from orders where status = 'open' and type = 'dine_in' limit 1").get() as { id: string }).id;
    await owner.post(`/orders/${id}/pre-bill`, {});
    const doc = server.app.sqlite.prepare("select document d from print_jobs where kind = 'pre_bill' order by created_at desc limit 1").get() as { d: string };
    expect(JSON.parse(doc.d).blocks[0].t).toBe('banner');
  });
  it('baştan kurunca demo kenara konur ve kurulum ekranı açılır', async () => {
    let restarted = false;
    server.app.restart = () => { restarted = true; };
    expect(await owner.post('/setup/fresh')).toEqual({ restarting: true });
    expect(restarted).toBe(true);
    expect(readFileSync(join(dir, 'restore.txt'), 'utf8')).toBe('bastan');
    await server.stop();
    await open();
    const boot = await client(server).get('/bootstrap');
    expect(boot.setupDone).toBe(false);
    expect((await import('node:fs')).readdirSync(dir).some((f) => /^ubipos\.demo-.*\.db$/.test(f))).toBe(true);
  });
});
