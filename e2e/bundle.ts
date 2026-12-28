/**
 * Paketlenmiş programı kurmadan dener: önce `node scripts/build.ts --no-setup`, sonra `node e2e/bundle.ts`.
 * Kendi geçici veri klasörünü ve kapılarını kullanır; Windows hizmeti kurmaz.
 */
import { type ChildProcess, execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const dir = join(root, 'installer/build');
const data = mkdtempSync(join(tmpdir(), 'qr-paket-'));
const env = { ...process.env, UBIPOS_DATA_DIR: data, UBIPOS_PORT: '4196', UBIPOS_GUEST_PORT: '4197', UBIPOS_HTTPS_PORT: '4198', UBIPOS_GUEST_HTTPS_PORT: '4199' };
const base = 'http://localhost:4196';
const ok = (name: string, value: unknown) => {
  console.log(`${value ? 'tamam ' : 'HATA  '} ${name}`);
  if (!value) process.exitCode = 1;
};
const up = async (want = true, ms = 30_000) => {
  for (const end = Date.now() + ms; Date.now() < end; await new Promise((r) => setTimeout(r, 200))) if ((await fetch(`${base}/api/bootstrap`).then((r) => r.ok, () => false)) === want) return true;
  return false;
};
const children = (pid: number) => execFileSync('powershell', ['-NoProfile', '-c', `(Get-CimInstance Win32_Process -Filter "ParentProcessId=${pid}").ProcessId`], { encoding: 'utf8' }).split(/\s+/).filter(Boolean).map(Number);
const alive = (pid: number) => { try { process.kill(pid, 0); return true; } catch { return false; } };
const start = (): ChildProcess => spawn(join(dir, 'ubiPos.exe'), ['--console'], { env, stdio: ['pipe', 'inherit', 'inherit'], cwd: tmpdir() });

let host = start();
try {
  const t = Date.now();
  ok(`sunucu açıldı (${await up() ? Date.now() - t : '-'} ms)`, await up());
  ok('kurulum ve deneme verisi (yazı tipi, resim, yazdırma)', execFileSync(process.execPath, [join(root, 'scripts/demo.ts'), 'TR', base], { encoding: 'utf8' }));
  let cookie = '';
  const call = async (method: string, url: string, body?: unknown) => {
    const r = await fetch(`${base}/api${url}`, { method, headers: { cookie, 'x-command-id': crypto.randomUUID(), ...(body ? { 'content-type': 'application/json' } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
    for (const c of r.headers.getSetCookie()) cookie += `${cookie ? '; ' : ''}${c.split(';')[0]}`;
    if (!r.ok) throw new Error(`${method} ${url}: ${r.status} ${await r.text()}`);
    return r.headers.get('content-type')?.includes('json') ? r.json() : r.arrayBuffer();
  };
  await call('POST', '/auth/self-pair', { name: 'Paket' });
  const boot: any = await call('GET', '/bootstrap');
  const owner = boot.users.find((u: any) => u.name === 'Deniz');
  await call('POST', '/auth/login', { userId: owner.id, pin: '1234' });
  ok(`sürüm ${boot.version}`, boot.version === JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')).version);
  ok('Windows yazıcı listesi (ayrı süreç)', await call('GET', '/printers/system'));
  await call('POST', '/backups', {});
  const backups: any = await call('GET', '/backups');
  ok('yedek alındı (ayrı süreç)', JSON.stringify(backups).includes('.db'));

  // Raporlar ayrı iş parçacığında hesaplanır; Excel ve PDF imzası dosyanın gerçekten üretildiğini gösterir.
  for (const [format, sign] of [['xlsx', 'PK'], ['pdf', '%PDF']] as const) ok(`stok raporu ${format} (ayrı iş parçacığı)`, Buffer.from((await call('GET', `/reports/stock/file?period=today&format=${format}`)) as ArrayBuffer).subarray(0, sign.length).toString('latin1') === sign);

  const page = await fetch(`${base}/`);
  const html = await page.text();
  const script = html.match(/src="(\/assets\/[^"]+\.js)"/)?.[1];
  const js = await fetch(base + script, { headers: { 'accept-encoding': 'br' } });
  ok('arayüz sıkıştırılmış geliyor', js.ok && js.headers.get('content-encoding') === 'br');
  ok('misafir menüsü', (await fetch('http://localhost:4197/')).ok);
  for (const p of [`${base}/source.zip`, `${base}/licenses.txt`, 'http://localhost:4197/source.zip']) ok(p, await fetch(p).then(async (r) => r.ok && !(await r.text()).startsWith('<!doctype')));

  const out = execFileSync(join(dir, 'node.exe'), ['server.js', 'yeni-pin'], { cwd: dir, env, encoding: 'utf8' });
  const pin = out.match(/\d{6}/)?.[0];
  await call('POST', '/auth/login', { userId: owner.id, pin });
  ok('sahip PIN’i yenilendi', true);

  const [server] = children(host.pid as number);
  process.kill(server as number);
  ok('çökünce kapandı', await up(false, 5000));
  ok('kendiliğinden yeniden açıldı', await up());
  const [again] = children(host.pid as number);
  host.stdin?.end();
  await new Promise((r) => host.once('exit', r));
  ok('düzgün durdu', !alive(again as number) && !existsSync(join(data, 'ubipos.db-wal')));

  host = start();
  await up();
  const [orphan] = children(host.pid as number);
  host.kill();
  await new Promise((r) => setTimeout(r, 4000));
  ok('hizmet programı ölünce sunucu geride kalmadı', !alive(orphan as number));
  ok('günlük dosyası', readFileSync(join(data, 'logs/server.log'), 'utf8').includes('hazır'));
} catch (e) {
  console.error(e);
  process.exitCode = 1;
} finally {
  host.stdin?.end();
  await new Promise((r) => setTimeout(r, 1500));
  rmSync(data, { recursive: true, force: true, maxRetries: 5 });
}
