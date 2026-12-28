/**
 * Bu bilgisayara kurulmuş Windows hizmetini dener (yönetici olarak). Önce boş kurulumda iş günü senaryosu:
 * `QR_SERVICE=QrAdisyon pnpm --filter @qr/e2e exec playwright test`, sonra `node e2e/installed.ts [kurulum.exe]`.
 * Yalnız deneme verisi olan kurulumda çalıştırılır: süreçleri öldürür, dosya verilirse üstüne kurar.
 */
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync, readdirSync, rmSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { DEMO_PINS } from './lib.ts';

const base = 'http://localhost:4100';
const ok = (name: string, value: unknown) => {
  console.log(`${value ? 'tamam ' : 'HATA  '} ${name}`);
  if (!value) process.exitCode = 1;
};
const ps = (c: string) => execFileSync('powershell', ['-NoProfile', '-c', c], { encoding: 'utf8' }).trim();
const pids = () => ps("Get-CimInstance Win32_Process | Where-Object ExecutablePath -like '*\\QrAdisyon\\*' | ForEach-Object { $_.Name + '=' + $_.ProcessId }").split(/\s+/).filter(Boolean).map((x) => x.split('=') as [string, string]);
const pid = (name: string) => pids().find(([n]) => n === name)?.[1];
const healthy = () => fetch(`${base}/api/health`, { signal: AbortSignal.timeout(1000) }).then((r) => r.ok, () => false);
const up = async (ms = 40_000) => {
  const t = Date.now();
  for (; Date.now() - t < ms; await new Promise((r) => setTimeout(r, 200))) if (await healthy()) return Date.now() - t;
  return 0;
};
const down = async () => { for (let i = 0; i < 50 && (await healthy()); i++) await new Promise((r) => setTimeout(r, 50)); };

let cookie = '';
const raw = async (method: string, url: string, body?: unknown) => {
  const r = await fetch(`${base}/api${url}`, { method, headers: { cookie, 'x-command-id': randomUUID(), ...(body ? { 'content-type': 'application/json' } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
  for (const c of r.headers.getSetCookie()) {
    const [pair] = c.split(';') as [string];
    cookie = [...cookie.split('; ').filter((x) => x && !x.startsWith(`${pair.split('=')[0]}=`)), pair].join('; ');
  }
  return r;
};
const call = async (method: string, url: string, body?: unknown): Promise<any> => {
  const r = await raw(method, url, body);
  if (!r.ok) throw new Error(`${method} ${url}: ${r.status} ${await r.text()}`);
  return r.headers.get('content-type')?.includes('json') ? r.json() : Buffer.from(await r.arrayBuffer());
};

await call('POST', '/auth/self-pair', { name: 'Kurulum denemesi' });
const boot = await call('GET', '/bootstrap');
await call('POST', '/auth/login', { userId: boot.users.find((u: any) => u.name === 'Deniz').id, pin: DEMO_PINS.Deniz });
const closures = JSON.stringify(await call('GET', '/cash/closures'));

// Hizmetin kendi kısıtlı hesabı: yazıcı kuyruğu, ayrı süreç ve iş parçacıkları, disk izinleri.
ok(`Windows yazıcı listesi: ${JSON.stringify(await call('GET', '/printers/system')).slice(0, 120)}`, true);
await call('POST', '/backups', {});
ok('yedek alındı', (await call('GET', '/backups')).files.length > 0);
for (const [format, sign] of [['xlsx', 'PK'], ['pdf', '%PDF']] as const) ok(`rapor ${format}`, (await call('GET', `/reports/products/file?period=today&format=${format}`)).subarray(0, sign.length).toString('latin1') === sign);

const folder = `C:\\QrAdisyon-deneme-${process.pid}`;
const target = randomUUID();
const config = { kind: 'folder', name: 'Deneme', active: true, keep: 5, config: { path: folder } };
const tried = await raw('POST', `/backup-targets/${target}/test`, config);
ok(`diskteki klasöre yedek denemesi ${tried.status} ${(await tried.text()).slice(0, 200)}`, tried.ok);
if (tried.ok) {
  await call('PUT', `/backup-targets/${target}`, config);
  const r = await call('POST', `/backup-targets/${target}/sync`, {});
  ok(`klasöre yedek yazıldı: ${existsSync(folder) ? readdirSync(folder).join(', ') : '-'} ${r?.error ?? ''}`, !r?.error && existsSync(folder) && readdirSync(folder).some((n) => n.endsWith('.gz')));
  await call('DELETE', `/backup-targets/${target}`);
}
rmSync(folder, { recursive: true, force: true });
// Windows olmayan paylaşım için bazen "ad yok", bazen "yol yok" der.
for (const [name, reasons, body] of [
  ['kişinin masaüstü', ['FOLDER_DENIED'], { ...config, config: { path: join(homedir(), 'Desktop', 'olmaz') } }],
  ['olmayan ağ klasörü', ['SMB_NO_SHARE', 'SMB_UNREACHABLE'], { ...config, kind: 'smb', config: { path: '\\\\localhost\\qr-yok', user: '' } }],
] as const) {
  const r = await raw('POST', `/backup-targets/${target}/test`, body);
  const got = ((await r.json()) as any).params?.reason;
  ok(`${name} için neden: ${got}`, (reasons as readonly string[]).includes(got));
}

await call('PUT', '/network', { secure: true, push: false });
const net = await call('GET', '/network');
ok(`güvenli bağlantı ${net.state}`, net.state === 'on');

// Çökme: sunucu ölünce hizmet programı, hizmet programı ölünce Windows yeniden açar.
let old = pid('node.exe');
process.kill(Number(old));
await down();
ok(`sunucu çöktü, ${await up()} ms sonra açıldı`, (await healthy()) && pid('node.exe') !== old);
old = pid('node.exe');
process.kill(Number(pid('QrAdisyon.exe')));
await down();
ok(`hizmet programı çöktü, ${await up()} ms sonra açıldı`, (await healthy()) && pid('node.exe') !== old);
ok('tek sunucu çalışıyor', pids().filter(([n]) => n === 'node.exe').length === 1);
ok('oturum ve gün sonu duruyor', JSON.stringify(await call('GET', '/cash/closures')) === closures);

const setup = process.argv[2];
if (setup) {
  const t = Date.now();
  execFileSync(setup, ['/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART']);
  ok(`üstüne kuruldu (${Date.now() - t} ms)`, await up());
  ok('üstüne kurulumdan sonra oturum ve gün sonu duruyor', JSON.stringify(await call('GET', '/cash/closures')) === closures);
  ok('güvenli bağlantı açık kaldı', (await call('GET', '/network')).state === 'on');
}
