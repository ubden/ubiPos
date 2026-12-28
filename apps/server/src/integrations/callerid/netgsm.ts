import type { CallStatus } from '@ubipos/contracts';
import { cleanNumber } from './adapter.ts';
import { SocketSource } from './socket.ts';

export const NETGSM = { host: 'crmsntrl.netgsm.com.tr', port: 9110 };
const LIMIT = 64_000;

/** Art arda gelen, arasında ayraç olmayan JSON nesnelerini ayırır. Yarım kalan parça sonraki veriyi bekler. */
export function splitJson(text: string): { items: string[]; rest: string } {
  const items: string[] = [];
  let depth = 0;
  let start = -1;
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '\\') i++;
      else if (c === '"') quoted = false;
    } else if (c === '"') quoted = depth > 0;
    else if (c === '{') {
      if (depth++ === 0) start = i;
    } else if (c === '}' && depth > 0 && --depth === 0) {
      items.push(text.slice(start, i + 1));
      start = -1;
    }
  }
  return { items, rest: start >= 0 ? text.slice(start) : '' };
}

const SCENARIO: Record<string, CallStatus> = { inboundtopbx: 'ringing', inbound_call: 'ringing', answer: 'answered', hangup: 'ended' };

/** Netgsm Netsantral olay akışı: açık TCP bağlantısı, düz JSON iletiler. */
export class NetgsmSource extends SocketSource {
  readonly #user: string;
  readonly #password: string;
  #rest = '';
  constructor(o: { username: string; password: string; host?: string; port?: number; retryMs?: number }) {
    super('netgsm', { host: o.host ?? NETGSM.host, port: o.port ?? NETGSM.port, ...(o.retryMs ? { retryMs: o.retryMs } : {}) });
    this.#user = o.username;
    this.#password = o.password;
  }
  protected opened(write: (text: string) => void): void {
    this.#rest = '';
    write(JSON.stringify({ command: 'login', crm_id: 'ubipos', username: this.#user, password: this.#password }));
  }
  protected received(text: string): void {
    const { items, rest } = splitJson(this.#rest + text);
    this.#rest = rest.length > LIMIT ? '' : rest;
    for (const raw of items) {
      let m: Record<string, unknown>;
      try {
        m = JSON.parse(raw);
      } catch {
        continue;
      }
      if (m.response === 'login') {
        if (String(m.status).toLowerCase() !== 'success') {
          this.refuse('AUTH', typeof m.message === 'string' ? m.message.slice(0, 200) : null);
          return;
        }
        this.state.set('ready');
      } else this.#event(m);
    }
  }
  #event(m: Record<string, unknown>): void {
    const type = SCENARIO[String(m.scenario ?? '').toLowerCase()];
    const callId = String(m.unique_id ?? '');
    if (!type) return;
    this.state.set('ready');
    if (type === 'ringing') this.state.heard();
    else if (!callId) return;
    this.emit({ source: 'netgsm', ...(callId ? { callId } : {}), line: String(m.pbx_num ?? ''), number: cleanNumber(m.customer_num), at: Date.now(), type, raw: m });
  }
}
