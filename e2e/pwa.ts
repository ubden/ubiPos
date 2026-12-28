/**
 * Güvenli bağlantı ve çevrimdışı açılış denemesi: kendi sunucusunu boş bir klasörde açar, derlenmiş arayüzü kullanır.
 *   pnpm --filter @ubipos/web build && node e2e/pwa.ts [görüntü klasörü] [--push]
 * --push gerçek tarayıcı bildirim sunucusuna deneme bildirimi yollar (internet gerekir).
 */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from '@playwright/test';
import { DEMO_PINS } from './lib.ts';

const shots = process.argv[2]?.startsWith('--') ? undefined : process.argv[2];
const dir = mkdtempSync(join(tmpdir(), 'qr-pwa-'));
const [port, tls] = [4196, 4197];
const env = { ...process.env, UBIPOS_DATA_DIR: join(dir, 'data'), UBIPOS_PORT: String(port), UBIPOS_GUEST_PORT: '4198', UBIPOS_HTTPS_PORT: String(tls), UBIPOS_GUEST_HTTPS_PORT: '4199' };
const http = `http://localhost:${port}`;
const serve = async () => {
  const p = spawn(process.execPath, ['apps/server/src/main.ts'], { env, stdio: ['ignore', 'pipe', 'inherit'] });
  await new Promise<void>((ok) => p.stdout.on('data', (d) => String(d).includes('hazır') && ok()));
  return { stop: () => new Promise<void>((ok) => { if (p.exitCode !== null || p.signalCode) ok(); else p.once('exit', () => ok()).kill(); }) };
};
const run = (args: string[]) => new Promise<void>((ok, fail) => spawn(process.execPath, args, { stdio: 'ignore' }).once('exit', (c) => (c ? fail(new Error(args.join(' '))) : ok())));

let server = await serve();
await run(['scripts/demo.ts', 'TR', http]);
// Sınama kökü bu bilgisayara kurulmaz; Chrome'a yalnız bu oturum için güven denir.
const context = await chromium.launchPersistentContext(join(dir, 'profil'), { channel: process.env.UBIPOS_BROWSER ?? 'chrome', headless: true, args: ['--ignore-certificate-errors'], viewport: { width: 375, height: 812 }, deviceScaleFactor: 2, permissions: ['notifications'] });
const shot = async (name: string) => { if (shots) await page.screenshot({ path: join(shots, `${name}.png`) }); };
const page = await context.newPage();
const say = (text: string) => console.log(`✓ ${text}`);
try {
  const call = (method: string, url: string, body?: unknown) => page.evaluate(async ([m, u, b]) => {
    const r = await fetch(`/api${u}`, { method: m as string, headers: { 'x-command-id': String(Math.random()), ...(b ? { 'content-type': 'application/json' } : {}) }, ...(b ? { body: b as string } : {}) });
    if (!r.ok) throw new Error(`${u} ${r.status} ${await r.text()}`);
    return r.json();
  }, [method, url, body ? JSON.stringify(body) : null] as const);

  await page.goto(`${http}/secure`);
  await page.getByText('Güvenli bağlantı kapalı').waitFor();
  await call('POST', '/auth/self-pair', { name: 'Telefon' });
  const boot = await call('GET', '/bootstrap');
  await call('POST', '/auth/login', { userId: boot.users.find((u: { name: string }) => u.name === 'Deniz').id, pin: DEMO_PINS.Deniz });

  await page.goto(`${http}/settings/network`);
  await page.getByText('Güvenli bağlantı', { exact: true }).click();
  await page.getByText('Her telefonda bir kez').waitFor();
  await page.getByText('Kilitli telefona bildirim', { exact: true }).click();
  await page.getByText('0 cihaz').waitFor();
  await shot('ag-ayari');
  say('ayardan açıldı');

  await page.goto(`${http}/secure`);
  await page.getByRole('button', { name: 'Güvenli adresi aç' }).click();
  await page.waitForURL(`https://localhost:${tls}/**`);
  await page.getByRole('heading', { name: 'Masalar' }).waitFor();
  say('güvenli adrese giriş yapılmış olarak geçildi');

  await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined));
  await page.reload();
  await page.getByRole('heading', { name: 'Masalar' }).waitFor();
  assert.ok(await page.evaluate(() => !!navigator.serviceWorker.controller), 'arka plan işçisi sayfayı yönetmiyor');
  await page.goto(`https://localhost:${tls}/me`);
  await page.getByText('Telefon kilitliyken haber ver').waitFor();
  await shot('profil');

  if (process.argv.includes('--push')) {
    await page.getByText('Telefon kilitliyken haber ver', { exact: true }).click();
    await page.getByRole('button', { name: 'Deneme bildirimi gönder' }).click({ timeout: 60_000 });
    const title = await page.evaluate(async () => {
      const reg = await navigator.serviceWorker.ready;
      for (let i = 0; i < 60; i++) {
        const [n] = await reg.getNotifications();
        if (n) return n.title;
        await new Promise((r) => setTimeout(r, 500));
      }
      return null;
    });
    assert.equal(title, 'Bildirimler çalışıyor');
    say('gerçek bildirim sunucusundan geçip geldi');
  }

  await page.goto(`https://localhost:${tls}/floor`);
  await page.getByRole('heading', { name: 'Masalar' }).waitFor();
  await server.stop();
  await page.goto(`https://localhost:${tls}/floor`);
  await page.getByText('Sunucuya bağlanılıyor').waitFor();
  await shot('sunucu-kapali');
  server = await serve();
  await page.getByRole('heading', { name: 'Masalar' }).waitFor({ timeout: 30_000 });
  say('sunucu kapalıyken arayüz açıldı, dönünce kendiliğinden bağlandı');
} finally {
  await context.close();
  await server.stop();
  rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
