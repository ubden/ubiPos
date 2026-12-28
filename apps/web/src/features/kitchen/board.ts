import type { KitchenTicketView } from '@ubipos/contracts';

export type Tone = 'fresh' | 'warn' | 'late';
export const tone = (ms: number, s: { warnAfterMin: number; lateAfterMin: number } | undefined): Tone => {
  const min = ms / 60_000;
  return !s || min < s.warnAfterMin ? 'fresh' : min < s.lateAfterMin ? 'warn' : 'late';
};
export const openItems = (k: KitchenTicketView) => k.items.filter((i) => !i.done && i.qty - (i.voided ?? 0) > 0);

/** Fişleri eskiden yeniye, her seferinde en kısa sütuna koyar; boşluk kalmaz, sıra bozulmaz. */
export function place(list: readonly KitchenTicketView[], cols: number): KitchenTicketView[][] {
  const out = Array.from({ length: cols }, () => ({ h: 0, list: [] as KitchenTicketView[] }));
  for (const k of list) {
    const h = 4.5 + (k.order.note ? 1.2 : 0) + k.items.reduce((a, i) => a + 1.4 + i.modifiers.length * 0.8 + (i.note ? 0.8 : 0), 0);
    const best = out.reduce((a, b) => (b.h < a.h - 0.01 ? b : a));
    best.list.push(k);
    best.h += h;
  }
  return out.map((c) => c.list);
}

/** Aynı ürünü bir kerede pişirmek için tüm fişlerdeki kalan adetler. */
export function itemTotals(list: readonly KitchenTicketView[]): { key: string; name: string; detail: string; qty: number }[] {
  const by = new Map<string, { key: string; name: string; detail: string; qty: number }>();
  for (const k of list) {
    if (k.kind !== 'order') continue;
    for (const i of openItems(k)) {
      const detail = [i.portion, ...i.modifiers].filter(Boolean).join(', ');
      const key = `${i.name}|${detail}`;
      const x = by.get(key) ?? { key, name: i.name, detail, qty: 0 };
      by.set(key, { ...x, qty: x.qty + i.qty - (i.voided ?? 0) });
    }
  }
  return [...by.values()].sort((a, b) => b.qty - a.qty || a.name.localeCompare(b.name));
}
