/** Fastify'ın programın kullandığı bölümü. Kapı dinlemez; istekler sekmeden iletiyle gelir. */
import type { Texts } from '../wire.ts';
import { Buffer } from './buffer.ts';
import { EventEmitter } from './events.ts';

type Any = any;
interface Route { method: string | string[]; url: string; handler: (req: Any, reply: Any) => unknown; websocket?: boolean }
interface Found { route: Route; test: RegExp; names: string[] }
export interface Asked { method: string; url: string; headers: Texts; jar: Texts; body: unknown; parts?: [string, string | File][] }
export interface Answered { status: number; headers: Texts; body: ArrayBuffer | null; jar: Record<string, string | null> }

class Reply {
  statusCode = 200;
  sent = false;
  body: unknown = null;
  readonly headers: Texts = {};
  readonly jar: Record<string, string | null> = {};
  readonly raw = new EventEmitter();
  status(n: number): this {
    this.statusCode = n;
    return this;
  }
  code(n: number): this {
    return this.status(n);
  }
  header(name: string, value: unknown): this {
    this.headers[name.toLowerCase()] = String(value);
    return this;
  }
  removeHeader(name: string): this {
    delete this.headers[name.toLowerCase()];
    return this;
  }
  type(value: string): this {
    return this.header('content-type', value);
  }
  setCookie(name: string, value: string): this {
    this.jar[name] = value;
    return this;
  }
  clearCookie(name: string): this {
    this.jar[name] = null;
    return this;
  }
  send(body?: unknown): this {
    this.sent = true;
    this.body = body ?? null;
    return this;
  }
}
function payload(reply: Reply): ArrayBuffer | null {
  const { body } = reply;
  if (body === null || body === undefined) return null;
  if (body instanceof Uint8Array) return new Uint8Array(body).buffer;
  if (typeof body !== 'string') reply.headers['content-type'] ??= 'application/json; charset=utf-8';
  else reply.headers['content-type'] ??= 'text/plain; charset=utf-8';
  return new TextEncoder().encode(typeof body === 'string' ? body : JSON.stringify(body)).buffer;
}

/** Sunucu tarafındaki canlı bağlantı ucu. */
export class LiveSocket extends EventEmitter {
  readonly OPEN = 1;
  readyState = 1;
  readonly #out: (data: string) => void;
  readonly #ended: (code: number) => void;
  constructor(out: (data: string) => void, ended: (code: number) => void) {
    super();
    this.#out = out;
    this.#ended = ended;
  }
  send(data: string): void {
    if (this.readyState === 1) this.#out(data);
  }
  ping(): void {
    setTimeout(() => this.emit('pong'));
  }
  close(code = 1000): void {
    if (this.readyState !== 1) return;
    this.readyState = 3;
    this.#ended(code);
    this.emit('close');
  }
  terminate(): void {
    this.close(1006);
  }
}

export default function fastify() {
  const routes: Found[] = [];
  const hooks: Record<string, ((...a: Any[]) => unknown)[]> = {};
  let onError: (e: Any, req: Any, reply: Reply) => unknown = (_e, _req, reply) => reply.status(500).send();
  let onMissing: (req: Any, reply: Reply) => unknown = (_req, reply) => reply.status(404).send({ error: 'NOT_FOUND', params: { entity: 'route' } });
  const log = { level: 'warn', error: (...a: unknown[]) => console.error(...a), warn: (...a: unknown[]) => console.warn(...a), info: () => {}, debug: () => {}, trace: () => {}, fatal: (...a: unknown[]) => console.error(...a), child: () => log };

  const find = (method: string, path: string, websocket = false): [Found, RegExpExecArray] | null => {
    for (const r of routes) {
      if (!!r.route.websocket !== websocket || ![r.route.method].flat().includes(method)) continue;
      const m = r.test.exec(path);
      if (m) return [r, m];
    }
    return null;
  };
  const request = (a: Asked, found: [Found, RegExpExecArray] | null, url: URL) => ({
    method: a.method, url: a.url, ip: '127.0.0.1', protocol: 'http', log, socket: { remoteAddress: '127.0.0.1' }, raw: {},
    headers: { host: 'localhost', ...a.headers }, cookies: a.jar, body: a.body, query: Object.fromEntries(url.searchParams),
    params: Object.fromEntries((found?.[0].names ?? []).map((n, i) => [n, decodeURIComponent(found?.[1][i + 1] as string)])),
    file: async () => {
      const f = a.parts?.map((p) => p[1]).find((x) => x instanceof File);
      return f ? { filename: f.name, mimetype: f.type, toBuffer: async () => Buffer.from(await f.arrayBuffer()) } : undefined;
    },
  });

  const self = {
    log,
    route(r: Route) {
      const names: string[] = [];
      const test = new RegExp(`^${r.url.replace(/[.]/g, '\\.').replace(/:(\w+)/g, (_, n: string) => {
        names.push(n);
        return '([^/]+)';
      })}$`);
      routes.push({ route: r, test, names });
      // Değişkensiz adres önce denenir.
      routes.sort((a, b) => a.names.length - b.names.length);
      return self;
    },
    get: (url: string, a: Any, b?: Any) => self.route({ method: 'GET', url, handler: b ?? a, websocket: !!b && !!a.websocket }),
    post: (url: string, a: Any, b?: Any) => self.route({ method: 'POST', url, handler: b ?? a }),
    addHook(name: string, fn: (...a: Any[]) => unknown) {
      (hooks[name] ??= []).push(fn);
      return self;
    },
    setErrorHandler: (fn: typeof onError) => void (onError = fn),
    setNotFoundHandler: (fn: typeof onMissing) => void (onMissing = fn),
    register: async (plugin: (f: Any, o?: Any) => unknown, o?: unknown) => void (await plugin(self, o)),
    addContentTypeParser: () => self,
    removeContentTypeParser: () => {},
    listen: async () => '',
    close: async () => {
      for (const fn of hooks.onClose ?? []) await fn(self);
    },

    async ask(a: Asked, gone?: (fn: () => void) => void): Promise<Answered> {
      const url = new URL(a.url, 'http://localhost');
      const found = find(a.method, url.pathname);
      const req = request(a, found, url);
      const reply = new Reply();
      gone?.(() => reply.raw.emit('close'));
      try {
        const out = await (found ? found[0].route.handler(req, reply) : onMissing(req, reply));
        if (!reply.sent) reply.send(out);
      } catch (e) {
        reply.sent = false;
        await onError(e, req, reply);
      }
      for (const fn of hooks.onSend ?? []) await fn(req, reply, null);
      const body = payload(reply);
      return { status: reply.statusCode, headers: reply.headers, body, jar: reply.jar };
    },
    live(jar: Texts, socket: LiveSocket): void {
      const url = new URL('/ws', 'http://localhost');
      const found = find('GET', '/ws', true);
      if (found) (found[0].route.handler as Any)(socket, request({ method: 'GET', url: '/ws', headers: {}, jar, body: undefined }, found, url));
      else socket.close(1011);
    },
  };
  return self;
}
