import { type ChildProcess, fork } from 'node:child_process';
import { existsSync } from 'node:fs';
import { connect, Socket } from 'node:net';
import { networkInterfaces } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { cupsPrint, cupsPrinters } from './cups.ts';
import { STATUS } from './escpos.ts';

export class PrintError extends Error {
  /** Yazıcıya veri gitmeye başladıysa fişin basılıp basılmadığı bilinemez. */
  readonly partial: boolean;
  constructor(code: string, partial: boolean) {
    super(code);
    this.partial = partial;
  }
}

export function parseAddress(address: string): { host: string; port: number } {
  const m = /^\s*(?:\[([^\]]+)\]|([^:\s]+))(?::(\d+))?\s*$/.exec(address);
  const host = m?.[1] ?? m?.[2];
  if (!host) throw new PrintError('BAD_ADDRESS', false);
  return { host, port: Number(m?.[3] ?? 9100) };
}

/** Bir iş, bir bağlantı. Yanıt vermeyen yazıcı kuyruğu kilitlemesin diye her adımda süre sınırı vardır. */
export function sendNetwork(address: string, data: Buffer, opts: { status: boolean; timeout?: number }): Promise<void> {
  const { host, port } = parseAddress(address);
  const timeout = opts.timeout ?? 6000;
  return new Promise((resolve, reject) => {
    const s = new Socket();
    let started = false;
    let asked: number | null = null;
    let done = false;
    const finish = (err?: PrintError) => {
      if (done) return;
      done = true;
      clearTimeout(guard);
      if (err) {
        s.destroy();
        reject(err);
      } else resolve();
    };
    const guard = setTimeout(() => finish(new PrintError(started ? 'TIMEOUT_SENDING' : 'TIMEOUT', started)), timeout + data.length / 20);
    const write = () => {
      started = true;
      s.write(data, (e) => {
        if (e) return finish(new PrintError('CONNECTION_LOST', true));
        // end(): kalan veri gitmeden bağlantı kesilmez.
        s.end();
      });
    };
    s.on('error', (e: NodeJS.ErrnoException) => finish(new PrintError(started ? 'CONNECTION_LOST' : e.code === 'ECONNREFUSED' ? 'REFUSED' : 'UNREACHABLE', started)));
    s.on('close', () => finish(started ? undefined : new PrintError('UNREACHABLE', false)));
    s.on('data', (d) => {
      if (asked === null) return;
      const b = d[0] ?? 0;
      if (asked === 2) {
        if (b & 0x04) return finish(new PrintError('COVER_OPEN', false));
        if (b & 0x20) return finish(new PrintError('PAPER_OUT', false));
        if (b & 0x40) return finish(new PrintError('PRINTER_ERROR', false));
      }
      asked = null;
      write();
    });
    s.connect(port, host, () => {
      if (!opts.status) return write();
      asked = 2;
      s.write(STATUS(2));
      // Durum sorgusunu yanıtlamayan yazıcıda beklemeden bas.
      setTimeout(() => {
        if (asked !== null && !done) {
          asked = null;
          write();
        }
      }, 1200);
    });
  });
}

/** Bilgisayara kurulu yazıcı. Windows yazıcı kuyruğu ayrı süreçte çağrılır: sürücü çökse bile adisyon çalışmaya devam eder. */
class Spooler {
  #child: ChildProcess | null = null;
  #waiting = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void }>();
  #id = 0;
  #spawn(): ChildProcess {
    if (this.#child) return this.#child;
    const here = dirname(fileURLToPath(import.meta.url));
    const bundled = join(here, 'spooler.js');
    const child = fork(existsSync(bundled) ? bundled : join(here, 'spooler.ts'), [], { serialization: 'advanced', stdio: 'ignore' });
    child.on('message', (m: { id: number; ok: boolean; error?: string; partial?: boolean; value?: unknown }) => {
      const w = this.#waiting.get(m.id);
      this.#waiting.delete(m.id);
      if (m.ok) w?.resolve(m.value);
      else w?.reject(new PrintError(m.error ?? 'SPOOLER', m.partial ?? false));
    });
    child.on('exit', () => {
      this.#child = null;
      for (const w of this.#waiting.values()) w.reject(new PrintError('SPOOLER_CRASHED', true));
      this.#waiting.clear();
    });
    child.unref();
    child.channel?.unref();
    this.#child = child;
    return child;
  }
  call<T>(cmd: 'print' | 'list', args: Record<string, unknown> = {}): Promise<T> {
    if (process.platform !== 'win32') return (cmd === 'list' ? cupsPrinters() : cupsPrint(String(args.name), args.data as Buffer)) as Promise<T>;
    const id = ++this.#id;
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.#waiting.delete(id);
        reject(new PrintError('TIMEOUT_SENDING', true));
        this.#child?.kill();
      }, 20_000);
      const wrap = <A>(fn: (a: A) => void) => (a: A) => {
        clearTimeout(timer);
        fn(a);
      };
      this.#waiting.set(id, { resolve: wrap(resolve as (v: unknown) => void), reject: wrap(reject) });
      this.#spawn().send({ id, cmd, ...args });
    });
  }
  stop(): void {
    this.#child?.kill();
  }
}
export const spooler = new Spooler();

/** İşletmenin kendi ağında (her /24 için 254 adres) fiş yazıcısı kapısını yoklar; veri göndermez. */
export async function discoverPrinters(timeoutMs = 350): Promise<string[]> {
  const nets = Object.values(networkInterfaces()).flatMap((l) => l ?? []).filter((n) => n.family === 'IPv4' && !n.internal && /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(n.address));
  const own = new Set(nets.map((n) => n.address));
  const hosts = [...new Set(nets.map((n) => n.address.split('.').slice(0, 3).join('.')))].slice(0, 3).flatMap((p) => Array.from({ length: 254 }, (_, i) => `${p}.${i + 1}`)).filter((h) => !own.has(h));
  const found: string[] = [];
  const probe = (host: string) => new Promise<void>((resolve) => {
    const s = connect({ host, port: 9100, timeout: timeoutMs });
    const end = () => {
      s.destroy();
      resolve();
    };
    s.once('connect', () => {
      found.push(`${host}:9100`);
      end();
    }).once('timeout', end).once('error', end);
  });
  for (let i = 0; i < hosts.length; i += 64) await Promise.all(hosts.slice(i, i + 64).map(probe));
  return found;
}
