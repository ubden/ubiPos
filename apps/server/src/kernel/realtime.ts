import type { ServerEvent, ServerMessage } from '@qr/contracts';
import type { FastifyInstance } from 'fastify';
import type { WebSocket } from 'ws';
import { type Auth, DEVICE_COOKIE } from '../modules/auth/service.ts';
import type { App } from './app.ts';

/** Ekranlara "şu konu değişti" haberi gider; veriyi ekran kendisi tazeler. Böylece yetkisiz cihaza veri sızmaz. */
export function realtime(f: FastifyInstance, app: App, auth: Auth): { count: () => number; close: () => void } {
  const clients = new Map<WebSocket, { deviceId: string; alive: boolean }>();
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
    clients.set(socket, { deviceId: device.id, alive: true });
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
    send(socket, { type: 'hello', seq: app.bus.seq, serverId: app.settings.get('serverId') });
  });
  const off = app.bus.on((events: ServerEvent[], seq) => {
    const text = JSON.stringify({ type: 'events', seq, events } satisfies ServerMessage);
    for (const [ws, c] of clients) {
      // Eşleşmesi kaldırılan cihazın bağlantısı da kapanır.
      if (events.some((e) => e.topic === 'devices' && e.id === c.deviceId)) {
        ws.close(4401, 'device');
        continue;
      }
      if (ws.readyState === ws.OPEN) ws.send(text);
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
      ws.ping();
    }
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
