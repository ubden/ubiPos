import type { Bootstrap, LineModifier, OrderLineView, OrderView } from '@ubipos/contracts';
import { dueTotals, newId, type OrderType } from '@ubipos/core';
import { useQuery } from '@tanstack/react-query';
import { useMemo } from 'react';
import { create } from 'zustand';
import { ApiError, api } from './api.ts';
import { useLink } from './live.ts';
import { queryClient } from './query.ts';
import { showError } from './toast.ts';

/**
 * Sipariş ekranı sunucuyu beklemez: dokunuş hemen görünür, komut arkada sırayla gider.
 * Komutlar tekrarlanabilir yazılır (satır kimliği sabit, adet mutlak), bu yüzden bağlantı kopunca güvenle yeniden denenir.
 */
interface Op {
  /** Aynı anahtarlı bekleyen komutun yerine geçer (art arda adet değişimi). */
  key?: string;
  apply: (o: OrderView) => OrderView;
  run: (id: string) => Promise<OrderView>;
}
export interface OrderSeed { id: string; type: OrderType; tableId?: string; tableName?: string; customerId?: string; guests?: number }

const useQueues = create<Record<string, Op[]>>(() => ({}));
/** Aynı masayı iki garson aynı anda açtıysa ikinci cihaz ilk adisyona geçer. */
export const useAlias = create<Record<string, string>>(() => ({}));
const running = new Set<string>();
/** Sunucuya gitmeyi bekleyen dokunuş var mı? */
export const sending = (): boolean => Object.values(useQueues.getState()).some((q) => q.length > 0);
const real = (id: string) => useAlias.getState()[id] ?? id;

export function putOrder(r: OrderView): void {
  queryClient.setQueryData<OrderView>(['orders', r.id], (old) => (old && old.version > r.version ? old : r));
}
export function enqueue(id: string, op: Op): void {
  const list = useQueues.getState()[id] ?? [];
  const last = list.at(-1);
  const replace = op.key && last?.key === op.key && !(running.has(id) && list.length === 1);
  useQueues.setState({ [id]: replace ? [...list.slice(0, -1), op] : [...list, op] });
  void drain(id);
}
async function drain(id: string): Promise<void> {
  if (running.has(id)) return;
  running.add(id);
  try {
    for (;;) {
      const op = useQueues.getState()[id]?.[0];
      if (!op) break;
      let drop = true;
      try {
        const r = await op.run(real(id));
        if (r.id !== real(id)) useAlias.setState({ [id]: r.id });
        putOrder(r);
      } catch (e) {
        if (e instanceof ApiError && e.code === 'OFFLINE') {
          // Bağlantı gelene kadar komut sırada bekler; ekranda "gönderiliyor" görünür.
          drop = false;
          await online();
        } else {
          showError(e);
          await queryClient.invalidateQueries({ queryKey: ['orders', real(id)] });
        }
      }
      if (drop) useQueues.setState((s) => ({ [id]: (s[id] ?? []).slice(1) }));
    }
  } finally {
    running.delete(id);
  }
}
const online = () => new Promise<void>((resolve) => {
  if (useLink.getState().state === 'online') return void setTimeout(resolve, 1500);
  const stop = useLink.subscribe((s) => {
    if (s.state !== 'online') return;
    stop();
    resolve();
  });
});
/** Bekleyen dokunuşlar bitince devam eder; ödeme ve taşıma güncel adisyonla yapılır. */
export async function settled(id: string): Promise<string> {
  while (useQueues.getState()[id]?.length) {
    await new Promise<void>((resolve) => {
      const stop = useQueues.subscribe((s) => {
        if (s[id]?.length) return;
        stop();
        resolve();
      });
    });
  }
  return real(id);
}

const blank = (s: OrderSeed): OrderView => ({
  id: s.id, number: 0, type: s.type, status: 'open', source: 'staff', tableId: s.tableId ?? null, tableName: s.tableName ?? null, customer: null, waiter: null, guests: s.guests ?? 0, note: '', discount: null, discountReason: null,
  billRequestedAt: null, openedAt: Date.now(), version: 0, lines: [], due: dueTotals({ discount: null }, []), paid: 0, remaining: 0, openBillId: null, payments: [], heldCourses: [],
});
const me = (): string | null => queryClient.getQueryData<Bootstrap>(['bootstrap'])?.user?.id ?? null;
/**
 * Gönderilmemiş satırlar: `own` kişinin kendi ekledikleri, `others` aynı masada başkasının yazdıkları, `next` "Gönder" ile gidecekler,
 * `goods` onların ürün olanları. Teslimat ücreti (ürünsüz satır) kimin yazdığına bakılmadan ürünlerle birlikte gider.
 */
export function draftsOf(o: OrderView): { own: OrderLineView[]; others: OrderLineView[]; next: OrderLineView[]; goods: OrderLineView[] } {
  const user = me();
  const all = o.lines.filter((l) => l.status === 'draft');
  const own = all.filter((l) => !l.productId || !l.createdBy || l.createdBy === user);
  const next = own.some((l) => l.productId) ? own : all;
  return { own, others: all.filter((l) => !own.includes(l)), next, goods: next.filter((l) => l.productId) };
}
const total = (o: OrderView): OrderView => {
  const due = dueTotals(o, o.lines);
  return { ...o, due, remaining: due.total - o.paid };
};

export function useOrder(id: string, seed?: OrderSeed): { order: OrderView | undefined; pending: number; exists: boolean; error: unknown } {
  const alias = useAlias((s) => s[id]) ?? id;
  const ops = useQueues((s) => s[id]);
  const cached = queryClient.getQueryData<OrderView>(['orders', alias]);
  const q = useQuery({
    queryKey: ['orders', alias],
    queryFn: async () => {
      const r = await api.get<OrderView>(`/orders/${alias}`);
      const old = queryClient.getQueryData<OrderView>(['orders', alias]);
      return old && old.version > r.version ? old : r;
    },
    enabled: !seed || !!cached, staleTime: 5000,
  });
  const base = q.data ?? (seed ? blank(seed) : undefined);
  const order = useMemo(() => {
    if (!base || !ops?.length) return base;
    return total(ops.reduce((o, op) => op.apply(o), base));
  }, [base, ops]);
  return { order, pending: ops?.length ?? 0, exists: !!q.data, error: q.error };
}

export interface NewLine { productId: string; portionId: string; name: string; portionName: string | null; unitPrice: number; openPrice?: boolean; qty: number; modifiers: LineModifier[]; note: string; course: number }
export const openOp = (seed: OrderSeed): Op => ({
  apply: (o) => o,
  run: () => api.post<OrderView>('/orders', { id: seed.id, type: seed.type, ...(seed.tableId ? { tableId: seed.tableId } : {}), ...(seed.customerId ? { customerId: seed.customerId } : {}), guests: seed.guests ?? 0 }),
});
const mapLine = (o: OrderView, id: string, fn: (l: OrderLineView) => OrderLineView): OrderView => ({ ...o, lines: o.lines.map((l) => (l.id === id ? fn(l) : l)) });
const same = (a: LineModifier[], b: LineModifier[]) => a.length === b.length && a.every((x) => b.some((y) => y.id === x.id && y.qty === x.qty));

/** Aynı ürüne yeniden basmak yeni satır açmaz, adedi artırır. */
export function addLine(id: string, order: OrderView, n: NewLine): void {
  const twin = draftsOf(order).own.find((l) => l.productId === n.productId && l.portionId === n.portionId && l.note === n.note && l.unitPrice === n.unitPrice && l.course === n.course && !l.comped && l.discount === 0 && same(l.modifiers, n.modifiers));
  if (twin) {
    setLine(id, twin, { qty: twin.qty + n.qty });
    return;
  }
  const lineId = newId();
  const line: OrderLineView = { id: lineId, productId: n.productId, portionId: n.portionId, name: n.name, portionName: n.portionName, unitPrice: n.unitPrice, listPrice: null, qty: n.qty, voidedQty: 0, billedQty: 0, comped: false, discount: 0, modifiers: n.modifiers, note: n.note, course: n.course, status: 'draft', sentAt: null, createdBy: me(), createdAt: Date.now(), kitchen: null };
  enqueue(id, {
    apply: (o) => (o.lines.some((l) => l.id === lineId) ? o : { ...o, billRequestedAt: null, lines: [...o.lines, line] }),
    run: (oid) => api.post<OrderView>(`/orders/${oid}/lines`, { lines: [{ id: lineId, productId: n.productId, portionId: n.portionId, qty: n.qty, modifiers: n.modifiers.map((m) => ({ id: m.id, qty: m.qty })), note: n.note, course: n.course, ...(n.openPrice ? { price: n.unitPrice } : {}) }] }),
  });
}
export interface LineEdit { qty?: number; note?: string; course?: number; portionId?: string; portionName?: string | null; unitPrice?: number; modifiers?: LineModifier[] }
export function setLine(id: string, line: OrderLineView, e: LineEdit): void {
  const onlyQty = Object.keys(e).length === 1 && e.qty !== undefined;
  enqueue(id, {
    ...(onlyQty ? { key: `qty:${line.id}` } : {}),
    apply: (o) => mapLine(o, line.id, (l) => (l.status === 'draft' ? { ...l, ...e } : l)),
    run: (oid) => api.patch<OrderView>(`/orders/${oid}/lines/${line.id}`, {
      ...(e.qty === undefined ? {} : { qty: e.qty }), ...(e.note === undefined ? {} : { note: e.note }), ...(e.course === undefined ? {} : { course: e.course }), ...(e.portionId ? { portionId: e.portionId } : {}),
      ...(e.modifiers ? { modifiers: e.modifiers.map((m) => ({ id: m.id, qty: m.qty })) } : {}),
    }),
  });
}
/** Gönderilmemiş satır iz bırakmadan silinir; gönderilmiş satırda sunucu yetki ve neden ister. */
export const removeDraft = (id: string, line: OrderLineView): void => enqueue(id, {
  apply: (o) => ({ ...o, lines: o.lines.filter((l) => l.id !== line.id || l.status !== 'draft') }),
  run: (oid) => api.post<OrderView>(`/orders/${oid}/lines/${line.id}/void`, { reason: '-' }).catch((e) => {
    // Yeniden denemede satır çoktan silinmiş olabilir.
    if (e instanceof ApiError && e.code === 'NOT_FOUND') return api.get<OrderView>(`/orders/${oid}`);
    throw e;
  }),
});
export const sendDrafts = (id: string, hold: boolean): void => enqueue(id, {
  apply: (o) => ({ ...o, lines: o.lines.map((l) => (draftsOf(o).next.includes(l) ? { ...l, status: hold ? ('held' as const) : ('sent' as const), kitchen: hold ? ('held' as const) : ('new' as const), sentAt: hold ? null : Date.now() } : l)) }),
  run: (oid) => api.post<OrderView>(`/orders/${oid}/send`, { hold }),
});
