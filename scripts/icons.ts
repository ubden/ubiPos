/** Uygulama simgelerini `apps/web/public/icon.svg` dosyasından üretir: node scripts/icons.ts */
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const { createCanvas, loadImage } = createRequire(new URL('../apps/server/package.json', import.meta.url))('@napi-rs/canvas') as typeof import('@napi-rs/canvas');
const dir = new URL('../apps/web/public/', import.meta.url);
const svg = readFileSync(new URL('icon.svg', dir), 'utf8');

async function draw(name: string, size: number, o: { pad?: number; square?: boolean; mono?: boolean } = {}): Promise<void> {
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
  writeFileSync(new URL(name, dir), c.toBuffer('image/png'));
}
await draw('icon-192.png', 192);
await draw('icon-512.png', 512);
await draw('icon-maskable.png', 512, { square: true, pad: 0.08 });
await draw('apple-touch-icon.png', 180, { square: true });
await draw('badge.png', 96, { mono: true });
