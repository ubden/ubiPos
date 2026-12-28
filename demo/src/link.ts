/** Sekmenin, tarayıcı içindeki sunucuyla bağlantısı. Çerezler sekmeye özeldir: her sekme ayrı bir cihazdır. */
import type { Door, Part, Ready, Texts, ToPage, ToServer } from './wire.ts';
import workerUrl from './worker.ts?worker&url';

interface Port { postMessage: (m: ToServer) => void; onmessage: ((e: MessageEvent<ToPage>) => void) | null }
const JAR = 'qa-demo-jar';
const jar = (): Texts => JSON.parse(sessionStorage.getItem(JAR) ?? '{}') as Texts;
export const emptyJar = (): void => sessionStorage.removeItem(JAR);

export interface Link extends Ready {
  /** Diğer sekmeler aynı sunucuyu görür. */
  shared: boolean;
  ask: (door: Door, url: string, init?: RequestInit) => Promise<Response>;
  live: (hear: (data: string) => void, end: (code: number) => void) => { say: (data: string) => void; hang: () => void };
}
const parts = (f: FormData): Part[] => [...f.entries()] as Part[];

function open(port: Port, shared: boolean): Promise<Link> {
  let seq = 0;
  const asks = new Map<number, (m: Extract<ToPage, { k: 'answer' }>) => void>();
  const lives = new Map<number, { hear: (d: string) => void; end: (code: number) => void }>();
  const ask: Link['ask'] = (door, url, init = {}) => new Promise((ok, no) => {
    const id = ++seq;
    const signal = init.signal ?? undefined;
    if (signal?.aborted) return no(signal.reason);
    signal?.addEventListener('abort', () => {
      if (!asks.delete(id)) return;
      port.postMessage({ k: 'drop', id });
      no(signal.reason);
    }, { once: true });
    asks.set(id, (m) => {
      const now = jar();
      for (const [name, value] of Object.entries(m.jar)) {
        if (value === null) delete now[name];
        else now[name] = value;
      }
      sessionStorage.setItem(JAR, JSON.stringify(now));
      ok(new Response(m.status === 204 || m.status === 304 ? null : m.body, { status: m.status, headers: m.headers }));
    });
    const body = init.body instanceof FormData ? parts(init.body) : typeof init.body === 'string' ? init.body : null;
    port.postMessage({ k: 'ask', id, door, method: init.method ?? 'GET', url, headers: Object.fromEntries(new Headers(init.headers)), body, jar: jar() });
  });
  const live: Link['live'] = (hear, end) => {
    const id = ++seq;
    lives.set(id, { hear, end });
    port.postMessage({ k: 'live', id, jar: jar() });
    return { say: (data) => port.postMessage({ k: 'say', id, data }), hang: () => port.postMessage({ k: 'hang', id }) };
  };
  addEventListener('pagehide', () => port.postMessage({ k: 'bye' }));
  return new Promise((ok, no) => {
    port.onmessage = ({ data: m }) => {
      if (m.k === 'ready') ok({ shift: m.shift, table: m.table, pictures: m.pictures, shared, ask, live });
      else if (m.k === 'failed') no(new Error(m.why));
      else if (m.k === 'answer') {
        asks.get(m.id)?.(m);
        asks.delete(m.id);
      } else if (m.k === 'heard') lives.get(m.id)?.hear(m.data);
      else {
        lives.get(m.id)?.end(m.code);
        lives.delete(m.id);
      }
    };
  });
}
function alone(name: string): Promise<Link> {
  const w = new Worker(workerUrl, { type: 'module', name });
  return Promise.race([open(w as unknown as Port, false), new Promise<never>((_, no) => w.addEventListener('error', (e) => no(new Error(e.message))))]);
}
export async function connect(name: string): Promise<Link> {
  // Çerçevedeki menü önizlemesi, içinde durduğu sayfanın bağlantısını kullanır.
  if (window.parent !== window && window.parent.demoLink) return window.parent.demoLink;
  if (!('SharedWorker' in window)) return alone(name);
  try {
    const w = new SharedWorker(workerUrl, { type: 'module', name });
    // Modül türünde paylaşılan parçacığı açamayan eski tarayıcı hata verir; her sekme kendi sunucusuyla çalışır.
    const broken = new Promise<never>((_, no) => w.addEventListener('error', () => no(new Error('SharedWorker'))));
    return await Promise.race([open(w.port as unknown as Port, true), broken]);
  } catch (e) {
    if ((e as Error).message !== 'SharedWorker') throw e;
    return alone(name);
  }
}
declare global {
  interface Window { demoLink?: Link }
}
