import { type ChildProcess, fork } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, isAbsolute, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { SourceHealth } from '@ubipos/contracts';
import { type CallerSource, cleanNumber, type Emit, Health, Retry } from './adapter.ts';

/** Ayrı süreçten gelen iletiler. */
export type CidMessage = { t: 'ready' } | { t: 'fail'; code: string; detail?: string } | { t: 'call'; serial: string; line: string; phone: string; at: string; other: string } | { t: 'signal'; model: string; serial: string };

/** Ağ paylaşımındaki dosya kabul edilmez: başka bilgisayardan kod çalıştırılmış olur. */
export const dllPathOk = (path: string): boolean => isAbsolute(path) && !/^[\\/]{2}/.test(path) && /\.dll$/i.test(path);

/**
 * CIDSHOW USB kutusu. Üreticinin cid.dll dosyası programla gelmez; kullanıcı yerini gösterir.
 * Dosya ayrı süreçte yüklenir: çökerse adisyon çalışmaya devam eder, süreç yeniden başlar.
 */
export class CidshowSource implements CallerSource {
  readonly #state = new Health();
  readonly #retry: Retry;
  readonly #dll: string;
  readonly #script: string;
  readonly #platform: string;
  #child: ChildProcess | null = null;
  #emit: Emit = () => {};
  #stopped = true;
  constructor(o: { dllPath: string; script?: string; platform?: string; retryMs?: number }) {
    const here = dirname(fileURLToPath(import.meta.url));
    const bundled = join(here, 'cidshow-worker.js');
    this.#dll = o.dllPath;
    this.#script = o.script ?? (existsSync(bundled) ? bundled : join(here, 'cidshow-worker.ts'));
    this.#platform = o.platform ?? process.platform;
    this.#retry = new Retry(() => this.#spawn(), o.retryMs);
  }
  start(emit: Emit): void {
    this.#emit = emit;
    this.#stopped = false;
    this.#spawn();
  }
  stop(): void {
    this.#stopped = true;
    this.#retry.cancel();
    const c = this.#child;
    this.#child = null;
    c?.kill();
    this.#state.set('off');
  }
  health(): SourceHealth {
    return this.#state.value;
  }
  #spawn(): void {
    if (this.#stopped || this.#child) return;
    // İlk ikisi ayar değişmeden düzelmez; dosya ise sonradan kopyalanabilir, yeniden bakılır.
    const problem = this.#platform !== 'win32' ? 'WINDOWS_ONLY' : !this.#dll ? 'DLL_UNSET' : !dllPathOk(this.#dll) || !existsSync(this.#dll) ? 'DLL_MISSING' : null;
    if (problem) {
      this.#state.set('error', problem);
      if (problem === 'DLL_MISSING') this.#retry.later(true);
      return;
    }
    if (this.#state.value.state !== 'error') this.#state.set('connecting');
    const child = fork(this.#script, [this.#dll], { serialization: 'advanced', stdio: 'ignore' });
    this.#child = child;
    child.unref();
    child.channel?.unref();
    let refused = false;
    child.on('message', (m: CidMessage) => {
      if (this.#child !== child) return;
      if (m.t === 'ready') this.#state.set('ready');
      else if (m.t === 'fail') {
        refused = true;
        this.#state.set('error', m.code, m.detail ?? null);
      } else if (m.t === 'signal') this.#state.set('ready', null, [m.model, m.serial].filter(Boolean).join(' ') || null);
      else {
        // Birkaç arama kaçırmadan çalışan süreç sağlamdır; sonraki çökmede beklemeye baştan başlanır.
        this.#retry.reset();
        this.#state.set('ready');
        this.#state.heard();
        this.#emit({ source: 'cidshow', line: m.line, number: cleanNumber(m.phone), at: Date.now(), type: 'ringing', raw: m });
      }
    });
    child.on('error', () => {});
    child.on('exit', () => {
      if (this.#child !== child) return;
      this.#child = null;
      if (!refused) this.#state.set('error', 'CRASHED');
      this.#retry.later(refused);
    });
  }
}
