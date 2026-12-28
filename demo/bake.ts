/**
 * Demo sayfasının veritabanlarını hazırlar: her dil için gerçek sunucuyla kurulmuş, akşam servisinin ortasında duran bir işletme.
 * Çıktı `.data/` klasörüne yazılır ve depoya girmez. Kullanım: node bake.ts
 */
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { gzipSync } from 'node:zlib';

const here = import.meta.dirname;
const LANGS = { tr: ['TR', 'Europe/Istanbul', 'Deniz'], en: ['DE', 'Europe/Berlin', 'Deniz'], de: ['DE', 'Europe/Berlin', 'Deniz'] } as const;
type Lang = keyof typeof LANGS;
/** Masaların dolu, mutfağın çalıştığı saat. */
const EVENING = 19 * 60 + 40;
const ADDRESS = process.env.DEMO_URL ?? 'https://ubden.github.io/QrAdisyon/';
/** Raporlarda son 30 gün dolu görünür; daha uzunu sayfayı ağırlaştırır. */
const DAYS = 32;
const digest = (b: Buffer) => createHash('sha256').update(b).digest('hex');

async function bake(lang: Lang): Promise<string> {
  const [country, zone, ownerName] = LANGS[lang];
  const { zonedTime } = await import('../packages/core/src/index.ts');
  const Real = Date;
  const at = zonedTime(new Intl.DateTimeFormat('en-CA', { timeZone: zone }).format(new Real()), EVENING, zone);
  const shift = at - Real.now();
  globalThis.Date = new Proxy(Real, { construct: (t, a: [], n) => (a.length ? Reflect.construct(t, a, n) : new t(Real.now() + shift)), get: (t, k) => (k === 'now' ? () => Real.now() + shift : Reflect.get(t, k)) });

  const { loadConfig } = await import('../apps/server/src/config.ts');
  const { createServer } = await import('../apps/server/src/server.ts');
  const { Ctx } = await import('../apps/server/src/kernel/app.ts');
  const { hashPin } = await import('../apps/server/src/kernel/crypto.ts');
  const { runDemo } = await import('../apps/server/src/modules/system/demo.ts');
  const { DEMO_STAFF } = await import('../apps/server/src/modules/system/demo-data.ts');
  const { zDemoSetup } = await import('../packages/contracts/src/index.ts');

  const dir = mkdtempSync(join(tmpdir(), `qr-bake-${lang}-`));
  try {
    const { app, stop } = await createServer(loadConfig({ dataDir: dir, webDir: join(dir, 'yok'), menuDir: join(dir, 'yok'), logLevel: 'error' }));
    // Demo PIN'leri ekranda yazar; sahibinki dahil hepsi yalnız bu veride geçerlidir.
    const ownerPin = '2580';
    const [owner = '', ...staff] = await Promise.all([ownerPin, ...DEMO_STAFF.map((p) => p.pin)].map(hashPin));
    const ctx = new Ctx(app);
    const { ownerId } = ctx.tx(() => runDemo(ctx, zDemoSetup.parse({ language: lang, country, ownerName, ownerPin, menu: 'restaurant' }), { owner, staff }, DAYS));
    app.settings.set('demo', { pins: { ...app.settings.get('demo')?.pins, [ownerId]: ownerPin } });
    // Masadaki kod telefonla okutulunca aynı demo menüsü açılır.
    app.settings.set('qrMenu', { ...app.settings.get('qrMenu'), address: `${ADDRESS}qr` });

    const samples = join(here, '../apps/server/assets/samples');
    const known = new Map(readdirSync(samples).map((f) => [digest(readFileSync(join(samples, f))), f]));
    const files = Object.fromEntries(readdirSync(join(dir, 'files')).map((id) => {
      const f = known.get(digest(readFileSync(join(dir, 'files', id))));
      if (!f) throw new Error(`${id} örnek görsellerden biri değil`);
      return [id, f];
    }));
    app.sqlite.pragma('wal_checkpoint(TRUNCATE)');
    app.sqlite.pragma('journal_mode = DELETE');
    app.sqlite.exec('VACUUM');
    await stop();
    const db = readFileSync(join(dir, 'qradisyon.db'));
    const small = gzipSync(db, { level: 9 });
    mkdirSync(join(here, '.data'), { recursive: true });
    writeFileSync(join(here, '.data', `${lang}.bin`), small);
    writeFileSync(join(here, '.data', `${lang}.json`), JSON.stringify({ at, files }));
    return `${lang}: ${(db.length / 1e6).toFixed(1)} MB, sıkıştırılmış ${(small.length / 1e6).toFixed(1)} MB`;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
const one = process.argv[2] as Lang | undefined;
if (one) console.log(await bake(one));
else for (const r of await Promise.all(Object.keys(LANGS).map((l) => promisify(execFile)(process.execPath, [import.meta.filename, l])))) process.stdout.write(r.stdout);
