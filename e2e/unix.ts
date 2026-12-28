/**
 * Linux ve Mac paketini kurar, iş günü senaryosunu kurulu programda çalıştırır, güncellemeyi dener ve kaldırır: node e2e/unix.ts
 * Servis ve hesap eklediği için yalnız GitHub'ın geçici makinesinde çalışır.
 */
import { execFileSync } from 'node:child_process';
import { globSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { ok, sudo, system, until, version } from './service.ts';

if (!process.env.GITHUB_ACTIONS) throw new Error('Yalnız GitHub Actions üzerinde çalışır.');
const root = resolve(import.meta.dirname, '..');
const [file] = globSync('installer/output/ubiPos-*.tar.gz', { cwd: root }).map((f) => resolve(root, f));
if (!file) throw new Error('Önce node scripts/build.ts');
const expected = (JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as { version: string }).version;
const dir = mkdtempSync(join(tmpdir(), 'ubi-kur-'));
execFileSync('tar', ['-xzf', file, '-C', dir, '--strip-components=1']);
const data = system === 'mac' ? '/Library/Application Support/ubiPos' : '/var/lib/ubipos';
const account = system === 'mac' ? '_ubipos' : 'ubipos';
const run = (cmd: string, args: string[]) => {
  try {
    execFileSync(cmd, args, { cwd: root, env: { ...process.env, UBIPOS_SERVICE: 'ubiPos' }, stdio: 'inherit', timeout: 12 * 60_000, killSignal: 'SIGKILL' });
    return true;
  } catch {
    return false;
  }
};

const t = Date.now();
ok('kurulum', run('sudo', [join(dir, 'install.sh')]));
ok(`sunucu yanıt veriyor, ${Date.now() - t} ms`, await until(expected));
ok('kendi hesabıyla çalışıyor', execFileSync('ps', ['axo', 'user=,command='], { encoding: 'utf8' }).split('\n').some((l) => l.trim().startsWith(account.slice(0, 7)) && l.includes('server.js')));
ok('kayıt klasörünü başkası okuyamaz', /^drwx------/.test(execFileSync('ls', ['-ld', data], { encoding: 'utf8' })));
ok('iş günü kurulu programda', run('pnpm', ['--filter', '@ubipos/e2e', 'exec', 'playwright', 'test', 'day']));
ok('üstüne kurulum', run('sudo', [join(dir, 'install.sh')]) && (await until(expected)));
ok('kendini güncelleme', run(process.execPath, ['e2e/update.ts']));
if (process.exitCode) run('sh', ['-c', system === 'mac' ? 'tail -n 80 /Library/Logs/ubiPos.log' : 'sudo journalctl -u ubipos -u ubipos-update --no-pager -n 120; cat /opt/ubipos-update.log']);
ok('kaldırma', run('sudo', [join(dir, 'install.sh'), '--uninstall']) && !(await version()));
ok('kayıtlar duruyor', sudo('ls', data).includes('ubipos.db'));
