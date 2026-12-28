import type { ServerMessage } from '@ubipos/contracts';
import { newId } from '@ubipos/core';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { WebSocket } from 'ws';
import { floorChanges } from '../src/kernel/realtime.ts';
import { type Client, type Harness, harness } from './helpers.ts';

let h: Harness;
let base: string;
beforeAll(async () => {
  h = await harness();
  await h.server.staff.listen({ port: 0, host: '127.0.0.1' });
  base = `ws://127.0.0.1:${(h.server.staff.server.address() as AddressInfo).port}/ws`;
});
afterAll(() => h.close());

function listen(c: Client): Promise<{ got: ServerMessage[]; ws: WebSocket; until: (fn: (m: ServerMessage) => boolean) => Promise<ServerMessage> }> {
  const got: ServerMessage[] = [];
  const ws = new WebSocket(base, { headers: { cookie: [...c.cookies].map(([k, v]) => `${k}=${v}`).join('; ') } });
  ws.on('message', (m) => got.push(JSON.parse(m.toString())));
  const until = async (fn: (m: ServerMessage) => boolean) => {
    for (let i = 0; i < 100; i++) {
      const hit = got.find(fn);
      if (hit) return hit;
      await new Promise((r) => setTimeout(r, 20));
    }
    throw new Error('beklenen haber gelmedi');
  };
  return new Promise((r, no) => ws.once('open', () => r({ got, ws, until })).once('error', no));
}
const tableIn = (id: string, busy: boolean) => (m: ServerMessage) => m.type === 'floor' && !!m.tables?.some((t) => t.id === id && !!t.order === busy);

test('masa başka cihazda dolunca ve kapanınca yalnız o masa anında gelir', async () => {
  const waiter = await h.staff('waiter', 'Elif', '1111');
  const a = await listen(waiter);
  const { tables } = await h.owner.get('/floor');
  const [t1, t2] = tables;
  // İlk değişiklikte cihazın elindeki plan bilinmez; baştan istenir.
  await h.owner.post('/orders', { id: newId(), type: 'dine_in', tableId: t2.id, guests: 1 });
  expect(await a.until((m) => m.type === 'floor')).toEqual({ type: 'floor', tables: null });

  const id = newId();
  await h.owner.post('/orders', { id, type: 'dine_in', tableId: t1.id, guests: 2 });
  const opened = await a.until(tableIn(t1.id, true));
  expect(opened.type === 'floor' && opened.tables?.map((t) => t.id)).toEqual([t1.id]);
  // Okunan plan da günceldir; önbellek eskiyi vermez.
  expect((await waiter.get('/floor')).tables.find((t: { id: string }) => t.id === t1.id).order.id).toBe(id);
  await h.owner.post(`/orders/${id}/cancel`, { reason: 'Deneme' });
  await a.until(tableIn(t1.id, false));
  a.ws.close();
});
test('giriş yapmamış cihaza masa bilgisi gitmez', async () => {
  const waiter = await h.staff('waiter', 'Can', '4444');
  await waiter.post('/auth/logout');
  const a = await listen(waiter);
  const { tables } = await h.owner.get('/floor');
  await h.owner.post('/orders', { id: newId(), type: 'dine_in', tableId: tables[4].id, guests: 1 });
  await a.until((m) => m.type === 'events');
  await new Promise((r) => setTimeout(r, 100));
  expect(a.got.some((m) => m.type === 'floor')).toBe(false);
  a.ws.close();
});
test('masa eklenir veya bölüm değişirse plan baştan istenir', () => {
  const t = (id: string, x = 0) => ({ id, x }) as never;
  let v = { areas: [], decor: [], tables: [t('a'), t('b')] };
  const c = floorChanges(() => v);
  expect(c.next()).toBeNull();
  expect(c.next()).toEqual([]);
  v = { ...v, tables: [t('a'), t('b', 5)] };
  expect(c.next()).toEqual([t('b', 5)]);
  v = { ...v, tables: [t('a')] };
  expect(c.next()).toBeNull();
});
