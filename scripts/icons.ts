/** Uygulama simgelerini `apps/web/public/icon.svg` dosyasından üretir: node scripts/icons.ts */
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const { createCanvas, loadImage } = createRequire(new URL('../apps/server/package.json', import.meta.url))('@napi-rs/canvas') as typeof import('@napi-rs/canvas');
const dir = new URL('../apps/web/public/', import.meta.url);
const svg = readFileSync(new URL('icon.svg', dir), 'utf8');

async function draw(size: number, o: { pad?: number; square?: boolean; mono?: boolean } = {}): Promise<Buffer> {
  const c = createCanvas(size, size);
  const g = c.getContext('2d');
  let text = svg.replace('<svg ', `<svg width="${size}" height="${size}" `);
  // Telefon simgeyi kendi biçiminde keser: köşeler dolu, çizim ortada kalır.
  if (o.square) {
    g.fillStyle = '#1746a2';
    g.fillRect(0, 0, size, size);
  }
  // Durum çubuğu simgesi yalnız saydamlıktan okunur.
  if (o.mono) text = text.replace(/<rect[^>]*>/, '').replace(/<path d="M23[^>]*>/, '').replace(/<circle[^>]*>/, '');
  const pad = size * (o.pad ?? 0);
  g.drawImage(await loadImage(Buffer.from(text)), pad, pad, size - 2 * pad, size - 2 * pad);
  return c.toBuffer('image/png');
}
const save = async (name: string, ...args: Parameters<typeof draw>) => writeFileSync(new URL(name, dir), await draw(...args));
await save('icon-192.png', 192);
await save('icon-512.png', 512);
await save('icon-maskable.png', 512, { square: true, pad: 0.08 });
await save('apple-touch-icon.png', 180, { square: true });
await save('badge.png', 96, { mono: true });
writeFileSync(new URL('../installer/QrAdisyon.ico', import.meta.url), ico(await Promise.all([16, 24, 32, 48, 64, 256].map((n) => draw(n)))));

/** PNG dosyalarını .ico kabına koyar (Windows Vista ve sonrası PNG içeren simgeleri açar). */
function ico(pngs: Buffer[]): Buffer {
  const head = Buffer.alloc(6 + pngs.length * 16);
  head.writeUInt16LE(1, 2);
  head.writeUInt16LE(pngs.length, 4);
  let at = head.length;
  pngs.forEach((p, i) => {
    const size = p.readUInt32BE(16);
    const o = 6 + i * 16;
    head.writeUInt8(size === 256 ? 0 : size, o);
    head.writeUInt8(size === 256 ? 0 : size, o + 1);
    head.writeUInt16LE(1, o + 4);
    head.writeUInt16LE(32, o + 6);
    head.writeUInt32LE(p.length, o + 8);
    head.writeUInt32LE(at, o + 12);
    at += p.length;
  });
  return Buffer.concat([head, ...pngs]);
}
