import { connect, type Socket } from 'node:net';
import type { CallSourceId, SourceHealth } from '@ubipos/contracts';
import { type CallerSource, type Emit, Health, Retry } from './adapter.ts';

const CODES: Record<string, string> = { ECONNREFUSED: 'REFUSED', ENOTFOUND: 'NOT_FOUND', EAI_AGAIN: 'NOT_FOUND', ETIMEDOUT: 'UNREACHABLE', EHOSTUNREACH: 'UNREACHABLE', ENETUNREACH: 'UNREACHABLE' };

/** Sürekli açık bir TCP bağlantısından haber dinleyen kaynakların ortak kısmı. */
export abstract class SocketSource implements CallerSource {
  readonly id: CallSourceId;
  protected readonly state = new Health();
  protected emit: Emit = () => {};
  readonly #host: string;
  readonly #port: number;
  readonly #retry: Retry;
  #socket: Socket | null = null;
  #stable: NodeJS.Timeout | null = null;
  #stopped = true;
  constructor(id: CallSourceId, at: { host: string; port: number; retryMs?: number }) {
    this.id = id;
    this.#host = at.host;
    this.#port = at.port;
    this.#retry = new Retry(() => this.#open(), at.retryMs);
  }
  /** Bağlantı kurulunca; oturum açan kaynak ilk iletisini burada yollar. */
  protected abstract opened(write: (text: string) => void): void;
  protected abstract received(text: string): void;
  /** Ayar yanlışsa bağlantı bırakılır ve seyrek denenir. */
  protected refuse(code: string, detail: string | null = null): void {
    this.state.set('error', code, detail);
    this.#drop();
    if (!this.#stopped) this.#retry.later(true);
  }
  start(emit: Emit): void {
    this.emit = emit;
    this.#stopped = false;
    this.#open();
  }
  stop(): void {
    this.#stopped = true;
    this.#retry.cancel();
    this.#drop();
    this.state.set('off');
  }
  health(): SourceHealth {
    return this.state.value;
  }
  #drop(): void {
    if (this.#stable) clearTimeout(this.#stable);
    const s = this.#socket;
    this.#socket = null;
    s?.destroy();
  }
  #open(): void {
    if (this.#stopped || this.#socket) return;
    // Hata yazısı ilk denemede silinir, yeniden denerken ekranda kalır.
    if (this.state.value.state !== 'error') this.state.set('connecting');
    const s = connect({ host: this.#host, port: this.#port });
    this.#socket = s;
    s.setEncoding('utf8');
    s.setKeepAlive(true, 30_000);
    s.setTimeout(10_000, () => s.destroy(Object.assign(new Error('timeout'), { code: 'ETIMEDOUT' })));
    let problem: string | null = null;
    s.once('connect', () => {
      s.setTimeout(0);
      this.#stable = setTimeout(() => this.#retry.reset(), 10_000);
      this.#stable.unref();
      this.opened((text) => void s.write(text));
    });
    s.on('data', (d) => {
      if (this.#socket === s) this.received(String(d));
    });
    s.on('error', (e: NodeJS.ErrnoException) => {
      problem = CODES[e.code ?? ''] ?? 'CLOSED';
    });
    s.once('close', () => {
      if (this.#socket !== s) return;
      this.#drop();
      this.state.set('error', problem ?? 'CLOSED');
      this.#retry.later();
    });
  }
}
