import type { FloorView, ServerEvent, ServerMessage, TableView } from '@ubipos/contracts';
import type { FastifyInstance } from 'fastify';
import type { WebSocket } from 'ws';
import { type Auth, DEVICE_COOKIE, SESSION_COOKIE } from '../modules/auth/service.ts';
import type { App } from './app.ts';

interface Client { deviceId: string; session: string | undefined; roleId: string | null; alive: boolean }

/**
 * Ekranlara "şu konu değişti" haberi gider; veriyi ekran kendisi tazeler. Böylece yetkisiz cihaza veri sızmaz.
 * Tek istisna masa planıdır: herkes ona baktığı için değişen masalar, giriş yapmış cihazlara doğrudan gönderilir.
 */
export function realtime(f: FastifyInstance, app: App, auth: Auth): { count: () => number; close: () => void } {
  const clients = new Map<WebSocket, Client>();
  const send = (ws: WebSocket, m: ServerMessage) => {
    if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(m));
  };
  f.get('/ws', { websocket: true }, (socket: WebSocket, req) => {
    const origin = req.headers.origin;
    const device = auth.device(req.cookies[DEVICE_COOKIE]);
    if (!device || (origin && new URL(origin).host !== req.headers.host)) {
      socket.close(4401, 'device');
      return;
    }
    const session = req.cookies[SESSION_COOKIE];
    clients.set(socket, { deviceId: device.id, session, roleId: auth.session(session, device.id)?.roleId ?? null, alive: true });
    socket.on('pong', () => {
      const c = clients.get(socket);
      if (c) c.alive = true;
    });
    socket.on('message', (raw: Buffer) => {
      const c = clients.get(socket);
      if (c) c.alive = true;
      if (raw.length < 32 && raw.toString() === 'ping') send(socket, { type: 'pong' });
    });
    socket.on('close', () => clients.delete(socket));
    socket.on('error', () => clients.delete(socket));
    send(socket, { type: 'hello', seq: app.bus.seq, serverId: app.settings.get('serverId'), version: app.config.version });
  });

  const floor = floorChanges(() => app.floor.get().value);
  let due = false;
  const pushFloor = () => {
    due = false;
    const watching = [...clients].filter(([ws, c]) => c.roleId && ws.readyState === ws.OPEN);
    if (!watching.length || !app.sqlite.open) return floor.reset();
    const tables = floor.next();
    if (tables && !tables.length) return;
    const text = JSON.stringify({ type: 'floor', tables } satisfies ServerMessage);
    for (const [ws] of watching) ws.send(text);
  };
  const off = app.bus.on((events: ServerEvent[], seq) => {
    const pack = (list: ServerEvent[]) => JSON.stringify({ type: 'events', seq, events: list } satisfies ServerMessage);
    // Kişiye özel haberler ayrılır; kalanı herkese aynı metindir.
    const text = pack(events.filter((e) => !e.to));
    const hears = (c: Client, e: ServerEvent) => !e.to || (!!c.roleId && (!e.to.length || e.to.includes(c.roleId)));
    const targeted = events.some((e) => e.to);
    for (const [ws, c] of clients) {
      // Eşleşmesi kaldırılan cihazın bağlantısı da kapanır.
      if (events.some((e) => e.topic === 'devices' && e.id === c.deviceId)) {
        ws.close(4401, 'device');
        continue;
      }
      if (ws.readyState === ws.OPEN) ws.send(targeted ? pack(events.filter((e) => hears(c, e))) : text);
    }
    // Komutun yanıtını geciktirmemek için masa farkı yanıttan sonra hesaplanır.
    if (!due && events.some((e) => app.floor.topics.includes(e.topic))) {
      due = true;
      setImmediate(pushFloor);
    }
  });
  const beat = setInterval(() => {
    for (const [ws, c] of clients) {
      if (!c.alive) {
        ws.terminate();
        clients.delete(ws);
        continue;
      }
      c.alive = false;
      c.roleId = auth.session(c.session, c.deviceId)?.roleId ?? null;
      ws.ping();
    }
    // Rezervasyon saati yaklaşan masa, kimse bir şey yapmasa da renk değiştirir.
    pushFloor();
  }, 20_000);
  beat.unref();
  return {
    count: () => clients.size,
    close: () => {
      off();
      clearInterval(beat);
      for (const ws of clients.keys()) ws.terminate();
    },
  };
}

/** Son gönderimden beri değişen masalar. Bölüm, süs veya masa listesi değiştiyse null: ekran planı baştan ister. */
export function floorChanges(view: () => FloorView): { next: () => TableView[] | null; reset: () => void } {
  let sent: Map<string, string> | null = null;
  let frame = '';
  return {
    next: () => {
      const v = view();
      const now = new Map(v.tables.map((t) => [t.id, JSON.stringify(t)]));
      const shape = JSON.stringify([v.areas, v.decor, [...now.keys()]]);
      const before = sent;
      const same = shape === frame;
      sent = now;
      frame = shape;
      return before && same ? v.tables.filter((t) => before.get(t.id) !== now.get(t.id)) : null;
    },
    reset: () => {
      sent = null;
    },
  };
}
