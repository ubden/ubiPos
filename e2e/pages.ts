/**
 * Derlenmiş demo sayfasını (demo/dist) gerçek tarayıcıda dolaşır: sahip, garson, mutfak ve misafir ayrı sekmelerde aynı sunucuyu görür, bütün ekranlar açılır, kurulum sihirbazı biter.
 * Kullanım: node e2e/pages.ts [ekran görüntüsü klasörü]   (önce: pnpm --filter @ubipos/demo run bake, sonra run build)
 */
import assert from 'node:assert/strict';
import { createReadStream, existsSync, mkdirSync, readFileSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, resolve } from 'node:path';
import { chromium, expect, type Page } from '@playwright/test';

const dist = resolve(import.meta.dirname, '../demo/dist');
const BASE = process.env.DEMO_BASE ?? '/ubiPos/';
const shots = process.argv[2];
if (shots) mkdirSync(shots, { recursive: true });
const TYPES: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.wasm': 'application/wasm', '.webp': 'image/webp', '.png': 'image/png', '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.txt': 'text/plain' };
/** GitHub Pages gibi: bilinmeyen adres 404 koduyla 404.html döner. */
const web = createServer((req, res) => {
  const path = decodeURIComponent(new URL(req.url ?? '/', 'http://x').pathname);
  let file = path.startsWith(BASE) ? join(dist, path.slice(BASE.length)) : '';
  if (file && existsSync(file) && statSync(file).isDirectory()) file = join(file, 'index.html');
  const ok = !!file && existsSync(file);
  res.writeHead(ok ? 200 : 404, { 'content-type': TYPES[ok ? extname(file) : '.html'] ?? 'application/octet-stream' });
  createReadStream(ok ? file : join(dist, '404.html')).pipe(res);
});
await new Promise<void>((done) => web.listen(0, '127.0.0.1', done));
const site = `http://127.0.0.1:${(web.address() as { port: number }).port}${BASE}`;

const text = (key: string, lang = 'tr'): string => {
  const [ns, path] = key.split(':') as [string, string];
  return path.split('.').reduce((o, k) => o[k], JSON.parse(readFileSync(resolve(import.meta.dirname, `../packages/i18n/locales/${lang}/${ns}.json`), 'utf8')));
};

const errors: string[] = [];
const started = performance.now();
const tell = (what: string) => console.log(`${((performance.now() - started) / 1000).toFixed(1)} sn  ${what}`);
const browser = await chromium.launch({ channel: process.env.UBIPOS_BROWSER ?? 'chrome' });
/** Her ziyaretçinin kendi tarayıcısı, kendi demo sunucusu vardır. */
async function visitor(locale: string) {
  const ctx = await browser.newContext({ locale, viewport: { width: 1366, height: 768 }, acceptDownloads: true });
  ctx.setDefaultTimeout(25_000);
  ctx.on('page', (p) => {
    p.on('pageerror', (e) => errors.push(`${p.url()}: ${e.message}`));
    p.on('console', (m) => m.type() === 'error' && !/404/.test(m.text()) && errors.push(`${p.url()}: ${m.text()}`));
    p.on('request', (r) => !r.url().startsWith(site) && !/^(blob|data):/.test(r.url()) && errors.push(`dışarı istek: ${r.url()}`));
  });
  return async (path: string, width = 1366, height = 768): Promise<Page> => {
    const p = await ctx.newPage();
    await p.setViewportSize({ width, height });
    await p.goto(site + path);
    return p;
  };
}
const shot = async (p: Page, name: string) => {
  if (!shots) return;
  await p.waitForTimeout(500);
  await p.screenshot({ path: join(shots, `${name}.png`) });
};
const button = (p: Page, key: string) => p.getByRole('button', { name: text(key), exact: true });
const inside = (p: Page) => p.getByRole('navigation').first().waitFor();

/** Sipariş telefondan girer, mutfakta görünür; misafirin siparişi kasaya düşer. */
async function live(): Promise<void> {
  const open = await visitor('tr-TR');
  const owner = await open('?lang=tr');
  await inside(owner);
  tell('sahip içeride');
  const [kitchen, waiter] = await Promise.all([open('?as=kitchen&lang=tr', 1180, 820), open('?as=waiter&lang=tr', 390, 844)]);
  await Promise.all([kitchen.waitForURL(/kitchen/), waiter.waitForURL(/floor/)]);
  await shot(owner, 'masalar');

  await waiter.getByRole('button', { name: new RegExp(`^2, ${text('floor:state.free')}`) }).first().click();
  const skip = button(waiter, 'floor:skipGuests');
  const categories = waiter.getByRole('navigation', { name: text('pos:categories') });
  await expect(skip.or(categories).first()).toBeVisible();
  if (await skip.isVisible()) await skip.click();
  await waiter.getByRole('button', { name: /^Humus/ }).first().click();
  await shot(waiter, 'garson-siparis');
  await button(waiter, 'pos:send').click();
  await expect(owner.getByRole('button', { name: new RegExp(`^2, ${text('floor:state.occupied')}`) }).first()).toBeVisible();
  await expect(kitchen.getByText('Humus').first()).toBeVisible();
  await shot(kitchen, 'mutfak');
  tell('garsonun siparişi kasada ve mutfakta');

  const table = await owner.evaluate(() => (window as unknown as { demoLink: { table: string } }).demoLink.table);
  const guest = await open(`qr/t/${table}?lang=tr`, 390, 844);
  await expect.poll(() => guest.locator('img').first().evaluate((i: HTMLImageElement) => i.naturalWidth)).toBeGreaterThan(100);
  await shot(guest, 'misafir');
  const menu = await guest.evaluate(async () => (await fetch('/api/menu?lang=tr')).json());
  const dish = menu.categories.flatMap((c: any) => c.products).find((p: any) => p.orderable && !p.soldOut && !p.groups.length);
  const sent = await guest.evaluate(async ([token, dish]) => {
    const r = await fetch('/api/order', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ token, id: crypto.randomUUID(), lines: [{ productId: dish.id, portionId: dish.portions[0].id, qty: 1 }] }) });
    return { status: r.status, body: await r.text() };
  }, [table, dish] as const);
  assert.equal(sent.status, 200, sent.body);
  await expect.poll(() => owner.evaluate(async () => (await (await fetch('/api/guest/orders')).json()).length)).toBeGreaterThan(0);
  await shot(owner, 'misafir-siparisi');
  tell('misafirin siparişi kasada');

  await owner.goto(`${site}bills`);
  await inside(owner);
  const job = await owner.evaluate(async () => {
    const [bill] = (await (await fetch('/api/print-jobs')).json()) as { id: string }[];
    const r = bill ? await fetch(`/api/print-jobs/${bill.id}/preview.png`) : null;
    return { status: r?.status, size: (await r?.arrayBuffer())?.byteLength ?? 0 };
  });
  assert.ok(job.status === 200 && job.size > 3000, `fiş görüntüsü: ${JSON.stringify(job)}`);
  await shot(owner, 'hesaplar');
  tell('fiş çizildi');
}
/** Bütün ekranlar açılır; dosyalar iner, tarayıcıda olmayan işler bunu söyler. */
async function tour(): Promise<void> {
  const open = await visitor('de-DE');
  const p = await open('');
  await inside(p);
  assert.equal(await p.evaluate(() => document.documentElement.lang), 'de');
  await p.goto(`${site}?lang=tr`);
  await inside(p);
  const look = async (path: string, name: string) => {
    await p.evaluate((to) => {
      history.pushState({}, '', to);
      dispatchEvent(new PopStateEvent('popstate'));
    }, BASE + path);
    await expect(p.locator('main').first()).not.toBeEmpty();
    await p.waitForTimeout(500);
    await expect(p.locator('.animate-spin')).toHaveCount(0);
    assert.equal(await p.getByText(text('common:crash.title')).count() + await p.getByText(text('errors:INTERNAL')).count(), 0, path);
    await shot(p, name);
  };
  for (const [path, name] of [['menu/qr', 'qr-ayar'], ['delivery', 'paket'], ['reservations', 'rezervasyon'], ['customers', 'musteriler'], ['cash', 'kasa'], ['day', 'gun'], ['stock', 'stok'], ['menu', 'menu'], ['menu/layout', 'yerlesim'], ['floor/edit', 'masa-duzeni'], ['quick', 'hizli'], ['settings/about', 'hakkinda'], ['settings/network', 'ag'], ['settings/printers', 'yazicilar'], ['settings/rules', 'kurallar'], ['reports/overview?period=month', 'rapor']] as const) await look(path, name);
  const file = await p.evaluate(async () => {
    const q = new URLSearchParams({ period: 'week' });
    const r = await fetch(`/api/reports/products/file?format=xlsx&${q}`);
    const b = new Uint8Array(await r.arrayBuffer());
    const pdf = await fetch(`/api/reports/products/file?format=pdf&${q}`);
    return { status: r.status, kind: String.fromCharCode(...b.slice(0, 2)), size: b.length, pdf: await pdf.text() };
  });
  assert.deepEqual([file.status, file.kind, file.pdf], [200, 'PK', '{"error":"BROWSER_DEMO"}'], JSON.stringify(file));
  await look('settings/backup', 'yedek');
  await button(p, 'settings:backup.now').click();
  await expect(p.getByText('tarayıcı demosunda yapılamaz')).toBeVisible();
  await shot(p, 'yedek-yok');
  tell('ekranlar gezildi');
}
/** İlk kurulum: boş veritabanı, sihirbaz, baştan kurma. */
async function wizard(): Promise<void> {
  const open = await visitor('tr-TR');
  const p = await open('?setup=1&lang=tr');
  const next = button(p, 'common:next');
  await p.getByRole('radio', { name: 'Türkçe', exact: true }).click();
  await p.getByRole('radio', { name: text('setup:language.TR') }).click();
  await next.click();
  await shot(p, 'kurulum');
  await p.getByRole('radio', { name: text('setup:start.fresh.title') }).click();
  await next.click();
  await p.getByLabel(text('setup:venue.name')).fill('Deneme Lokantası');
  await p.getByLabel(text('setup:venue.owner')).fill('Deniz');
  await p.getByLabel(text('setup:venue.pin')).fill('1234');
  for (let i = 0; i < 3; i++) await next.click();
  await p.getByRole('radio', { name: text('setup:printer.virtual') }).click();
  await button(p, 'setup:finish').click();
  await expect(p.getByRole('button', { name: new RegExp(`^3, ${text('floor:state.free')}`) }).first()).toBeVisible();
  await shot(p, 'kuruldu');
  tell('sihirbaz bitti');
}
await Promise.all([live(), tour(), wizard()].map((x) => x.catch((e) => errors.push(String((e as Error).stack ?? e)))));
await browser.close();
web.close();
for (const e of errors) console.error(e);
console.log(errors.length ? `${errors.length} sorun` : 'Demo sayfası çalışıyor');
process.exit(errors.length ? 1 : 0);
