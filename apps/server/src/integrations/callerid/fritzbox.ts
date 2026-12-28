import { cleanNumber } from './adapter.ts';
import { SocketSource } from './socket.ts';

export const FRITZ_PORT = 1012;
/** "fritz.box" veya "192.168.178.1:1012". */
export function fritzAddress(host: string): { host: string; port: number } {
  const m = /^(.*?):(\d{1,5})$/.exec(host);
  return m && !m[1]?.includes(':') ? { host: m[1] as string, port: Number(m[2]) } : { host, port: FRITZ_PORT };
}

/** FRITZ!Box arama izleyicisi. Telefondan #96*5* tuşlanınca açılır, her olay noktalı virgülle ayrılmış bir satırdır. */
export class FritzboxSource extends SocketSource {
  #rest = '';
  /** Kutu bağlantı numarasını (0, 1, 2…) yeniden kullanır; aramanın kimliği başlama anıyla birlikte tutulur. */
  readonly #open = new Map<string, { callId: string; line: string; number: string | null; answered: boolean }>();
  constructor(host: string, opts: { retryMs?: number } = {}) {
    super('fritzbox', { ...fritzAddress(host), ...opts });
  }
  protected opened(): void {
    this.#rest = '';
    this.#open.clear();
    this.state.set('ready');
  }
  protected received(text: string): void {
    const lines = (this.#rest + text).split(/\r?\n/);
    this.#rest = (lines.pop() ?? '').slice(-2000);
    for (const l of lines) if (l) this.#line(l);
  }
  #line(raw: string): void {
    const [stamp, kind, conn, ...f] = raw.split(';');
    if (!stamp || !conn) return;
    const at = Date.now();
    if (kind === 'RING') {
      // tarih;RING;bağlantı;arayan;aranan;hat;
      const call = { callId: `${stamp}/${conn}`, number: cleanNumber(f[0]), line: f[1] || f[2] || '', answered: false };
      this.#open.set(conn, call);
      this.state.heard(at);
      this.emit({ source: 'fritzbox', callId: call.callId, line: call.line, number: call.number, at, type: 'ringing', raw });
      return;
    }
    if (kind === 'CALL') this.#open.delete(conn); // Dışarı arama: sonraki haberleri de bizi ilgilendirmez.
    const call = this.#open.get(conn);
    if (!call) return;
    if (kind === 'CONNECT') {
      call.answered = true;
      this.emit({ source: 'fritzbox', callId: call.callId, line: call.line, number: call.number, at, type: 'answered', raw });
    } else if (kind === 'DISCONNECT') {
      this.#open.delete(conn);
      this.emit({ source: 'fritzbox', callId: call.callId, line: call.line, number: call.number, at, type: call.answered ? 'ended' : 'missed', raw });
    }
  }
}
