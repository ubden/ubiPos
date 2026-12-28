/**
 * Derlemeden sonra çalışır: her temanın ilk yükünü (HTML + JS + CSS + dil + yazı tipi) ölçer, sınırı aşarsa hata verir.
 * Metin dosyalarının .gz ve .br kopyalarını da yazar; sunucu bunları olduğu gibi gönderir.
 */
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { brotliCompressSync, constants, gzipSync } from 'node:zlib';
import { FONT_PAIRS, THEMES } from '../src/themes.ts';

const LIMIT = 150 * 1024;
const dist = join(import.meta.dirname, '../dist');
const assets = readdirSync(join(dist, 'assets')).map((f) => `assets/${f}`);
const size = new Map<string, number>();
for (const f of ['index.html', ...assets].filter((x) => /\.(html|js|css)$/.test(x))) {
  const raw = readFileSync(join(dist, f));
  // Yerel ağda sayfa http ile açılır; tarayıcılar brotli'yi yalnız https'te ister. Ölçü bu yüzden gzip'tir.
  const gz = gzipSync(raw, { level: 9 });
  writeFileSync(join(dist, `${f}.gz`), gz);
  writeFileSync(join(dist, `${f}.br`), brotliCompressSync(raw, { params: { [constants.BROTLI_PARAM_QUALITY]: 11 } }));
  size.set(f, gz.length);
}
const total = (l: string[]) => l.reduce((a, f) => a + (size.get(f) ?? 0), 0);
const html = readFileSync(join(dist, 'index.html'), 'utf8');
const entry = [...html.matchAll(/assets\/[\w.-]+\.(?:js|css)/g)].map((m) => m[0]);
const language = Math.max(...assets.filter((f) => /\/menu-[\w-]+\.js$/.test(f)).map((f) => size.get(f) ?? 0));
const base = total(['index.html', ...new Set(entry)]) + language;
const css = readFileSync(join(import.meta.dirname, '../src/fonts/fonts.css'), 'utf8');
const fontFiles = (family: string) => [...css.matchAll(/font-family:'([^']+)'.*?url\(\.\/([\w-]+)\.woff2\)/g)].filter((m) => m[1] === family).map((m) => m[2] as string);
let worst = 0;
for (const [id, t] of Object.entries(THEMES)) {
  const pair = FONT_PAIRS[t.font];
  const fonts = [...new Set([pair.display, pair.body, pair.price ?? pair.body])].flatMap(fontFiles).reduce((a, name) => {
    const f = assets.find((x) => new RegExp(`/${name}-[\\w-]{8}\\.woff2$`).test(x));
    if (!f) throw new Error(`${name} derlemede yok`);
    return a + statSync(join(dist, f)).size;
  }, 0);
  worst = Math.max(worst, base + fonts);
  console.log(`${id.padEnd(12)} ${((base + fonts) / 1024).toFixed(1).padStart(6)} KB  (yazı tipi ${(fonts / 1024).toFixed(1)})`);
}
console.log(`Ortak: ${(base / 1024).toFixed(1)} KB, sınır ${LIMIT / 1024} KB`);
if (worst > LIMIT) {
  console.error('İlk yük sınırı aşıldı');
  process.exit(1);
}
