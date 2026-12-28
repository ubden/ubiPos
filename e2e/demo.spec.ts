/**
 * Kurulumda demo seçimi: demo verisiyle kur, kişilerle gir, sonra "Baştan kur" ile boş kurulum ekranına dön.
 * Derlenmiş arayüz kullanılır: önce `pnpm build`. UBIPOS_SHOTS=klasör verilirse ekran görüntüsü de bırakır.
 */
import { spawn } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { chromium, expect, type Page, test } from '@playwright/test';

const root = resolve(import.meta.dirname, '..');
const base = 'http://localhost:4186';
const text = (ns: string, key: string): string => key.split('.').reduce((o, k) => o[k], JSON.parse(readFileSync(join(root, `packages/i18n/locales/tr/${ns}.json`), 'utf8')));

test('demo verisiyle kurulum ve baştan kurma', async () => {
  const data = mkdtempSync(join(tmpdir(), 'qr-demo-'));
  const env = { ...process.env, UBIPOS_DATA_DIR: data, UBIPOS_PORT: '4186', UBIPOS_GUEST_PORT: '4187', UBIPOS_HTTPS_PORT: '4188', UBIPOS_GUEST_HTTPS_PORT: '4189' };
  const child = spawn(process.execPath, ['apps/server/src/main.ts'], { cwd: root, env, stdio: ['ignore', 'ignore', 'inherit'] });
  const browser = await chromium.launch({ channel: process.env.UBIPOS_BROWSER ?? 'chrome' });
  try {
    await expect.poll(() => fetch(`${base}/api/health`).then((r) => r.ok, () => false), { timeout: 30_000 }).toBe(true);
    const page = await (await browser.newContext({ baseURL: base, viewport: { width: 1366, height: 768 }, locale: 'tr-TR' })).newPage();
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    const shot = async (p: Page, name: string) => {
      if (!process.env.UBIPOS_SHOTS) return;
      await p.waitForTimeout(400);
      await p.screenshot({ path: join(process.env.UBIPOS_SHOTS, `${name}.png`) });
      await p.setViewportSize({ width: 375, height: 812 });
      await p.waitForTimeout(400);
      await p.screenshot({ path: join(process.env.UBIPOS_SHOTS, `${name}-375.png`) });
      await p.setViewportSize({ width: 1366, height: 768 });
    };
    const next = page.getByRole('button', { name: text('common', 'next'), exact: true });

    await page.goto('/');
    await page.getByRole('radio', { name: 'Türkçe', exact: true }).click();
    await page.getByRole('radio', { name: text('setup', 'language.TR') }).click();
    await next.click();
    await expect(next).toBeDisabled();
    await shot(page, 'baslangic');
    await page.getByRole('radio', { name: text('setup', 'start.demo.title') }).click();
    await next.click();
    await page.getByRole('radio', { name: text('setup', 'menu.cafe.title') }).click();
    await page.getByLabel(text('setup', 'venue.owner')).fill('Deniz');
    await page.getByLabel(text('setup', 'venue.pin')).fill('1234');
    await shot(page, 'demo');
    await page.getByRole('button', { name: text('setup', 'demo.finish'), exact: true }).click();
    const leave = page.getByRole('button', { name: text('setup', 'demoBar.leave'), exact: true });
    await expect(leave).toBeVisible({ timeout: 40_000 });
    await expect(page.getByText(text('common', 'status.training'))).toHaveCount(0);
    await shot(page, 'masalar');
    await page.goto('/reports/overview?period=month');
    await page.waitForLoadState('networkidle');
    await shot(page, 'rapor');

    // Ürün görselleri sipariş düğmelerinde de çıkar, kapatılınca iner.
    const photos = page.locator('button.tint img');
    await page.goto('/quick');
    await expect.poll(() => photos.first().evaluate((i: HTMLImageElement) => i.naturalWidth)).toBe(200);
    await shot(page, 'siparis');
    await page.goto('/settings/orders');
    await page.getByText(text('settings', 'orders.tilePhotos'), { exact: true }).click();
    await page.getByRole('button', { name: text('common', 'save'), exact: true }).click();
    await expect(page.getByRole('button', { name: text('common', 'save'), exact: true })).toHaveCount(0);
    await page.goto('/quick');
    await expect(page.locator('button.tint').first()).toBeVisible();
    await expect(photos).toHaveCount(0);

    const waiter = await (await browser.newContext({ baseURL: base, viewport: { width: 390, height: 844 }, locale: 'tr-TR', storageState: await page.context().storageState() })).newPage();
    await waiter.request.post('/api/auth/logout', { data: {}, headers: { 'x-command-id': crypto.randomUUID() } });
    await waiter.goto('/');
    await waiter.getByRole('button', { name: text('auth', 'otherUser') }).click();
    await waiter.getByRole('button', { name: 'Elif' }).click();
    const hint = await waiter.getByText(/\d{4}$/).first().textContent();
    await shot(waiter, 'giris');
    await waiter.keyboard.type((hint as string).slice(-4), { delay: 40 });
    await expect(waiter.getByText(text('setup', 'demoBar.title'), { exact: true })).toBeVisible();
    await expect(waiter.getByRole('button', { name: text('setup', 'demoBar.leave') })).toHaveCount(0);

    await page.goto('/');
    if (!(await leave.isVisible({ timeout: 3000 }).catch(() => false))) await page.keyboard.type('1234', { delay: 40 });
    await leave.click();
    await shot(page, 'soru');
    await page.getByRole('dialog').getByRole('button', { name: text('setup', 'demoBar.leave'), exact: true }).click();
    await expect(page.getByRole('radio', { name: 'Türkçe', exact: true })).toBeVisible({ timeout: 40_000 });
    expect(readdirSync(data).filter((f) => /^ubipos\.demo-.*\.db$/.test(f))).toHaveLength(1);
    expect(errors).toEqual([]);
  } finally {
    await browser.close();
    await new Promise<void>((ok) => { if (child.exitCode !== null || child.signalCode) ok(); else child.once('exit', () => ok()).kill(); });
    rmSync(data, { recursive: true, force: true, maxRetries: 5 });
  }
});
