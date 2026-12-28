/**
 * Yazı tiplerini menünün kullandığı harflere indirger: node apps/menu/scripts/fonts.ts
 * Kaynak @fontsource-variable paketleridir (SIL OFL 1.1). Çıktılar depoya eklenir; derleme bu betiği çalıştırmaz.
 * Adı ayrılmış (Reserved Font Name) yazı tipleri kullanılmaz; değiştirilmiş sürüm aynı adı taşıyamaz.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import subsetFont from 'subset-font';

/** [paket, aile adı, en ince, en kalın, eğik] */
const FONTS: [string, string, number, number, boolean?][] = [
  ['figtree', 'Figtree', 400, 700], ['schibsted-grotesk', 'Schibsted Grotesk', 400, 800], ['martian-mono', 'Martian Mono', 400, 600],
  ['brygada-1918', 'Brygada 1918', 400, 700], ['rosario', 'Rosario', 400, 700], ['sofia-sans-extra-condensed', 'Sofia Sans Extra Condensed', 500, 900], ['sofia-sans', 'Sofia Sans', 400, 700],
  ['playpen-sans', 'Playpen Sans', 400, 700], ['baloo-2', 'Baloo 2', 500, 800], ['nunito-sans', 'Nunito Sans', 400, 700], ['sansita-swashed', 'Sansita Swashed', 500, 800], ['mulish', 'Mulish', 400, 700],
  ['phudu', 'Phudu', 500, 900], ['onest', 'Onest', 400, 700], ['bodoni-moda', 'Bodoni Moda', 400, 700, true], ['instrument-sans', 'Instrument Sans', 400, 700],
  ['cormorant', 'Cormorant', 400, 600], ['hanken-grotesk', 'Hanken Grotesk', 400, 700], ['jost', 'Jost', 300, 600], ['eb-garamond', 'EB Garamond', 400, 600],
];
const range = (a: number, b: number) => Array.from({ length: b - a + 1 }, (_, i) => String.fromCodePoint(a + i)).join('');
const TEXT = `${range(0x20, 0x7e)}${range(0xa0, 0xff)}ĞğİıŞşŒœẞ₺€“”„‘’‚–—…•×−½¼¾‹›`;
const EXTRA = 'U+011E-011F,U+0130,U+015E-015F,U+1E9E,U+20BA';

const root = join(import.meta.dirname, '..');
const out = join(root, 'src/fonts');
mkdirSync(out, { recursive: true });
let css = '/* scripts/fonts.ts üretir; elle değiştirmeyin. Yazı tipleri SIL OFL 1.1 lisanslıdır, bkz. OFL.txt */\n';
let licence = 'Bu klasördeki yazı tipleri SIL Open Font License 1.1 ile dağıtılır ve yalnız menüde geçen harflere indirgenmiştir.\n';
for (const [pkg, family, min, max, italic] of FONTS) {
  const dir = join(root, 'node_modules/@fontsource-variable', pkg);
  const terms = readFileSync(join(dir, 'LICENSE'), 'utf8');
  if (/with reserved font name/i.test(terms.split('This Font Software')[0] ?? '')) throw new Error(`${family}: adı ayrılmış yazı tipi`);
  licence += `\n${family}: ${terms.split('\n')[0]?.trim()}`;
  const sizes: number[] = [];
  for (const part of ['latin', 'latin-ext'] as const) {
    const src = readFileSync(join(dir, 'files', `${pkg}-${part}-wght-${italic ? 'italic' : 'normal'}.woff2`));
    const data = await subsetFont(src, TEXT, { targetFormat: 'woff2', noLayoutClosure: true, variationAxes: { wght: { min, max } } });
    const name = `${pkg}${part === 'latin' ? '' : '-ext'}.woff2`;
    writeFileSync(join(out, name), data);
    sizes.push(data.length);
    css += `@font-face{font-family:'${family}';font-style:${italic ? 'italic' : 'normal'};font-weight:${min} ${max};font-display:swap;src:url(./${name}) format('woff2');unicode-range:${part === 'latin' ? 'U+0000-011D,U+0131,U+0152-0153,U+2000-20B9,U+20BB-2215' : EXTRA}}\n`;
  }
  console.log(family.padEnd(28), sizes.map((s) => `${(s / 1024).toFixed(1)} KB`).join(' + '));
}
const full = readFileSync(join(root, 'node_modules/@fontsource-variable/figtree/LICENSE'), 'utf8');
writeFileSync(join(out, 'OFL.txt'), `${licence}\n\n${full.slice(full.indexOf('This Font Software'))}`);
writeFileSync(join(out, 'fonts.css'), css);
