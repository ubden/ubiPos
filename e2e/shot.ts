/**
 * Ekran görüntüsü alır, istenirse önce birkaç adım yapar.
 *   node e2e/shot.ts floor cikti.png --size 375x812 --dark --lang de --user Elif --do "click:Salon; fill:Ürün ara=çorba; press:Enter; wait:500"
 * Birden çok görüntü: --do içinde "shot:dosya.png". Konsol hataları sonda yazılır.
 */
import type { Page } from '@playwright/test';
import { open } from './lib.ts';

const args = process.argv.slice(2);
const opt = (name: string) => {
  const i = args.indexOf(`--${name}`);
  return i < 0 ? undefined : args[i + 1];
};
const [path = '/', out = 'shot.png'] = args.filter((a, i) => !a.startsWith('--') && !(args[i - 1]?.startsWith('--') && !['--dark', '--full'].includes(args[i - 1] as string)));
/** Git Bash baştaki eğik çizgiyi Windows yoluna çevirir; geri alınır. */
const route = (p: string) => `/${p.replace(/^[A-Za-z]:[\\/].*?[\\/]Git[\\/]/, '').replace(/^\//, '')}`;
const size = (opt('size') ?? '1366x768').split('x').map(Number) as [number, number];
const s = await open({ size, dark: args.includes('--dark'), ...(opt('lang') ? { lang: opt('lang') as string } : {}), ...(opt('user') ? { user: opt('user') as string } : {}), ...(opt('base') ? { base: opt('base') as string } : {}) });

async function step(p: Page, line: string): Promise<void> {
  const [verb, ...rest] = line.split(':');
  const arg = rest.join(':').trim();
  if (verb === 'click') await p.getByRole('button', { name: arg }).or(p.getByRole('link', { name: arg })).or(p.getByRole('radio', { name: arg })).or(p.getByRole('switch', { name: arg })).or(p.getByRole('tab', { name: arg })).or(p.getByText(arg, { exact: true })).first().click({ timeout: 5000 });
  else if (verb === 'fill') {
    const [label, value = ''] = arg.split('=');
    await p.getByLabel(label as string).or(p.getByPlaceholder(label as string)).first().fill(value, { timeout: 5000 });
  } else if (verb === 'press') await p.keyboard.press(arg);
  else if (verb === 'goto') await p.goto(route(arg));
  else if (verb === 'wait') await p.waitForTimeout(Number(arg));
  else if (verb === 'shot') await p.screenshot({ path: arg });
  else throw new Error(`bilinmeyen adım: ${line}`);
  await p.waitForTimeout(250);
}
try {
  await s.page.goto(route(path));
  await s.page.waitForLoadState('networkidle', { timeout: 15_000 }).catch(() => {});
  await s.page.waitForTimeout(500);
  for (const line of (opt('do') ?? '').split(';').map((x) => x.trim()).filter(Boolean)) await step(s.page, line);
  await s.page.screenshot({ path: out, fullPage: args.includes('--full') });
  console.log(`${out} (${s.page.url()})`);
} finally {
  if (s.errors.length) console.log(`Konsol hataları:\n${[...new Set(s.errors)].slice(0, 10).join('\n')}`);
  await s.close();
}
