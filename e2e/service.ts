/** Kurulu programı başlatır ve durdurur: Windows hizmeti, Linux'ta systemd, Mac'te launchd veya Docker (UBIPOS_SERVICE=docker). */
import { execFileSync } from 'node:child_process';

export type System = 'windows' | 'linux' | 'mac' | 'docker';
export const system: System = process.env.UBIPOS_SERVICE === 'docker' ? 'docker' : process.platform === 'win32' ? 'windows' : process.platform === 'darwin' ? 'mac' : 'linux';
const MAC = 'system/com.ubden.ubipos';
const compose = ['compose', ...(process.env.UBIPOS_COMPOSE ?? 'compose.yaml').split(',').flatMap((f) => ['-f', f])];
export const sudo = (...args: string[]) => execFileSync('sudo', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] });
export const docker = (...args: string[]) => execFileSync('docker', [...compose, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'], cwd: `${import.meta.dirname}/..` });
const works = (fn: () => unknown) => {
  try {
    return fn() !== false;
  } catch {
    return false;
  }
};
export function running(): boolean {
  return works(() => ({
    windows: () => execFileSync('sc.exe', ['query', 'ubiPos'], { encoding: 'utf8' }).includes('RUNNING'),
    linux: () => execFileSync('systemctl', ['is-active', 'ubipos'], { encoding: 'utf8' }).trim() === 'active',
    mac: () => sudo('launchctl', 'print', MAC).includes('state = running'),
    docker: () => docker('ps', '--status', 'running', '--services').split('\n').includes('ubipos'),
  })[system]());
}
export function start(): void {
  ({
    windows: () => execFileSync('net.exe', ['start', 'ubiPos']),
    linux: () => sudo('systemctl', 'start', 'ubipos'),
    mac: () => {
      for (let i = 0; !works(() => sudo('launchctl', 'bootstrap', 'system', '/Library/LaunchDaemons/com.ubden.ubipos.plist')); i++) {
        if (i > 20) throw new Error('launchd programı başlatmadı');
        execFileSync('sleep', ['0.5']);
      }
    },
    docker: () => docker('start', 'ubipos'),
  })[system]();
}
export function stop(): void {
  ({
    windows: () => execFileSync('net.exe', ['stop', 'ubiPos']),
    linux: () => sudo('systemctl', 'stop', 'ubipos'),
    mac: () => {
      sudo('launchctl', 'bootout', MAC);
      for (let i = 0; i < 40 && running(); i++) execFileSync('sleep', ['0.5']);
    },
    docker: () => docker('stop', 'ubipos'),
  })[system]();
}

export const base = 'http://localhost:4100';
export const version = () => fetch(`${base}/api/health`, { signal: AbortSignal.timeout(2000) }).then(async (r) => (r.ok ? ((await r.json()) as { version: string }).version : null), () => null);
/** Verilen sürüm yanıt verene kadar bekler; geçen süreyi döner, gelmezse 0. */
export async function until(wanted: string, ms = 60_000): Promise<number> {
  const t = Date.now();
  for (; Date.now() - t < ms; await new Promise((r) => setTimeout(r, 500))) if ((await version()) === wanted) return Date.now() - t || 1;
  return 0;
}
export const ok = (name: string, value: unknown) => {
  console.log(`${value ? 'tamam ' : 'HATA  '} ${name}`);
  if (!value) process.exitCode = 1;
};
