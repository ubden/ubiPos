/** Sunucuyu taşıyan iş parçacığı. Paylaşılan türdeyse demonun bütün sekmeleri aynı sunucuya bağlanır. */
import './globals.ts';
import { LiveSocket } from './node/fastify.ts';
import type { Host } from './server.ts';
import type { ToPage, ToServer } from './wire.ts';

async function read(url: string): Promise<Uint8Array> {
  const r = await fetch(url);
  if (!r.ok || !r.body) throw new Error(`${url} ${r.status}`);
  return new Uint8Array(await new Response(r.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
}
const host: Promise<Host> = import('./server.ts').then((m) => m.startServer(self.name, read));

interface Port { postMessage: (m: ToPage, o?: Transferable[]) => void; onmessage: ((e: MessageEvent<ToServer>) => void) | null }
function serve(port: Port): void {
  const live = new Map<number, LiveSocket>();
  const drops = new Map<number, () => void>();
  const ready = host.then((h) => port.postMessage({ k: 'ready', shift: h.shift, table: h.table, pictures: h.pictures }), (e) => {
    console.error(e);
    port.postMessage({ k: 'failed', why: String((e as Error)?.stack ?? e) });
  });
  const on = async (m: ToServer): Promise<void> => {
    await ready;
    const h = await host;
    if (m.k === 'ask') {
      const { id, door, method, url, headers, body, jar } = m;
      const parts = Array.isArray(body) ? body : undefined;
      let parsed: unknown;
      if (typeof body === 'string') parsed = body ? JSON.parse(body) : undefined;
      const a = await h.ask(door, { method, url, headers, jar, body: parsed, ...(parts ? { parts } : {}) }, (fn) => drops.set(id, fn));
      drops.delete(id);
      port.postMessage({ k: 'answer', id, ...a }, a.body ? [a.body] : []);
    } else if (m.k === 'drop') drops.get(m.id)?.();
    else if (m.k === 'live') {
      const s = new LiveSocket((data) => port.postMessage({ k: 'heard', id: m.id, data }), (code) => {
        live.delete(m.id);
        port.postMessage({ k: 'ended', id: m.id, code });
      });
      live.set(m.id, s);
      h.live(m.jar, s);
    } else if (m.k === 'say') live.get(m.id)?.emit('message', new TextEncoder().encode(m.data).length < 32 ? { length: m.data.length, toString: () => m.data } : { length: 99 });
    else if (m.k === 'hang') live.get(m.id)?.close();
    else for (const s of [...live.values()]) s.close();
  };
  port.onmessage = (e) => void on(e.data).catch((x) => console.error(x));
}
const scope = self as unknown as Port & { onconnect?: ((e: MessageEvent) => void) | null };
if ('onconnect' in scope) scope.onconnect = (e) => serve(e.ports[0] as unknown as Port);
else serve(scope);
