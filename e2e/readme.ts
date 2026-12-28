/**
 * README görüntülerini (docs/images/<dil>/*.webp) ve uygulama kurulum görüntülerini (apps/web/public/shots) üretir. Önce `pnpm build`, sonra `node e2e/readme.ts [tr en de]`.
 * Her dil kendi geçici sunucusunda, kurulumdaki demo verisiyle çalışır.
 */
import { execFileSync, spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import type { Page } from '@playwright/test';
import { open, type OpenOptions, type Session } from './lib.ts';
import { cover, type Lang } from './picture.ts';

const root = resolve(import.meta.dirname, '..');
/** Sunucunun fiş çizmek için kullandığı kitaplık; görüntüleri birleştirir ve WebP yazar. */
const { createCanvas, loadImage } = createRequire(join(root, 'apps/server/package.json'))('@napi-rs/canvas');
const DAY = 86_400_000;
const PORTS: Record<Lang, number> = { tr: 4310, en: 4320, de: 4330 };
const THEMES = ['roast', 'meyhane', 'patisserie', 'burger'];

async function serve(data: string, port: number) {
  const env = { ...process.env, UBIPOS_DATA_DIR: data, UBIPOS_PORT: String(port), UBIPOS_GUEST_PORT: String(port + 1), UBIPOS_HTTPS_PORT: String(port + 2), UBIPOS_GUEST_HTTPS_PORT: String(port + 3), UBIPOS_HOST: '127.0.0.1', UBIPOS_LOG: 'error' };
  const p = spawn(process.execPath, ['apps/server/src/main.ts'], { cwd: root, env, stdio: ['ignore', 'ignore', 'inherit'] });
  for (let i = 0; !(await fetch(`http://127.0.0.1:${port}/api/health`).then((r) => r.ok, () => false)); i++) {
    if (i > 200) throw new Error('sunucu açılmadı');
    await new Promise((r) => setTimeout(r, 100));
  }
  return () => new Promise<void>((ok) => { p.once('exit', () => ok()); p.kill(); });
}

type Api = <T = any>(method: string, url: string, body?: unknown) => Promise<T>;
/** Demoya birkaç masa ve görüntülerde kullanılacak, tanıdık ürünlü bir adisyon ekler. */
async function fill(api: Api, lang: Lang): Promise<string> {
  const at = ['tr', 'en', 'de'].indexOf(lang);
  const cat = await api('GET', '/catalog');
  const { tables } = await api('GET', '/floor');
  const table = (name: string) => tables.find((t: any) => t.name === name).id;
  const named = (names: [string, string, string][]) => names.map((n) => ({ id: randomUUID(), productId: cat.products.find((p: any) => p.name === n[at]).id, qty: 1000 }));
  type Names = [string, string, string];
  const [soup, adana, ayran, kunefe, coffee]: [Names, Names, Names, Names, Names] = [['Mercimek çorbası', 'Lentil soup', 'Linsensuppe'], ['Adana kebap', 'Adana kebab', 'Adana Kebap'], ['Ayran', 'Ayran', 'Ayran'], ['Künefe', 'Künefe', 'Künefe'], ['Türk kahvesi', 'Turkish coffee', 'Türkischer Mokka']];
  const chicken: [string, string, string] = ['Tavuk şiş', 'Chicken skewer', 'Hähnchenspieß'];
  const start = async (name: string, guests: number, lines: [string, string, string][]) => {
    const id = randomUUID();
    await api('POST', '/orders', { id, type: 'dine_in', tableId: table(name), guests });
    await api('POST', `/orders/${id}/lines`, { lines: named(lines) });
    await api('POST', `/orders/${id}/send`, { hold: false });
    return id;
  };
  await start('4', 3, [soup, chicken, ayran]);
  await start('19', 2, [coffee, kunefe]);
  const show = await start('9', 4, [soup, adana, chicken, ayran]);
  // Son ikisi henüz gönderilmemiştir; ekran "Gönder" düğmesini de gösterir.
  await api('POST', `/orders/${show}/lines`, { lines: named([kunefe, coffee]) });
  const tomorrow = new Date();
  tomorrow.setDate(tomorrow.getDate() + 1);
  for (const [name, guests, h, m] of [['Selin Aydın', 2, 12, 0], ['Mert Şahin', 4, 12, 30], ['Anna Weber', 3, 13, 0], ['Emre Koç', 5, 13, 30], ['Paul Richter', 2, 14, 0], ['Derya Aksoy', 6, 18, 30], ['Gizem Polat', 4, 19, 0], ['Marie Schulz', 4, 19, 30], ['Nina Fischer', 2, 20, 0], ['Kaan Erdem', 3, 20, 30]] as const) {
    await api('PUT', `/reservations/${randomUUID()}`, { name, guests, startAt: tomorrow.setHours(h, m, 0, 0), note: '', phone: '' });
  }
  return show;
}

const webp = async (file: string, png: Buffer, quality = 86): Promise<void> => {
  const img = await loadImage(png);
  const c = createCanvas(img.width, img.height);
  c.getContext('2d').drawImage(img, 0, 0);
  writeFileSync(file, c.toBuffer('image/webp', quality));
};
/** Görüntüleri saydam zeminde yan yana koyar: masaüstü köşeleri hafif, telefon köşeleri çok yuvarlak. */
async function compose(file: string, w: number, h: number, parts: { png: Buffer; x: number; y: number; w: number; r: number; frame: number }[]) {
  const c = createCanvas(w, h);
  const g = c.getContext('2d');
  for (const p of parts) {
    const img = await loadImage(p.png);
    const ph = Math.round((img.height * p.w) / img.width);
    g.fillStyle = p.frame > 2 ? '#14202b' : '#c9d0d8';
    g.beginPath();
    g.roundRect(p.x - p.frame, p.y - p.frame, p.w + 2 * p.frame, ph + 2 * p.frame, p.r + p.frame);
    g.fill();
    g.save();
    g.beginPath();
    g.roundRect(p.x, p.y, p.w, ph, p.r);
    g.clip();
    g.drawImage(img, p.x, p.y, p.w, ph);
    g.restore();
  }
  writeFileSync(file, c.toBuffer('image/webp', 86));
}

async function shoot(lang: Lang): Promise<void> {
  const port = PORTS[lang];
  const base = `http://localhost:${port}`;
  const out = join(root, 'docs/images', lang);
  mkdirSync(out, { recursive: true });
  const data = mkdtempSync(join(tmpdir(), `qr-readme-${lang}-`));
  const stop = await serve(data, port);
  const opened: Session[] = [];
  /** Bir adım hata verirse açık kalan tarayıcı betiği bekletmesin. */
  const browser = async (o: OpenOptions) => {
    const s = await open({ base, lang, ...o });
    s.page.setDefaultTimeout(10_000);
    opened.push(s);
    return s;
  };
  try {
    execFileSync(process.execPath, ['scripts/demo.ts', lang === 'tr' ? 'TR' : 'DE', base, lang], { cwd: root });
    const setup = await browser({ fresh: true });
    const show = await fill(setup.api, lang);
    await setup.close();

    const till = await browser({ size: [1440, 900] });
    const settle = async (p: Page, staff = true) => {
      await p.waitForLoadState('networkidle').catch(() => {});
      // Görüntülerin hepsi demodur; README bunu bir kez yazar.
      if (staff) await p.addStyleTag({ content: '.no-print.bg-amber,.no-print.border-b{display:none!important}' });
      await p.evaluate(() => document.fonts.ready);
      await p.waitForTimeout(700);
    };
    const shot = async (path: string, before?: (p: Page) => Promise<unknown>) => {
      await till.page.goto(path);
      await settle(till.page);
      if (before) {
        await before(till.page);
        await settle(till.page);
      }
      return till.page.screenshot();
    };
    const label = (ns: string, key: string): string => key.split('.').reduce((o: any, k) => o[k], JSON.parse(execFileSync(process.execPath, ['-p', `JSON.stringify(require('./packages/i18n/locales/${lang}/${ns}.json'))`], { cwd: root, encoding: 'utf8' })));
    const floor = await shot('/floor');
    await webp(join(out, 'order.webp'), await shot(`/order/${show}`));
    await webp(join(out, 'payment.webp'), await shot(`/order/${show}`, async (p) => {
      await p.getByRole('button', { name: label('pos', 'send'), exact: true }).click();
      await p.waitForTimeout(500);
      if (!p.url().includes(show)) await p.goto(`/order/${show}`);
      await p.getByRole('button', { name: label('pos', 'pay'), exact: true }).click();
      // "Mutfağa gitti" yazısı ara toplamı kapatmasın.
      await p.waitForTimeout(6000);
      await p.getByRole('radio', { name: label('pos', 'mode.people') }).or(p.getByRole('button', { name: label('pos', 'mode.people'), exact: true })).first().click();
    }));
    const day = (n: number) => new Date(Date.now() - n * DAY).toLocaleDateString('sv');
    await webp(join(out, 'reports.webp'), await shot(`/reports/overview?period=custom&from=${day(29)}&to=${day(0)}`));
    await webp(join(out, 'reservations.webp'), await shot('/reservations', async (p) => p.getByRole('radio', { name: label('reservations', 'tomorrow') }).click()));
    await webp(join(out, 'receipt.webp'), await shot('/settings/receipt'));
    const phone = await browser({ size: [390, 844] });
    await phone.page.goto(`/order/${show}`);
    await settle(phone.page);
    const waiter = await phone.page.screenshot();
    // Tarayıcının "uygulamayı yükle" penceresinde görünenler.
    const app = join(root, 'apps/web/public/shots');
    mkdirSync(app, { recursive: true });
    for (const name of ['floor', 'kitchen']) {
      await phone.page.goto(`/${name}`);
      await settle(phone.page);
      await webp(join(app, `${lang}-${name}-narrow.webp`), await phone.page.screenshot(), 78);
    }
    const wide = await browser({ size: [1280, 800] });
    await wide.page.goto('/floor');
    await settle(wide.page);
    await webp(join(app, `${lang}-floor-wide.webp`), await wide.page.screenshot(), 78);
    await wide.close();
    const dark = await browser({ size: [1440, 900], dark: true });
    await dark.page.goto('/kitchen');
    await settle(dark.page);
    await webp(join(out, 'kitchen.webp'), await dark.page.screenshot());
    // Arama penceresi bütün ekranlarda açılır, bu yüzden sonda.
    await webp(join(out, 'delivery.webp'), await shot('/delivery', async () => till.api('POST', '/callerid/test', { number: lang === 'tr' ? '0532 000 13 13' : '030 23125 103' })));
    await dark.close();

    await cover(lang, floor, waiter, join(out, 'hero.webp'));

    const menus: Buffer[] = [];
    const qr = (await till.api('GET', '/qr-menu')) as any;
    for (const theme of THEMES) {
      await till.api('PUT', '/qr-menu', { ...qr.settings, theme });
      const p = await phone.context.newPage();
      await p.goto(`http://localhost:${port + 1}/?lang=${lang}`);
      await settle(p, false);
      menus.push(await p.screenshot());
      await p.close();
    }
    await compose(join(out, 'qr-menu.webp'), 1600, 800, menus.map((png, i) => ({ png, x: 24 + i * 400, y: 14, w: 352, r: 34, frame: 9 })));
    const errors = [...till.errors, ...phone.errors];
    console.log(`${lang}: tamam${errors.length ? `, konsol: ${[...new Set(errors)].join(' | ')}` : ''}`);
  } finally {
    await Promise.allSettled(opened.map((s) => s.close()));
    await stop();
    rmSync(data, { recursive: true, force: true, maxRetries: 5 });
  }
}

const asked = process.argv.slice(2) as Lang[];
const results = await Promise.allSettled((asked.length ? asked : (Object.keys(PORTS) as Lang[])).map(shoot));
for (const r of results) if (r.status === 'rejected') {
  console.error(r.reason);
  process.exitCode = 1;
}
