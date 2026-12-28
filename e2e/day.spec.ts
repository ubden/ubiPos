/**
 * Bir iş günü, gerçek ekranlarla: kurulum, kasa açma, garson telefonundan sipariş, mutfak, bölünmüş ödeme, gün sonu.
 * Düğmeler çeviri dosyasındaki adlarıyla aranır; aynı senaryo Türkiye (Türkçe) ve Almanya (Almanca) için çalışır.
 * Derlenmiş arayüz kullanılır: önce `pnpm build`.
 * UBIPOS_SERVICE=ubiPos verilirse bu bilgisayara yeni kurulmuş, henüz ayarlanmamış Windows hizmeti denenir (yönetici olarak; yalnız Türkiye).
 */
import { execFileSync, spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { type BrowserContext, chromium, expect, type Page, test } from '@playwright/test';
import { DEMO_PINS } from './lib.ts';

const root = resolve(import.meta.dirname, '..');
const service = process.env.UBIPOS_SERVICE;
const base = `http://localhost:${service ? 4100 : 4196}`;
const PINS = { owner: DEMO_PINS.Deniz as string, waiter: DEMO_PINS.Elif as string, kitchen: DEMO_PINS.Mutfak as string };

async function serve(data: string) {
  if (service) {
    const running = () => execFileSync('sc.exe', ['query', service], { encoding: 'utf8' }).includes('RUNNING');
    if (!running()) execFileSync('net.exe', ['start', service]);
    await expect.poll(() => fetch(`${base}/api/health`).then((r) => r.ok, () => false), { timeout: 30_000 }).toBe(true);
    return async () => { if (running()) execFileSync('net.exe', ['stop', service]); };
  }
  const env = { ...process.env, UBIPOS_DATA_DIR: data, UBIPOS_PORT: '4196', UBIPOS_GUEST_PORT: '4197', UBIPOS_HTTPS_PORT: '4198', UBIPOS_GUEST_HTTPS_PORT: '4199' };
  const p = spawn(process.execPath, ['apps/server/src/main.ts'], { cwd: root, env, stdio: ['ignore', 'pipe', 'inherit'] });
  await new Promise<void>((ok) => p.stdout.on('data', (d) => String(d).includes('hazır') && ok()));
  return () => new Promise<void>((ok) => { if (p.exitCode !== null || p.signalCode) ok(); else p.once('exit', () => ok()).kill(); });
}
/** Ekrandaki yazıyı çeviri dosyasından bulur: tr('pos:send'). */
function texts(lang: string) {
  const files = new Map<string, any>();
  return (key: string, params: Record<string, string | number> = {}): string => {
    const [ns, path] = key.split(':') as [string, string];
    if (!files.has(ns)) files.set(ns, JSON.parse(readFileSync(join(root, `packages/i18n/locales/${lang}/${ns}.json`), 'utf8')));
    const v = path.split('.').reduce((o, k) => o?.[k], files.get(ns));
    if (typeof v !== 'string') throw new Error(`Çeviri yok: ${key}`);
    return v.replace(/\{\{(\w+)\}\}/g, (_, k) => String(params[k] ?? ''));
  };
}
const caller = (c: BrowserContext) => async <T = any>(method: string, url: string, data?: object): Promise<T> => {
  const r = await c.request.fetch(`${base}/api${url}`, { method, headers: { 'x-command-id': randomUUID() }, ...(data ? { data } : {}) });
  if (!r.ok()) throw new Error(`${method} ${url}: ${r.status()} ${await r.text()}`);
  return r.json();
};

for (const country of service ? (['TR'] as const) : (['TR', 'DE'] as const)) {
  test(`bir iş günü, ${country}`, async () => {
    const tr = texts(country === 'TR' ? 'tr' : 'de');
    const data = mkdtempSync(join(tmpdir(), 'qr-gun-'));
    let stop = await serve(data);
    const browser = await chromium.launch({ channel: process.env.UBIPOS_BROWSER ?? 'chrome' });
    const errors: string[] = [];
    const device = async (name: string, width: number, height: number) => {
      const c = await browser.newContext({ baseURL: base, viewport: { width, height }, hasTouch: width < 900, isMobile: width < 900, locale: country === 'TR' ? 'tr-TR' : 'de-DE' });
      const page = await c.newPage();
      page.setDefaultTimeout(15_000);
      page.on('pageerror', (e) => errors.push(`${name}: ${e}`));
      return { page, c, api: caller(c) };
    };
    const button = (p: Page, key: string, params?: Record<string, string | number>) => p.getByRole('button', { name: tr(key, params), exact: true });
    const table = (p: Page, name: string, state: string) => p.getByRole('button', { name: new RegExp(`^${name}, ${tr(`floor:state.${state}`)}(,|$)`) });
    const pin = async (p: Page, who: string, code: string) => {
      await p.getByRole('button', { name: who }).click();
      await p.getByText(tr('auth:pin')).first().waitFor();
      await p.keyboard.type(code, { delay: 40 });
    };

    try {
      const till = await device('kasa', 1366, 768);
      await test.step('kurulum sihirbazı', async () => {
        const p = till.page;
        await p.goto('/');
        await p.getByRole('radio', { name: country === 'TR' ? 'Türkçe' : 'Deutsch', exact: true }).click();
        await p.getByRole('radio', { name: tr(`setup:language.${country}`) }).click();
        await button(p, 'common:next').click();
        await p.getByRole('radio', { name: tr('setup:start.fresh.title') }).click();
        await button(p, 'common:next').click();
        await p.getByLabel(tr('setup:venue.name')).fill('Deneme Lokantası');
        await p.getByLabel(tr('setup:venue.owner')).fill('Deniz');
        await p.getByLabel(tr('setup:venue.pin')).fill(PINS.owner);
        for (let i = 0; i < 3; i++) await button(p, 'common:next').click();
        await p.getByRole('radio', { name: tr('setup:printer.virtual') }).click();
        await button(p, 'setup:finish').click();
        await expect(table(p, '3', 'free').first()).toBeVisible();
      });

      const cat = await till.api('GET', '/catalog');
      const simple = cat.products.filter((p: any) => !p.openPrice && !p.modifierGroupIds.length).slice(0, 3);
      expect(simple.length).toBe(3);

      const phone = await device('telefon', 390, 844);
      const kitchen = await device('mutfak', 1280, 800);
      await test.step('personel ve cihazlar', async () => {
        const roles = await till.api('GET', '/roles');
        for (const [name, key, code] of [['Elif', 'waiter', PINS.waiter], ['Usta', 'kitchen', PINS.kitchen]] as const) {
          await till.api('PUT', `/users/${randomUUID()}`, { name, color: '#0f8b8d', roleId: roles.find((r: any) => r.key === key).id, pin: code });
        }
        for (const [d, name, mode] of [[phone, 'Telefon', 'waiter'], [kitchen, 'Mutfak', 'kitchen']] as const) {
          const { code } = await till.api('POST', '/devices/pairings', { name, mode });
          await d.page.goto('/');
          await d.page.getByLabel(tr('auth:pair.code')).fill(code);
          await button(d.page, 'auth:pair.button').click();
        }
        await pin(phone.page, 'Elif', PINS.waiter);
        await kitchen.page.getByText(tr('kitchen:empty')).waitFor();
      });

      await test.step('kasayı aç', async () => {
        await till.page.goto('/cash');
        await button(till.page, 'cash:open').click();
        await till.page.getByText(tr('cash:expected')).waitFor();
        await till.page.goto('/floor');
      });

      const add = async (p: Page, name: string) => p.getByRole('button', { name: new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`) }).first().click();
      const openTable = async (p: Page, state: string) => {
        await table(p, '3', state).first().click();
        // Boş masada doğrudan sipariş, dolu masada adisyon açılır; araya kişi sayısı penceresi girebilir.
        const skip = button(p, 'floor:skipGuests');
        await expect(p.getByRole('navigation', { name: tr('pos:categories') }).or(skip).first()).toBeVisible();
        if (await skip.isVisible()) await skip.click();
        await p.getByRole('navigation', { name: tr('pos:categories') }).waitFor();
      };
      const search = async (p: Page, name: string) => {
        const box = p.getByPlaceholder(tr('pos:searchProduct'));
        if (!(await box.isVisible())) await button(p, 'pos:searchProduct').click();
        await box.fill(name);
        await add(p, name);
      };

      await test.step('garson telefondan sipariş alır, masa kasada kendiliğinden dolar', async () => {
        await openTable(phone.page, 'free');
        for (const x of simple) await search(phone.page, x.name);
        await button(phone.page, 'pos:send').click();
        const t = Date.now();
        await expect(table(till.page, '3', 'occupied').first()).toBeVisible();
        console.log(`    kasada göründü: ${Date.now() - t} ms`);
      });
      const orderId = (await till.api('GET', '/floor')).tables.find((x: any) => x.name === '3').order.id as string;
      const lines = async () => (await till.api('GET', `/orders/${orderId}`)).lines as any[];

      await test.step('mutfak hazırlar, garson görür', async () => {
        const done = button(kitchen.page, 'kitchen:done');
        await done.first().waitFor();
        while (await done.count()) {
          const n = await done.count();
          await done.first().click();
          await expect(done).toHaveCount(n - 1);
        }
        await expect.poll(async () => (await lines()).every((l) => l.kitchen === 'ready' || l.kitchen === 'served')).toBe(true);
      });

      await test.step('iki cihaz aynı masaya aynı anda yazar', async () => {
        await openTable(till.page, 'ready');
        const before = (await lines()).length;
        await Promise.all([search(till.page, simple[0].name), search(phone.page, simple[1].name)]);
        await Promise.all([button(till.page, 'pos:send').click(), button(phone.page, 'pos:send').click()]);
        await expect.poll(async () => (await lines()).length).toBe(before + 2);
      });

      await test.step('bağlantı koparken gönderilen sipariş bir kez gider', async () => {
        const before = (await lines()).length;
        await phone.c.setOffline(true);
        await search(phone.page, simple[2].name);
        await button(phone.page, 'pos:send').click();
        await phone.page.waitForTimeout(1500);
        expect((await lines()).length).toBe(before);
        await phone.c.setOffline(false);
        await expect.poll(async () => (await lines()).length, { timeout: 30_000 }).toBe(before + 1);
        await phone.page.waitForTimeout(1500);
        expect((await lines()).length).toBe(before + 1);
      });

      await test.step('sunucu yeniden başlar, ekranlar kaldığı yerden sürer', async () => {
        const before = await lines();
        await stop();
        stop = await serve(data);
        expect(await lines()).toEqual(before);
        await search(phone.page, simple[0].name);
        await button(phone.page, 'pos:send').click();
        await expect.poll(async () => (await lines()).length, { timeout: 30_000 }).toBe(before.length + 1);
      });

      await test.step('hesap ikiye bölünür, nakit ve kartla ödenir; masa garsonda kendiliğinden boşalır', async () => {
        await phone.page.goto('/floor');
        await expect(table(phone.page, '3', 'occupied').or(table(phone.page, '3', 'ready')).first()).toBeVisible();
        const p = till.page;
        await p.goto(`/order/${orderId}`);
        await button(p, 'pos:pay').click();
        await p.getByRole('radio', { name: tr('pos:mode.people') }).or(button(p, 'pos:mode.people')).first().click();
        const methods = (await till.api('GET', '/payment-methods')) as any[];
        const name = (kind: string) => methods.find((m) => m.kind === kind).name as string;
        await p.getByRole('button', { name: name('cash'), exact: true }).click();
        await p.waitForTimeout(400);
        await p.getByRole('button', { name: name('card'), exact: true }).click();
        const t = Date.now();
        await expect(table(phone.page, '3', 'free').first()).toBeVisible();
        console.log(`    telefonda boşaldı: ${Date.now() - t} ms`);
        await p.getByText(tr('pos:billClosed')).first().waitFor();
      });

      await test.step('gün sonu', async () => {
        const p = till.page;
        await p.goto('/cash');
        await button(p, 'cash:close').click();
        await p.getByText(tr('cash:byTotal'), { exact: true }).click();
        const s = (await till.api('GET', '/cash/current')).session;
        await p.getByLabel(tr('cash:counted')).fill((s.expected / 100).toFixed(2).replace('.', ','));
        await button(p, 'cash:closeYes').click();
        await p.goto('/day');
        await p.getByText(tr('cash:allCounted')).waitFor();
        await button(p, 'cash:closeDay').click();
        await p.getByRole('dialog').or(p.getByRole('alertdialog')).getByRole('button', { name: tr('cash:closeDay') }).click();
        await expect(p.getByText(tr('cash:dayClosed', { n: 1 })).first()).toBeVisible();
        const [z] = await till.api('GET', '/cash/closures');
        const total = (await till.api('GET', '/catalog')).products;
        const price = (i: number) => total.find((x: any) => x.id === simple[i].id).portions[0].price as number;
        const expected = 3 * price(0) + 2 * price(1) + 2 * price(2);
        expect(z.summary.gross).toBe(expected);
        expect(z.summary.payments.reduce((a: number, x: any) => a + x.amount, 0)).toBe(expected);
        expect(z.summary.payments.length).toBe(2);
      });
      expect(errors).toEqual([]);
    } catch (e) {
      for (const [i, c] of browser.contexts().entries()) for (const p of c.pages()) await p.screenshot({ path: join(root, `e2e/.state/hata-${country}-${i}.png`) }).catch(() => undefined);
      throw e;
    } finally {
      await browser.close();
      if (!service) await stop();
      rmSync(data, { recursive: true, force: true, maxRetries: 5 });
    }
  });
}
