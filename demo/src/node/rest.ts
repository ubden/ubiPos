/** `node:os`, `node:url`, `node:util`, `node:stream`, `node:stream/promises`, `node:child_process` */
import { refuse, reject } from '../not-here.ts';

export const networkInterfaces = (): Record<string, never[]> => ({});
export const hostname = (): string => 'demo';
export const homedir = (): string => '/';
export const tmpdir = (): string => '/tmp';
export const fileURLToPath = (u: string | URL): string => decodeURIComponent(new URL(u).pathname);
export const promisify = (fn: (...a: any[]) => void) => (...a: unknown[]) => new Promise((ok, no) => fn(...a, (e: unknown, v: unknown) => (e ? no(e) : ok(v))));
export const pipeline = reject;
export const Readable = { from: refuse };
export const fork = refuse;
export const spawn = refuse;
export const execFile = (...a: unknown[]): void => {
  const done = a.at(-1) as (e: Error, out: string, err: string) => void;
  setTimeout(() => done(Object.assign(new Error('BROWSER_DEMO'), { code: 1 }), '', 'BROWSER_DEMO'));
};
export const execFileSync = refuse;
export default { networkInterfaces, hostname, homedir, tmpdir, promisify };
