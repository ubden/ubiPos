/**
 * Kurulum dosyasını sessiz kurar, iş günü senaryosunu kurulu hizmette çalıştırır, üstüne kurar ve kaldırır: node e2e/setup.ts
 * Hizmet ve güvenlik duvarı kuralı eklediği için yalnız GitHub'ın geçici makinesinde çalışır.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, globSync } from 'node:fs';
import { resolve } from 'node:path';
import { powershell as ps } from '../scripts/windows.ts';

if (!process.env.GITHUB_ACTIONS) throw new Error('Yalnız GitHub Actions üzerinde çalışır.');
const root = resolve(import.meta.dirname, '..');
const [setup] = globSync('installer/output/ubiPos-Setup-*.exe', { cwd: root }).map((f) => resolve(root, f));
if (!setup) throw new Error('Önce node scripts/build.ts');
const silent = ['/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART'];
const healthy = () => fetch('http://localhost:4100/api/health', { signal: AbortSignal.timeout(2000) }).then((r) => r.ok, () => false);
const ok = (name: string, value: unknown) => {
  console.log(`${value ? 'tamam ' : 'HATA  '} ${name}`);
  if (!value) process.exitCode = 1;
};
let t = Date.now();
execFileSync(setup, silent);
ok(`sessiz kurulum, ${Date.now() - t} ms`, await healthy());
ok('hizmet kısıtlı hesapla çalışıyor', ps("(Get-CimInstance Win32_Service -Filter \"Name='ubiPos'\") | ForEach-Object { $_.State + ' ' + $_.StartName }") === 'Running NT SERVICE\\ubiPos');
const key = 'HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall';
const yaml = globSync('installer/output/winget/**/*.installer.yaml', { cwd: root });
ok('winget kurulu sürümü tanır (ProductCode)', yaml.length === 1 && ps(`$code=(Select-String -Path '${resolve(root, yaml[0] as string)}' -Pattern "^ProductCode: '(.+)'").Matches[0].Groups[1].Value; (Get-ItemProperty "${key}\\$code").DisplayName`) === 'ubiPos');

const env = { ...process.env, UBIPOS_SERVICE: 'ubiPos' };
const run = (cmd: string, args: string[]) => {
  try {
    execFileSync(cmd, args, { cwd: root, env, stdio: 'inherit', shell: cmd === 'pnpm' });
    return true;
  } catch {
    return false;
  }
};
ok('iş günü kurulu hizmette', run('pnpm', ['--filter', '@ubipos/e2e', 'exec', 'playwright', 'test', 'day']));
ok('hizmet denemeleri', run(process.execPath, ['e2e/installed.ts', setup]));
ok('kendini güncelleme', run(process.execPath, ['e2e/update.ts']));

t = Date.now();
execFileSync('C:\\Program Files\\ubiPos\\unins000.exe', silent);
for (; Date.now() - t < 30_000 && existsSync('C:\\Program Files\\ubiPos\\node.exe'); ) await new Promise((r) => setTimeout(r, 500));
ok(`kaldırıldı, ${Date.now() - t} ms`, !(await healthy()) && ps("(Get-Service ubiPos,ubiPosUpdate -ErrorAction SilentlyContinue | Measure-Object).Count") === '0');
ok('kayıtlar duruyor', ps("Test-Path 'C:\\ProgramData\\ubiPos\\ubipos.db'") === 'True');
