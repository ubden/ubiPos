/**
 * Güncelleyici: yönetici yetkisiyle, sunucudan ayrı çalışır (Windows'ta ubiPosUpdate hizmeti, Linux'ta ubipos-update.service, Mac'te com.ubden.ubipos.update).
 * Sunucu ona yalnız "başla" diyebilir. Neyin kurulacağına burada karar verilir: GitHub'daki son sürüm, kurulu olandan yeniyse ve özeti tutuyorsa.
 * Böylece sunucunun hesabı ele geçirilse bile bu yoldan başka bir program kurdurulamaz ve eski sürüme dönülemez.
 */
import { execFileSync, spawn } from 'node:child_process';
import { appendFileSync, mkdirSync, openSync, readFileSync, rmSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { assetFor, download, latestRelease, newer, sourceOf } from './release.ts';

const home = dirname(fileURLToPath(import.meta.url));
/** Program klasörünün içi: Windows'ta C:\Windows\Temp'e herkes dosya bırakabildiği için orada kurulum çalıştırılmaz. */
const work = join(home, 'update');
mkdirSync(work, { recursive: true });
const logFile = join(work, 'update.log');
const log = (text: string) => {
  const line = `${new Date().toISOString()} ${text}`;
  console.log(line);
  appendFileSync(logFile, `${line}\n`);
};

/** Linux ve Mac'te sunucunun bıraktığı istek dosyası; sistem onu değişince bu programı açar. Eski veya boş dosya istek sayılmaz. */
const request = process.env.UBIPOS_UPDATE_REQUEST;

async function update(): Promise<void> {
  const asked = request ? statSync(request, { throwIfNoEntry: false }) : null;
  if (request && (!asked?.size || Date.now() - asked.mtimeMs > 10 * 60_000)) return;
  if ((statSync(logFile, { throwIfNoEntry: false })?.size ?? 0) > 1_000_000) rmSync(logFile);
  const { version } = JSON.parse(readFileSync(join(home, 'package.json'), 'utf8')) as { version: string };
  const release = await latestRelease(sourceOf(home));
  if (!release || !newer(release.version, version)) return log(`${version} güncel`);
  const asset = assetFor(release);
  if (!asset) throw new Error(`${release.version} sürümünde bu bilgisayar için dosya yok`);
  log(`${version} -> ${release.version}: ${asset.name} indiriliyor`);
  const file = join(work, asset.name);
  await download(asset, file);
  log('dosya doğrulandı, kuruluyor');
  if (process.platform === 'win32') {
    // Kurulum bu dosyaları da değiştireceği için onu beklemeden çıkılır.
    spawn(file, ['/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART', `/LOG=${join(work, 'setup.log')}`], { detached: true, stdio: 'ignore', cwd: work }).unref();
    return;
  }
  const fresh = join(work, 'yeni');
  rmSync(fresh, { recursive: true, force: true });
  mkdirSync(fresh, { mode: 0o700 });
  execFileSync('tar', ['-xzf', file, '-C', fresh, '--strip-components=1', '--no-same-owner']);
  rmSync(file);
  const out = openSync(join(dirname(home), 'ubipos-update.log'), 'w', 0o644);
  execFileSync('/bin/sh', [join(fresh, 'install.sh'), '--update'], { stdio: ['ignore', out, out] });
}
update().catch((e: Error) => {
  log(`güncellenemedi: ${e.message}`);
  process.exitCode = 1;
});
