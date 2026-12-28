/**
 * Microsoft Store paketini hazırlar: önce `node scripts/build.ts --no-setup`, sonra `node scripts/store.ts`.
 * Çıktı: installer/output/store/ubiPos-<sürüm>.msix ve Store sayfası için ekran görüntüleri.
 * Kimlik Partner Center'da ad ayrılınca verilir ("Ürün kimliği" sayfası); harfi harfine aynı olmalıdır:
 *   STORE_NAME, STORE_PUBLISHER (CN=…), STORE_PUBLISHER_NAME
 * Verilmezse deneme kimliği kullanılır; o paket yalnız denemeye yarar. Paketi Store kendisi imzalar.
 */
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { compile, kit } from './windows.ts';

const root = resolve(import.meta.dirname, '..');
const { createCanvas, loadImage } = createRequire(join(root, 'apps/server/package.json'))('@napi-rs/canvas') as typeof import('@napi-rs/canvas');
const build = join(root, 'installer/build');
const stage = join(root, 'installer/build-store');
const out = join(root, 'installer/output/store');
const { version } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as { version: string };
if (!existsSync(join(build, 'server.js'))) throw new Error('Önce node scripts/build.ts --no-setup çalıştırın.');

const id = { NAME: process.env.STORE_NAME || 'Ubden.ubiPos', PUBLISHER: process.env.STORE_PUBLISHER || 'CN=ubiPos deneme', PUBLISHER_NAME: process.env.STORE_PUBLISHER_NAME || 'Ubden®' };
/** Store ilk sayının 0 olmasını, son sayının 0 olmamasını kabul etmez: 0.1.0 → 1.1.0.0, 1.0.0 → 2.0.0.0. */
const [major, minor, patch] = version.split('.').map(Number) as [number, number, number];
const storeVersion = `${major + 1}.${minor}.${patch}.0`;

rmSync(stage, { recursive: true, force: true });
rmSync(out, { recursive: true, force: true });
mkdirSync(join(stage, 'Assets'), { recursive: true });
mkdirSync(out, { recursive: true });
cpSync(build, stage, { recursive: true });
writeFileSync(join(stage, 'package.json'), readFileSync(join(build, 'package.json'), 'utf8').replace('"channel": "package"', '"channel": "store"'));
// Hizmetin yerini, sunucuyu oturum içinde çalıştıran program alır.
compile(join(stage, 'ubiPos.exe'), 'winexe', ['Server.cs', 'App.cs'], ['System.Windows.Forms.dll', 'System.Drawing.dll']);
cpSync(join(stage, 'ubiPos.exe'), join(stage, 'ubiPosStart.exe'));

const svg = readFileSync(join(root, 'apps/web/public/icon.svg'), 'utf8');
/** Simge ortada durur; `share` kısa kenarın ne kadarını kapladığıdır. */
async function logo(name: string, w: number, h: number, share: number) {
  const side = Math.round(Math.min(w, h) * share);
  const c = createCanvas(w, h);
  c.getContext('2d').drawImage(await loadImage(Buffer.from(svg.replace('<svg ', `<svg width="${side}" height="${side}" `))), Math.round((w - side) / 2), Math.round((h - side) / 2), side, side);
  writeFileSync(join(stage, 'Assets', `${name}.png`), c.toBuffer('image/png'));
}
await logo('StoreLogo', 50, 50, 1);
for (const [name, w, h, share] of [['Square44x44Logo', 44, 44, 1], ['Square71x71Logo', 71, 71, 0.7], ['Square150x150Logo', 150, 150, 0.5], ['Square310x310Logo', 310, 310, 0.5], ['Wide310x150Logo', 310, 150, 0.6]] as const) {
  await logo(name, w, h, share);
  await logo(`${name}.scale-200`, w * 2, h * 2, share);
}
// Görev çubuğunda simgenin arkasına renkli kare konmasın.
for (const size of [16, 24, 32, 48, 256]) for (const form of ['', '_altform-unplated', '_altform-lightunplated']) await logo(`Square44x44Logo.targetsize-${size}${form}`, size, size, 1);

/** SDK araçları her dosyayı yazar ve hatayı da normal çıktıya koyar; yalnız hata gösterilir. */
function sdk(tool: string, args: string[]) {
  const r = spawnSync(kit(tool), args, { encoding: 'utf8', maxBuffer: 64 * 1_048_576 });
  if (r.status !== 0) throw new Error(`${tool}: ${`${r.stdout}${r.stderr}`.split('\n').filter((l) => /error/i.test(l)).join('\n')}`);
}
const xml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
const manifest = readFileSync(join(root, 'installer/store/AppxManifest.xml'), 'utf8').replace(/\{([A-Z_]+)\}/g, (_, k: string) => xml({ ...id, VERSION: storeVersion }[k] as string));
writeFileSync(join(stage, 'AppxManifest.xml'), manifest);
// Boyut ve biçim seçenekleri kaynak dizininden okunur; yalnız simgeler dizine girer.
const index = join(root, 'installer/build-store-index');
rmSync(index, { recursive: true, force: true });
mkdirSync(index, { recursive: true });
cpSync(join(stage, 'Assets'), join(index, 'Assets'), { recursive: true });
cpSync(join(stage, 'AppxManifest.xml'), join(index, 'AppxManifest.xml'));
const config = join(root, 'installer/build-store-index.xml');
sdk('makepri.exe', ['createconfig', '/cf', config, '/dq', 'en-US', '/o']);
// Ayrı dil ve ölçek paketleri istenmez: tek paket, tek dizin.
writeFileSync(config, readFileSync(config, 'utf8').replace(/<packaging>[\s\S]*?<\/packaging>/, ''));
sdk('makepri.exe', ['new', '/pr', index, '/cf', config, '/mn', join(index, 'AppxManifest.xml'), '/of', join(stage, 'resources.pri'), '/o']);
rmSync(index, { recursive: true, force: true });
rmSync(config, { force: true });

const file = join(out, `ubiPos-${version}.msix`);
sdk('makeappx.exe', ['pack', '/d', stage, '/p', file, '/o', '/h', 'SHA256']);
console.log(`${file} (${(statSync(file).size / 1_048_576).toFixed(1)} MB), Store sürümü ${storeVersion}, kimlik ${id.NAME}${process.env.STORE_NAME ? '' : ' (deneme)'}`);

// Store sayfası PNG ister; README görüntüleri kullanılır.
for (const lang of ['tr', 'en', 'de']) {
  mkdirSync(join(out, 'screens', lang), { recursive: true });
  for (const [i, name] of ['order', 'kitchen', 'payment', 'delivery', 'reservations', 'reports', 'receipt'].entries()) {
    const image = await loadImage(join(root, 'docs/images', lang, `${name}.webp`));
    const c = createCanvas(image.width, image.height);
    c.getContext('2d').drawImage(image, 0, 0);
    writeFileSync(join(out, 'screens', lang, `${i + 1}-${name}.png`), c.toBuffer('image/png'));
  }
}
