import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { CatalogView, FloorView, GuestMenu, GuestOrderView, GuestTable, OrderView, QrCardView, ServerEvent } from '@ubipos/contracts';
import { newId } from '@ubipos/core';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadConfig } from '../src/config.ts';
import { openAt } from '../src/modules/guest/menu.ts';
import { createServer } from '../src/server.ts';
import { type Client, type Harness, harness } from './helpers.ts';

let h: Harness;
let o: Client;
let cat: CatalogView;
let floor: FloorView;
let tokens: Map<string, string>;
let events: ServerEvent[] = [];
let used = 0;
let ip = 1;

interface Guest { req: <T = any>(method: 'GET' | 'POST', url: string, body?: unknown, headers?: Record<string, string>) => Promise<{ status: number; body: T; headers: Record<string, unknown>; raw: Buffer }> }
/** Her misafir ayrı telefon: kendi adresi ve kendi çerezi. */
function phone(address = `192.168.1.${100 + (ip++ % 150)}`): Guest {
  const cookies = new Map<string, string>();
  return {
    req: async (method, url, body, headers = {}) => {
      const r = await h.server.guest!.inject({ method, url, remoteAddress: address, ...(body === undefined ? {} : { payload: body as object }), headers: { host: '192.168.1.10:4180', cookie: [...cookies].map(([k, v]) => `${k}=${v}`).join('; '), ...headers } });
      for (const c of r.cookies) cookies.set(c.name, c.value);
      return { status: r.statusCode, body: r.headers['content-type']?.toString().includes('json') && !r.headers['content-encoding'] && r.payload ? r.json() : r.payload, headers: r.headers, raw: r.rawPayload } as never;
    },
  };
}
const p = (name: string) => cat.products.find((x) => x.name === name)!;
const line = (name: string, qty = 1, extra: object = {}) => ({ productId: p(name).id, portionId: p(name).portions.find((x) => x.isDefault)!.id, qty, ...extra });
const settings = (patch: object) => o.put('/qr-menu', { ordering: true, ...patch });
const nextTable = () => floor.tables[used++]!;
const seat = () => {
  const table = nextTable();
  return { table, token: tokens.get(table.id)!, g: phone() };
};
const table = async (id: string) => (await o.get<FloorView>('/floor')).tables.find((t) => t.id === id)!;
const pending = async (tableId: string) => (await o.get<GuestOrderView[]>('/guest/orders')).filter((x) => x.table.id === tableId);
const send = (g: Guest, token: string, lines: object[], extra: object = {}) => g.req('POST', '/api/order', { id: newId(), token, lines, ...extra });
const menuOf = async (lang = 'tr') => (await phone().req<GuestMenu>('GET', `/api/menu?lang=${lang}`)).body;

beforeAll(async () => {
  h = await harness({ areas: [{ name: 'Salon', tables: 60 }] });
  o = h.owner;
  cat = await o.get('/catalog');
  floor = await o.get('/floor');
  tokens = new Map((await o.get<{ id: string; qrToken: string }[]>('/tables/qr')).map((t) => [t.id, t.qrToken]));
  h.server.app.bus.on((list) => events.push(...list));
});
afterAll(() => h.close());
beforeEach(async () => {
  await settings({});
  events = [];
});

describe('misafir kapısı', () => {
  it('personel uçları burada yoktur', async () => {
    for (const [m, url] of [['GET', '/api/bootstrap'], ['GET', '/api/catalog'], ['GET', '/api/floor'], ['GET', '/api/tables/qr'], ['GET', '/api/guest/orders'], ['GET', '/api/qr-menu'], ['POST', '/api/auth/login'], ['POST', '/api/orders'], ['GET', '/api/files/x'], ['GET', '/ws']] as const) {
      expect((await phone().req(m, url, m === 'POST' ? {} : undefined)).status, url).toBe(404);
    }
  });
  it('kapı 0 ise hiç açılmaz', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'qr-test-'));
    const s = await createServer(loadConfig({ dataDir: dir, webDir: join(dir, 'yok'), menuDir: join(dir, 'yok'), guestPort: 0, logLevel: 'error' }));
    expect(s.guest).toBeNull();
    await s.stop();
    rmSync(dir, { recursive: true, force: true });
  });
  it('menüyü masa adresinde sunar; başka sayfanın içine konamaz, önizleme yalnız personel arayüzünden açılır', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'qr-test-'));
    mkdirSync(join(dir, 'menu'));
    writeFileSync(join(dir, 'menu', 'index.html'), '<!doctype html><title>Menü</title>');
    const s = await createServer(loadConfig({ dataDir: dir, webDir: join(dir, 'yok'), menuDir: join(dir, 'menu'), logLevel: 'error' }));
    const get = (url: string) => s.guest!.inject({ method: 'GET', url, headers: { host: '192.168.1.10:4180' } });
    const page = await get('/t/abcdef123456');
    expect(page.statusCode).toBe(200);
    expect(page.payload).toContain('Menü');
    expect(page.headers['content-security-policy']).toContain("frame-ancestors 'none'");
    expect(page.headers['content-security-policy']).toContain("script-src 'self'");
    const preview = await get('/?preview=http://192.168.1.10:4100');
    expect(preview.headers['content-security-policy']).toMatch(/frame-ancestors http:\/\/192\.168\.1\.10:4100 https:\/\/192\.168\.1\.10:4143/);
    expect(preview.headers['x-frame-options']).toBeUndefined();
    await s.stop();
    rmSync(dir, { recursive: true, force: true });
  });
  it('yalnız menüde görünen görseller verilir', async () => {
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
    const upload = async () => {
      const b = 'sinir';
      const payload = Buffer.concat([Buffer.from(`--${b}\r\ncontent-disposition: form-data; name="file"; filename="a.png"\r\ncontent-type: image/png\r\n\r\n`), png, Buffer.from(`\r\n--${b}--\r\n`)]);
      const r = await h.server.staff.inject({ method: 'POST', url: '/api/files', payload, headers: { host: 'localhost:4100', cookie: [...o.cookies].map(([k, v]) => `${k}=${v}`).join('; '), 'content-type': `multipart/form-data; boundary=${b}` } });
      return (r.json() as { id: string }).id;
    };
    const [seen, hidden] = [await upload(), await upload()];
    await settings({ coverId: seen });
    expect((await phone().req('GET', `/api/image/${seen}?w=200`)).headers['content-type']).toBe('image/webp');
    expect((await phone().req('GET', `/api/image/${hidden}`)).status).toBe(404);
    expect((await phone().req('GET', '/api/image/..%2F..%2Fubipos.db')).status).toBe(404);
  });
});

describe('menü', () => {
  it('iç bilgi sızdırmaz', async () => {
    const m = await menuOf();
    expect(m.config).toMatchObject({ name: 'Deneme Lokantası', currency: 'TRY', theme: 'plain' });
    const text = JSON.stringify(m);
    for (const word of ['stationId', 'barcode', 'taxClass', 'takeawayPrice', 'factor', 'cost', 'waiter', 'printer', 'Ayşe', 'archived', 'wifi', 'qrToken']) expect(text, word).not.toContain(word);
    const adana = m.categories.flatMap((c) => c.products).find((x) => x.name === 'Adana kebap')!;
    expect(adana.portions.map((x) => x.name)).toEqual(['1 porsiyon', '1½ porsiyon']);
    expect(adana.portions[0]!.price).toBe(p('Adana kebap').portions[0]!.price);
  });
  it('istenen dilde döner; çevirisi olmayan ad ana dilde kalır', async () => {
    const x = p('Humus');
    await o.put(`/products/${x.id}`, { ...x, name: 'Acılı ezme', translations: {} });
    const m = await menuOf('de');
    const names = m.categories.flatMap((c) => c.products.map((y) => y.name));
    expect(m.lang).toBe('de');
    expect(names).toContain('Linsensuppe');
    expect(names).toContain('Acılı ezme');
    expect((await menuOf('xx')).lang).toBe('tr');
    await o.put(`/products/${x.id}`, x);
  });
  it('değişmediyse 304 döner, menü değişince tazelenir', async () => {
    const a = await phone().req('GET', '/api/menu?lang=tr');
    const etag = a.headers.etag as string;
    expect((await phone().req('GET', '/api/menu?lang=tr', undefined, { 'if-none-match': etag })).status).toBe(304);
    const zipped = await phone().req('GET', '/api/menu?lang=tr', undefined, { 'accept-encoding': 'gzip, deflate' });
    expect(zipped.headers['content-encoding']).toBe('gzip');
    expect(zipped.raw.length).toBeLessThan(JSON.stringify(a.body).length / 3);
    await o.post(`/products/${p('Künefe').id}/sold-out`, { soldOut: true });
    const b = await phone().req<GuestMenu>('GET', '/api/menu?lang=tr', undefined, { 'if-none-match': etag });
    expect(b.status).toBe(200);
    expect(b.body.categories.flatMap((c) => c.products).find((x) => x.name === 'Künefe')?.soldOut).toBe(true);
    await o.post(`/products/${p('Künefe').id}/sold-out`, { soldOut: false });
  });
  it('QR menüde gizlenen ürün ve kategori görünmez, sipariş edilemez', async () => {
    const x = p('Humus');
    await o.put(`/products/${x.id}`, { ...x, showOnQr: false });
    expect(JSON.stringify(await menuOf())).not.toContain('Humus');
    const s = seat();
    expect((await send(s.g, s.token, [line('Humus')])).body).toMatchObject({ error: 'GUEST_PRODUCT_GONE' });
    await o.put(`/products/${x.id}`, x);
  });
  it('kategori yalnız kendi saatlerinde görünür ve sipariş alır', async () => {
    expect(openAt({ fromMin: 480, toMin: 720 }, 480)).toBe(true);
    expect(openAt({ fromMin: 480, toMin: 720 }, 720)).toBe(false);
    expect(openAt({ fromMin: 1320, toMin: 120 }, 30)).toBe(true);
    expect(openAt({ fromMin: 1320, toMin: 120 }, 600)).toBe(false);
    expect(openAt({ fromMin: null, toMin: null }, 0)).toBe(true);
    const c = cat.categories.find((x) => x.name === 'Tatlılar')!;
    await o.put(`/categories/${c.id}`, { ...c, fromMin: 8 * 60, toMin: 12 * 60 });
    const s = seat();
    // İstanbul saati UTC+3: 07:30Z sabah 10:30'dur.
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-28T07:30:00Z') });
    try {
      expect((await menuOf()).categories.some((x) => x.name === 'Tatlılar')).toBe(true);
      vi.setSystemTime(new Date('2026-12-28T09:00:00Z'));
      expect((await menuOf()).categories.some((x) => x.name === 'Tatlılar')).toBe(false);
      expect((await send(s.g, s.token, [line('Künefe')])).body).toMatchObject({ error: 'GUEST_PRODUCT_GONE' });
    } finally {
      vi.useRealTimers();
    }
    await o.put(`/categories/${c.id}`, c);
  });
  it('saatli indirim sürerken yeni ve eski fiyat birlikte gelir; sipariş indirimli yazılır', async () => {
    const find = (m: GuestMenu) => m.categories.flatMap((c) => c.products).find((x) => x.name === 'Künefe')!.portions[0]!;
    const full = find(await menuOf());
    const id = newId();
    const rule = { trigger: 'happy_hour', action: 'discount', when: { from: '00:00', to: '23:59', categoryIds: [p('Künefe').categoryId] }, how: { bp: 2500 } };
    await o.put(`/rules/${id}`, rule);
    const now = find(await menuOf());
    expect(now).toMatchObject({ price: full.price! * 0.75, listPrice: full.price });
    expect(full.listPrice).toBeNull();
    const { table: t, token, g } = seat();
    await send(g, token, [line('Künefe', 1)]);
    expect((await pending(t.id))[0]!.lines[0]!.total).toBe(now.price);
    await o.del(`/rules/${id}`);
    expect(find(await menuOf())).toEqual(full);
  });
  it('fiyat ve görsel kapatılınca yanıtta da yer almaz', async () => {
    await settings({ showPrices: false, showImages: false });
    const m = await menuOf();
    expect(m.categories.flatMap((c) => c.products).every((x) => x.portions.every((y) => y.price === null) && x.image === null)).toBe(true);
    const s = seat();
    const r = await send(s.g, s.token, [line('Künefe')]);
    expect(r.body).toMatchObject({ status: 'pending', total: null });
  });
  it('yönetim önizlemesi kapalı fiyat ve görseli de taşır, misafir kapısında yoktur', async () => {
    await settings({ showPrices: false, phone: '0212 555 01 23' });
    const m = await o.get<GuestMenu>('/qr-menu/preview?lang=en');
    expect(m.lang).toBe('en');
    expect(m.categories.flatMap((c) => c.products).every((x) => x.portions.every((y) => typeof y.price === 'number'))).toBe(true);
    expect(JSON.stringify(m)).not.toContain('0212 555 01 23');
    expect((await phone().req('GET', '/api/qr-menu/preview')).status).toBe(404);
  });
});

describe('masa kodu', () => {
  it('geçerli kod masayı açar; Wi-Fi şifresi yalnız burada görünür', async () => {
    await settings({ showWifi: true, wifiName: 'Bahçe', wifiPassword: 'gizli-sifre-9' });
    const s = seat();
    const r = await s.g.req<GuestTable>('GET', `/api/table/${s.token}`);
    expect(r.body).toMatchObject({ name: s.table.name, ordering: true, wifi: { name: 'Bahçe', password: 'gizli-sifre-9' }, orders: [] });
    expect(String(r.headers['set-cookie'])).toMatch(/HttpOnly/i);
    expect(JSON.stringify(await menuOf())).not.toContain('gizli-sifre');
  });
  it('yanlış ve yenilenmiş kod çalışmaz', async () => {
    const s = seat();
    expect((await s.g.req('GET', '/api/table/uydurma-kod')).body).toMatchObject({ error: 'TABLE_CODE_INVALID' });
    await o.post('/tables/qr/renew', { tableIds: [s.table.id] });
    expect((await s.g.req('GET', `/api/table/${s.token}`)).status).toBe(404);
    expect((await send(s.g, s.token, [line('Künefe')])).status).toBe(404);
    expect((await s.g.req('POST', '/api/call', { token: s.token, kind: 'waiter' })).status).toBe(404);
    tokens.set(s.table.id, (await o.get<{ id: string; qrToken: string }[]>('/tables/qr')).find((t) => t.id === s.table.id)!.qrToken);
    expect((await s.g.req('GET', `/api/table/${tokens.get(s.table.id)}`)).status).toBe(200);
  });
  it('kodsuz sipariş ve çağrı alınmaz', async () => {
    expect((await phone().req('POST', '/api/order', { id: newId(), lines: [line('Künefe')] })).status).toBe(400);
    expect((await phone().req('POST', '/api/call', { kind: 'waiter' })).status).toBe(400);
  });
  it('QR kartındaki adres ayardan gelir', async () => {
    await settings({ address: 'https://menu.ornek.com/' });
    const { cards } = await o.get<{ cards: QrCardView[] }>('/qr-menu/cards');
    expect(cards).toHaveLength(floor.tables.length);
    expect(cards[0]!.url).toBe(`https://menu.ornek.com/t/${tokens.get(cards[0]!.id)}`);
    expect(cards[0]!.path).toMatch(/^M0 0h7/);
  });
});

describe('sipariş', () => {
  it('personel onaylayana kadar adisyona girmez; onayda adisyon açılır ve mutfağa tek işlemde gider', async () => {
    const s = seat();
    await s.g.req('GET', `/api/table/${s.token}`);
    const adana = p('Adana kebap');
    const sent = await send(s.g, s.token, [{ productId: adana.id, portionId: adana.portions[1]!.id, qty: 2, note: 'Acısız' }, line('Ayran')], { note: 'Çocuk için küçük tabak' });
    expect(sent.body).toMatchObject({ status: 'pending', total: adana.portions[1]!.price * 2 + p('Ayran').portions[0]!.price });
    expect(events).toContainEqual(expect.objectContaining({ topic: 'guest', type: 'guest_order', data: { table: s.table.name, auto: false } }));
    expect(await table(s.table.id)).toMatchObject({ order: null, state: 'attention', pendingGuestOrders: 1 });
    const [w] = await pending(s.table.id);
    expect(w).toMatchObject({ note: 'Çocuk için küçük tabak', lines: [{ name: 'Adana kebap', portionName: '1½ porsiyon', qty: 2, note: 'Acısız', was: null, problem: null }, { name: 'Ayran' }] });

    const { orderId } = await o.post(`/guest/orders/${w!.id}/accept`);
    const v = await o.get<OrderView>(`/orders/${orderId}`);
    expect(v).toMatchObject({ source: 'guest', tableId: s.table.id, note: 'Çocuk için küçük tabak' });
    expect(v.lines.map((l) => [l.name, l.qty, l.status, l.kitchen, l.note])).toEqual([['Adana kebap', 2000, 'sent', 'new', 'Acısız'], ['Ayran', 1000, 'sent', 'new', '']]);
    expect(((await o.get('/kitchen')).tickets as any[]).filter((t) => t.orderId === orderId)).toHaveLength(2);
    expect((await s.g.req<GuestTable>('GET', `/api/table/${s.token}`)).body.orders).toMatchObject([{ status: 'accepted' }]);
    // İkinci onay yeni satır eklemez.
    await o.post(`/guest/orders/${w!.id}/accept`);
    expect((await o.get<OrderView>(`/orders/${orderId}`)).lines).toHaveLength(2);
  });
  it('açık adisyona eklenir ve garsonun bekleyen satırına karışmaz', async () => {
    const s = seat();
    const own = await o.post<OrderView>('/orders', { id: newId(), type: 'dine_in', tableId: s.table.id });
    await o.post(`/orders/${own.id}/lines`, { lines: [{ id: newId(), productId: p('Ayran').id }] });
    await send(s.g, s.token, [line('Ayran')]);
    const [w] = await pending(s.table.id);
    expect((await o.post(`/guest/orders/${w!.id}/accept`)).orderId).toBe(own.id);
    const v = await o.get<OrderView>(`/orders/${own.id}`);
    expect(v.lines.map((l) => [l.qty, l.status])).toEqual([[1000, 'draft'], [1000, 'sent']]);
  });
  it('tutarı telefon değil sunucu belirler; fiyat değiştiyse yeniden sorar', async () => {
    const s = seat();
    const price = p('Künefe').portions[0]!.price;
    expect((await send(s.g, s.token, [line('Künefe')], { total: 1 })).body).toMatchObject({ error: 'GUEST_PRICE_CHANGED', params: { total: price } });
    expect(await pending(s.table.id)).toHaveLength(0);
    expect((await send(s.g, s.token, [{ ...line('Künefe'), price: 1, unitPrice: 1 }], { total: price })).body).toMatchObject({ status: 'pending', total: price });
    // Onay beklerken fiyat değişirse personel eski ve yeni tutarı görür, adisyona güncel fiyat girer.
    const k = p('Künefe');
    await o.put(`/products/${k.id}`, { ...k, portions: [{ ...k.portions[0]!, price: price + 1000 }] });
    const [w] = await pending(s.table.id);
    expect(w!.lines[0]).toMatchObject({ was: price, total: price + 1000 });
    const { orderId } = await o.post(`/guest/orders/${w!.id}/accept`);
    expect((await o.get<OrderView>(`/orders/${orderId}`)).due.total).toBe(price + 1000);
    await o.put(`/products/${k.id}`, k);
  });
  it('tükenen ürün ve eksik zorunlu seçenek geri çevrilir', async () => {
    const s = seat();
    const steak = p('Dana antrikot');
    const g = cat.modifierGroups.find((x) => x.id === steak.modifierGroupIds[0])!;
    await o.put(`/modifier-groups/${g.id}`, { ...g, modifiers: g.modifiers.map((m) => ({ ...m, isDefault: false })) });
    expect((await send(s.g, s.token, [line('Dana antrikot')])).body).toMatchObject({ error: 'MODIFIER_REQUIRED' });
    expect((await send(s.g, s.token, [line('Dana antrikot', 1, { modifierIds: g.modifiers.map((m) => m.id) })])).body).toMatchObject({ error: 'MODIFIER_TOO_MANY' });
    expect((await send(s.g, s.token, [line('Dana antrikot', 1, { modifierIds: [g.modifiers[0]!.id] })])).body).toMatchObject({ status: 'pending' });
    await o.put(`/modifier-groups/${g.id}`, g);
    await o.post(`/products/${p('Baklava').id}/sold-out`, { soldOut: true });
    expect((await send(s.g, s.token, [line('Baklava')])).body).toMatchObject({ error: 'SOLD_OUT', params: { product: 'Baklava', productId: p('Baklava').id } });
    await o.post(`/products/${p('Baklava').id}/sold-out`, { soldOut: false });
  });
  it('onay beklerken tükenen ürün işaretlenir; çıkarılıp kalanı onaylanır, hata hiçbir iz bırakmaz', async () => {
    const s = seat();
    await send(s.g, s.token, [line('Sütlaç'), line('Ayran')]);
    await o.post(`/products/${p('Sütlaç').id}/sold-out`, { soldOut: true });
    const [w] = await pending(s.table.id);
    expect(w!.lines.map((l) => l.problem)).toEqual(['sold_out', null]);
    expect(w!.total).toBe(p('Ayran').portions[0]!.price);
    expect((await o.req('POST', `/guest/orders/${w!.id}/accept`, {})).body).toMatchObject({ error: 'SOLD_OUT' });
    expect((await table(s.table.id)).order).toBeNull();
    const { orderId } = await o.post(`/guest/orders/${w!.id}/accept`, { exclude: [w!.lines[0]!.id] });
    expect((await o.get<OrderView>(`/orders/${orderId}`)).lines.map((l) => l.name)).toEqual(['Ayran']);
    await o.post(`/products/${p('Sütlaç').id}/sold-out`, { soldOut: false });
  });
  it('aynı sipariş iki kez gelirse bir kez yazılır', async () => {
    const s = seat();
    await s.g.req('GET', `/api/table/${s.token}`);
    const body = { id: newId(), token: s.token, lines: [line('Künefe')] };
    const [a, b] = await Promise.all([s.g.req('POST', '/api/order', body), s.g.req('POST', '/api/order', body)]);
    expect([a.status, b.status]).toEqual([200, 200]);
    expect(await pending(s.table.id)).toHaveLength(1);
    expect((await phone().req('POST', '/api/order', body)).status).toBe(409);
  });
  it('reddedilen siparişin nedenini misafir görür; başkasının siparişini görmez', async () => {
    const s = seat();
    await s.g.req('GET', `/api/table/${s.token}`);
    await send(s.g, s.token, [line('Künefe')]);
    const [w] = await pending(s.table.id);
    await o.post(`/guest/orders/${w!.id}/reject`, { reason: 'Mutfak kapandı' });
    expect((await s.g.req<GuestTable>('GET', `/api/table/${s.token}`)).body.orders).toMatchObject([{ status: 'rejected', reason: 'Mutfak kapandı' }]);
    expect((await phone().req<GuestTable>('GET', `/api/table/${s.token}`)).body.orders).toEqual([]);
    expect((await o.req('POST', `/guest/orders/${w!.id}/accept`, {})).body).toMatchObject({ error: 'GUEST_ORDER_DECIDED' });
    expect(await table(s.table.id)).toMatchObject({ order: null, state: 'free' });
  });
  it('ayar kapalıyken sipariş alınmaz', async () => {
    await o.put('/qr-menu', {});
    const s = seat();
    expect((await send(s.g, s.token, [line('Künefe')])).body).toMatchObject({ error: 'GUEST_ORDERING_OFF' });
    expect((await s.g.req<GuestTable>('GET', `/api/table/${s.token}`)).body.ordering).toBe(false);
  });
  it('onaysız gönderim açıksa doğrudan mutfağa gider', async () => {
    await settings({ autoSend: true });
    const s = seat();
    expect((await send(s.g, s.token, [line('Künefe', 2)])).body).toMatchObject({ status: 'accepted' });
    const t = await table(s.table.id);
    expect(t).toMatchObject({ pendingGuestOrders: 0, state: 'occupied' });
    expect((await o.get<OrderView>(`/orders/${t.order!.id}`)).lines).toMatchObject([{ qty: 2000, status: 'sent' }]);
  });
  it('birleşik masadan gelen sipariş ana masanın adisyonuna girer', async () => {
    const [a, b] = [seat(), seat()];
    const x = await o.post<OrderView>('/orders', { id: newId(), type: 'dine_in', tableId: a.table.id });
    await o.post(`/orders/${x.id}/join`, { tableIds: [b.table.id] });
    await send(b.g, b.token, [line('Künefe')]);
    const [w] = await pending(b.table.id);
    expect((await o.post(`/guest/orders/${w!.id}/accept`)).orderId).toBe(x.id);
  });
  it('onay ve ret yetki ister', async () => {
    const s = seat();
    await send(s.g, s.token, [line('Künefe')]);
    const [w] = await pending(s.table.id);
    const cook = await h.staff('kitchen', 'Usta', '7777', 'kitchen');
    expect((await cook.req('POST', `/guest/orders/${w!.id}/accept`, {})).status).toBe(403);
    const waiter = await h.staff('waiter', 'Selin', '8888');
    const { orderId } = await waiter.post(`/guest/orders/${w!.id}/accept`);
    expect((await o.get<OrderView>(`/orders/${orderId}`)).waiter?.name).toBe('Selin');
  });
});

describe('çağrı', () => {
  it('garson çağrısı masada görünür, 30 saniye yinelenmez, cevaplanınca söner', async () => {
    const s = seat();
    expect((await s.g.req<GuestTable>('POST', '/api/call', { token: s.token, kind: 'waiter' })).body.requests).toMatchObject([{ kind: 'waiter', answered: false }]);
    expect(events).toContainEqual(expect.objectContaining({ type: 'guest_call', data: { kind: 'waiter', table: s.table.name, waiterId: null } }));
    expect((await s.g.req('POST', '/api/call', { token: s.token, kind: 'waiter' })).body).toMatchObject({ error: 'GUEST_CALL_WAIT' });
    expect(await table(s.table.id)).toMatchObject({ state: 'attention', calls: ['waiter'] });
    await o.post(`/tables/${s.table.id}/calls/answer`);
    expect(await table(s.table.id)).toMatchObject({ state: 'free', calls: [] });
    expect((await s.g.req<GuestTable>('GET', `/api/table/${s.token}`)).body.requests).toMatchObject([{ kind: 'waiter', answered: true }]);
  });
  it('hesap isteği adisyonu da işaretler', async () => {
    const s = seat();
    const x = await o.post<OrderView>('/orders', { id: newId(), type: 'dine_in', tableId: s.table.id });
    await s.g.req('POST', '/api/call', { token: s.token, kind: 'bill' });
    expect((await o.get<OrderView>(`/orders/${x.id}`)).billRequestedAt).toBeGreaterThan(0);
    await o.post(`/tables/${s.table.id}/calls/answer`);
    expect((await table(s.table.id)).state).toBe('bill');
  });
  it('kapatılan çağrı türü çalışmaz', async () => {
    await settings({ calls: false, billRequests: true });
    const s = seat();
    expect((await s.g.req('POST', '/api/call', { token: s.token, kind: 'waiter' })).body).toMatchObject({ error: 'GUEST_CALLS_OFF' });
    expect((await s.g.req('POST', '/api/call', { token: s.token, kind: 'bill' })).status).toBe(200);
  });
});

describe('kötüye kullanım', () => {
  it('aynı telefondan art arda istek durdurulur; öbür masa etkilenmez', async () => {
    const s = seat();
    const codes: number[] = [];
    for (let i = 0; i < 12; i++) codes.push((await s.g.req('POST', '/api/call', { token: s.token, kind: 'waiter' })).status);
    expect(codes[0]).toBe(200);
    const last = await s.g.req('POST', '/api/call', { token: s.token, kind: 'waiter' });
    expect(last.body).toMatchObject({ error: 'TOO_MANY_REQUESTS' });
    const other = seat();
    expect((await other.g.req('POST', '/api/call', { token: other.token, kind: 'waiter' })).status).toBe(200);
  });
  it('tünelden gelen misafirler ayrı ayrı sayılır', async () => {
    const via = (ipAddress: string) => phone('127.0.0.1').req('GET', '/api/menu?lang=tr', undefined, { 'x-forwarded-for': `sahte, ${ipAddress}` });
    for (let i = 0; i < 120; i++) await via('203.0.113.5');
    expect((await via('203.0.113.5')).status).toBe(429);
    expect((await via('203.0.113.6')).status).toBe(200);
  });
  it('bir masada onay bekleyen sipariş sayısı sınırlıdır', async () => {
    const s = seat();
    for (let i = 0; i < 5; i++) expect((await send(phone(), s.token, [line('Ayran')])).status).toBe(200);
    expect((await send(phone(), s.token, [line('Ayran')])).body).toMatchObject({ error: 'GUEST_TOO_MANY_ORDERS' });
  });
  it('başka siteden gelen ve büyük gövdeli istek kabul edilmez', async () => {
    const s = seat();
    expect((await s.g.req('POST', '/api/call', { token: s.token, kind: 'waiter' }, { 'sec-fetch-site': 'cross-site' })).status).toBe(403);
    expect((await send(s.g, s.token, [line('Ayran')], { note: 'x'.repeat(30_000) })).status).toBe(413);
  });
});
