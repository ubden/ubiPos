/**
 * Kendini güncelleme, uçtan uca: kurulu programa GitHub yerine bu bilgisayardaki sahte bir sürüm sayfası gösterilir.
 * Ekrandaki düğmenin yaptığı istekle başlar; yönetici yetkili güncelleyici indirir, denetler, kurar. Önce e2e/setup.ts veya e2e/unix.ts programı kurar.
 *   node e2e/update.ts    yalnız GitHub'ın geçici makinesinde
 */
import { execFileSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { cpSync, createReadStream, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import { assetName } from '../apps/server/src/modules/updates/release.ts';
import { DEMO_PINS } from './lib.ts';
import { base, ok, start, stop, sudo, system, until, version } from './service.ts';

if (!process.env.GITHUB_ACTIONS) throw new Error('Yalnız GitHub Actions üzerinde çalışır.');
const root = resolve(import.meta.dirname, '..');
const build = join(root, 'installer/build');
const work = mkdtempSync(join(tmpdir(), 'ubi-guncelleme-'));
const home = system === 'windows' ? 'C:\\Program Files\\ubiPos' : '/opt/ubipos';
const current = await version();
if (!current) throw new Error('Önce kurulum denemesi çalışmalı');

/** Aynı programın başka numaralı paketi. `broken`: açılmayan sürüm. */
function pack(v: string, broken = false): string {
  const name = assetName(v);
  const stage = join(work, name.replace('.tar.gz', '').replace('.exe', ''));
  cpSync(build, stage, { recursive: true });
  writeFileSync(join(stage, 'package.json'), readFileSync(join(build, 'package.json'), 'utf8').replace(/"version": "[^"]+"/, `"version": "${v}"`));
  if (broken) writeFileSync(join(stage, 'server.js'), 'process.exit(1);\n');
  if (system === 'windows') {
    const script = readFileSync(join(root, 'installer/ubipos.iss'), 'utf8').replaceAll('"build\\*"', `"${stage}\\*"`).replace('Compression=lzma2/max', 'Compression=zip/1').replace('SolidCompression=yes', 'SolidCompression=no').replace('OutputDir=output', `OutputDir=${work}`);
    writeFileSync(join(root, 'installer/deneme.iss'), `\ufeff${script}`);
    execFileSync(join(root, 'node_modules/innosetup/bin/ISCC.exe'), ['/Q', `/DAppVersion=${v}`, 'deneme.iss'], { cwd: join(root, 'installer'), stdio: 'inherit' });
    rmSync(join(root, 'installer/deneme.iss'));
  } else execFileSync('tar', ['-czf', join(work, name), basename(stage)], { cwd: work });
  rmSync(stage, { recursive: true });
  return join(work, name);
}
let latest = { version: current, file: '', digest: '' };
const web = createServer((req, res) => {
  if (req.url === '/dosya') return void createReadStream(latest.file).pipe(res);
  const url = `http://127.0.0.1:${(web.address() as AddressInfo).port}`;
  res.end(JSON.stringify({
    tag_name: `v${latest.version}`, body: '- Deneme sürümü', html_url: url, published_at: new Date().toISOString(), draft: false, prerelease: false,
    assets: latest.file ? [{ name: basename(latest.file), browser_download_url: `${url}/dosya`, size: statSync(latest.file).size, digest: `sha256:${latest.digest}` }] : [],
  }));
});
await new Promise<void>((r) => web.listen(0, '127.0.0.1', r));
const url = `http://127.0.0.1:${(web.address() as AddressInfo).port}`;
const offer = (v: string, file: string, digest = createHash('sha256').update(readFileSync(file)).digest('hex')) => (latest = { version: v, file, digest });

/** Sürüm sayfasının adresini yalnız yönetici değiştirebilir; güncellenince dosya gider, yeniden konur. */
function pointHere(): void {
  const file = join(work, 'kaynak.json');
  writeFileSync(file, JSON.stringify({ api: `${url}/son`, files: `${url}/` }));
  if (system === 'windows') cpSync(file, join(home, 'update-source.json'));
  else {
    sudo('cp', file, `${home}/update-source.json`);
    sudo('chmod', '644', `${home}/update-source.json`);
  }
}
const restart = () => {
  stop();
  start();
};
/** Windows kurulumu, yeni sürüm yanıt verdikten sonra kapanırken hizmeti bir kez daha başlatır. O bitmeden hizmet durdurulursa ikisi çakışır. */
async function setupClosed(): Promise<boolean> {
  if (system !== 'windows') return true;
  for (let i = 0; i < 60; i++, await new Promise((r) => setTimeout(r, 500)))
    if (!execFileSync('tasklist.exe', ['/FO', 'CSV', '/NH'], { encoding: 'utf8' }).includes('ubiPos-Setup-')) return true;
  return false;
}

let cookie = '';
const call = async (method: string, path: string, body?: unknown): Promise<any> => {
  const r = await fetch(`${base}/api${path}`, { method, headers: { cookie, 'x-command-id': randomUUID(), ...(body ? { 'content-type': 'application/json' } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
  for (const c of r.headers.getSetCookie()) {
    const [pair] = c.split(';') as [string];
    cookie = [...cookie.split('; ').filter((x) => x && !x.startsWith(`${pair.split('=')[0]}=`)), pair].join('; ');
  }
  if (!r.ok) throw new Error(`${method} ${path}: ${r.status} ${await r.text()}`);
  return r.json();
};
const log = () => {
  try {
    const f = join(home, 'update', 'update.log');
    console.log(system === 'windows' ? readFileSync(f, 'utf8') : sudo('cat', f));
  } catch { /* güncelleyici hiç açılmadıysa dosya yoktur */ }
};

try {
  await call('POST', '/auth/self-pair', { name: 'Güncelleme denemesi' });
  await call('POST', '/auth/login', { userId: (await call('GET', '/bootstrap')).users.find((u: any) => u.name === 'Deniz').id, pin: DEMO_PINS.Deniz });
  const closures = JSON.stringify(await call('GET', '/cash/closures'));
  pointHere();
  restart();
  ok('yeniden açıldı', await until(current));

  const next = pack('98.0.0');
  offer('98.0.0', next, '0'.repeat(64));
  ok('yeni sürüm görünüyor', (await call('POST', '/updates/check', {})).release?.version === '98.0.0');
  await call('POST', '/updates/install', {});
  await new Promise((r) => setTimeout(r, 15_000));
  ok('özeti tutmayan dosya kurulmadı', (await version()) === current);
  log();

  if (system !== 'windows') {
    // Windows'ta kurulum programı dosyaları tek tek değiştirir; bozuk sürümden dönüş Linux ve Mac'tedir.
    offer('98.5.0', pack('98.5.0', true));
    restart();
    await until(current);
    await call('POST', '/updates/check', {});
    await call('POST', '/updates/install', {});
    for (let i = 0; i < 120 && (await version()); i++) await new Promise((r) => setTimeout(r, 500));
    ok('bozuk sürüm yerine kondu', !(await version()));
    ok('açılmayan sürümden eskisine dönüldü', await until(current, 180_000));
    pointHere();
  }

  offer('98.0.0', next);
  restart();
  await until(current);
  await call('POST', '/updates/check', {});
  await call('POST', '/updates/install', {});
  const took = await until('98.0.0', 240_000);
  ok(`kendini güncelledi, ${took} ms`, took);
  log();
  ok('oturum ve gün sonu duruyor', JSON.stringify(await call('GET', '/cash/closures')) === closures);
  ok('güncellemeden önce yedek alındı', (await call('GET', '/backups')).files.some((f: any) => f.reason === 'update'));
  ok('denetim kaydında', (await call('GET', '/audit?action=system.update')).some((a: any) => a.details?.to === '98.0.0'));
  ok('kurulum kapandı', await setupClosed());
  pointHere();
  restart();
  await until('98.0.0');
  offer(current, next);
  ok('eski sürüme dönmüyor', (await call('POST', '/updates/check', {})).release === null);
} catch (e) {
  console.error(e);
  process.exitCode = 1;
  log();
} finally {
  web.closeAllConnections();
  web.close();
  rmSync(work, { recursive: true, force: true, maxRetries: 5 });
}
process.exit();
