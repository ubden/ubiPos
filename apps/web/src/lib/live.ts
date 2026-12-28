import type { FloorView, ServerEvent, ServerMessage, TableView, Topic } from '@ubipos/contracts';
import { create } from 'zustand';
import { queryClient } from './query.ts';

export type LinkState = 'connecting' | 'online' | 'offline';
export const useLink = create<{ state: LinkState; since: number; /** Sunucunun sürümü. */ version: string }>(() => ({ state: 'connecting', since: Date.now(), version: '' }));
const listeners = new Set<(e: ServerEvent) => void>();
/** Ses, titreşim ve anlık pencere isteyen olaylar için. */
export const onEvent = (fn: (e: ServerEvent) => void): (() => void) => {
  listeners.add(fn);
  return () => void listeners.delete(fn);
};

/** Bir konu değişince tazelenecek sorgular. Sorgu anahtarının ilk parçası konu adıdır. */
const ALSO: Partial<Record<Topic, string[]>> = { orders: ['delivery'], settings: ['bootstrap', 'payment-methods', 'registers'], users: ['bootstrap', 'roles'], devices: ['bootstrap'], cash: ['registers'], fiscal: ['bootstrap'], catalog: ['stations'] };
let pending = new Set<string>();
function refresh(key: string): void {
  pending.add(key);
  if (pending.size > 1) return;
  setTimeout(() => {
    const keys = pending;
    pending = new Set();
    for (const k of keys) void queryClient.invalidateQueries({ queryKey: k.split('/') });
  }, 30);
}
/** Başka cihazda değişen masa, plan yeniden istenmeden yerine konur. */
function applyFloor(changed: TableView[] | null): void {
  const queryKey = ['floor'];
  const old = queryClient.getQueryData<FloorView>(queryKey);
  // Yanıtı yoldaki istek daha eski olabilir; o zaman plan baştan istenir.
  if (!changed || !old || queryClient.isFetching({ queryKey })) return void queryClient.invalidateQueries({ queryKey });
  const byId = new Map(changed.map((t) => [t.id, t]));
  queryClient.setQueryData<FloorView>(queryKey, { ...old, tables: old.tables.map((t) => byId.get(t.id) ?? t) });
}
function apply(events: ServerEvent[]): void {
  for (const e of events) {
    if (e.topic === 'floor') {
      // Değişen masalar ayrı mesajla gelir.
    } else if (e.topic === 'orders' && e.id) {
      refresh(`orders/${e.id}`);
      refresh('orders/open');
    } else refresh(e.topic);
    for (const k of ALSO[e.topic] ?? []) refresh(k);
    if (e.type) for (const fn of listeners) fn(e);
  }
}

let socket: WebSocket | null = null;
let attempt = 0;
let seq = -1;
let serverId = '';
let beat: ReturnType<typeof setInterval> | null = null;
let lastSeen = 0;
let wanted = false;
const set = (state: LinkState) => useLink.getState().state !== state && useLink.setState({ state, since: Date.now() });

function open(): void {
  if (!wanted || socket) return;
  const ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`);
  socket = ws;
  ws.onmessage = (m) => {
    lastSeen = Date.now();
    const msg = JSON.parse(m.data as string) as ServerMessage;
    if (msg.type === 'hello') {
      attempt = 0;
      set('online');
      // Kopukken bir şey kaçtıysa her şey tazelenir.
      if (seq !== -1 && (msg.seq !== seq || msg.serverId !== serverId)) void queryClient.invalidateQueries();
      seq = msg.seq;
      serverId = msg.serverId;
      useLink.setState({ version: msg.version });
    } else if (msg.type === 'events') {
      seq = msg.seq;
      apply(msg.events);
    } else if (msg.type === 'floor') applyFloor(msg.tables);
  };
  ws.onclose = (e) => {
    if (socket !== ws) return;
    socket = null;
    if (e.code === 4401) void queryClient.invalidateQueries({ queryKey: ['bootstrap'] });
    if (!wanted) return;
    set('offline');
    setTimeout(open, Math.min(500 * 2 ** attempt++, 5000));
  };
  lastSeen = Date.now();
}
export function connect(): () => void {
  wanted = true;
  open();
  beat ??= setInterval(() => {
    // Uykudan uyanan telefonda soket açık görünüp ölü olabilir.
    if (socket?.readyState === WebSocket.OPEN) {
      if (Date.now() - lastSeen > 25_000) socket.close();
      else socket.send('ping');
    }
  }, 8000);
  const wake = () => {
    if (document.visibilityState !== 'visible') return;
    if (!socket) open();
    else if (socket.readyState === WebSocket.OPEN) socket.send('ping');
  };
  document.addEventListener('visibilitychange', wake);
  window.addEventListener('online', wake);
  return () => {
    wanted = false;
    document.removeEventListener('visibilitychange', wake);
    window.removeEventListener('online', wake);
    if (beat) clearInterval(beat);
    beat = null;
    socket?.close();
    socket = null;
  };
}
