import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { type Browser, type BrowserContext, chromium, type Page } from '@playwright/test';

/** scripts/demo.ts'in açtığı deneme kişileri. Yalnız yerel deneme içindir. */
export const DEMO_PINS: Record<string, string> = { Deniz: '1234', Elif: '1111', Kerem: '2222', Mutfak: '3333', Ali: '4444' };
const STATE = join(import.meta.dirname, '.state');

export interface OpenOptions { base?: string; user?: string | null; size?: [number, number]; dark?: boolean; lang?: string; fresh?: boolean }
export interface Session { browser: Browser; context: BrowserContext; page: Page; errors: string[]; api: <T = any>(method: string, url: string, body?: unknown) => Promise<T>; close: () => Promise<void> }

/** Kurulu tarayıcıyı (Chrome veya Edge) açar, bu bilgisayarı eşler ve kişiyi içeri alır. */
export async function open(o: OpenOptions = {}): Promise<Session> {
  const base = o.base ?? process.env.UBIPOS_BASE ?? `http://localhost:${process.env.UBIPOS_WEB_PORT ?? 5173}`;
  const user = o.user === undefined ? 'Deniz' : o.user;
  const browser = await chromium.launch({ channel: process.env.UBIPOS_BROWSER ?? 'chrome' });
  const file = join(STATE, `${new URL(base).port}-${user ?? 'yok'}.json`);
  const [width, height] = o.size ?? [1366, 768];
  const context = await browser.newContext({
    baseURL: base, viewport: { width, height }, hasTouch: width < 900, isMobile: width < 900, deviceScaleFactor: width < 900 ? 2 : 1,
    ...(existsSync(file) && !o.fresh ? { storageState: JSON.parse(readFileSync(file, 'utf8')) } : {}),
  });
  const api: Session['api'] = async (method, url, body) => {
    const r = await context.request.fetch(`${base}/api${url}`, { method, headers: { 'x-command-id': randomUUID() }, ...(body === undefined ? {} : { data: body as object }) });
    const text = await r.text();
    if (!r.ok()) throw new Error(`${method} ${url}: ${r.status()} ${text}`);
    return text ? JSON.parse(text) : null;
  };
  if (user) {
    let b = await api('GET', '/bootstrap');
    if (!b.setupDone) throw new Error('Sunucu kurulu değil. Önce: node scripts/demo.ts');
    if (!b.device) {
      await api('POST', '/auth/self-pair', { name: 'Deneme tarayıcısı' });
      b = await api('GET', '/bootstrap');
    }
    if (b.user?.name !== user) await api('POST', '/auth/login', { userId: b.users.find((u: any) => u.name === user).id, pin: DEMO_PINS[user] });
    mkdirSync(STATE, { recursive: true });
    await context.storageState({ path: file });
  }
  await context.addInitScript(([dark, lang]) => {
    if (dark) localStorage.setItem('qa-theme', 'dark');
    if (lang) localStorage.setItem('qa-lang', lang);
  }, [o.dark ? '1' : '', o.lang ?? ''] as const);
  const page = await context.newPage();
  const errors: string[] = [];
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  page.on('pageerror', (e) => errors.push(String(e)));
  return { browser, context, page, errors, api, close: () => browser.close() };
}
