import type { FloorPlanInput } from '@ubipos/contracts';
import { newId } from '@ubipos/core';

/** Masa planı editörünün hesapları. Yan etkisizdir; ekran yalnız sonucu çizer. */
export const GRID = 8;
/** Yan yana iki masanın sandalyeleri birbirine değmesin diye bırakılan boşluk. */
export const GAP = 64;
/** Sandalye payı: masa bölgenin kenarına bundan fazla yaklaşmaz. */
export const EDGE = 24;
export const MAX_SIZE = 6000;

export interface Box { x: number; y: number; w: number; h: number; rotation: number }
export type TableShape = FloorPlanInput['tables'][number]['shape'];
export type DecorKind = FloorPlanInput['decor'][number]['kind'];
export interface PlanTable extends Box { id: string; name: string; seats: number; shape: TableShape }
export interface PlanDecor extends Box { id: string; kind: DecorKind; label: string | null }
export type PlanItem = PlanTable | PlanDecor;
export interface Plan { width: number; height: number; tables: PlanTable[]; decor: PlanDecor[] }
export interface Rect { x0: number; y0: number; x1: number; y1: number }
/** Hizalama çizgisi: `x` dikey çizgidir. */
export interface Guide { axis: 'x' | 'y'; at: number; from: number; to: number }

export const isTable = (i: PlanItem): i is PlanTable => 'shape' in i;
export const itemsOf = (p: Plan): PlanItem[] => [...p.decor, ...p.tables];
export const snap = (v: number): number => Math.round(v / GRID) * GRID;
const tidy = (v: number) => Math.round(v * 100) / 100;
const rad = (deg: number) => (deg * Math.PI) / 180;
export const turn = (deg: number): number => ((Math.round(deg) % 360) + 360) % 360;
/** Eşit kenarlı kalan şekiller. */
export const isEven = (i: PlanItem): boolean => (isTable(i) ? i.shape === 'square' || i.shape === 'round' : i.kind === 'plant');

/** Döndürülmüş öğenin kapladığı dik dörtgen. */
export function bounds(b: Box): Rect {
  const c = Math.abs(Math.cos(rad(b.rotation)));
  const s = Math.abs(Math.sin(rad(b.rotation)));
  const w = (b.w * c + b.h * s) / 2;
  const h = (b.w * s + b.h * c) / 2;
  const cx = b.x + b.w / 2;
  const cy = b.y + b.h / 2;
  return { x0: tidy(cx - w), y0: tidy(cy - h), x1: tidy(cx + w), y1: tidy(cy + h) };
}
export function union(rects: Rect[]): Rect | null {
  if (!rects.length) return null;
  return { x0: Math.min(...rects.map((r) => r.x0)), y0: Math.min(...rects.map((r) => r.y0)), x1: Math.max(...rects.map((r) => r.x1)), y1: Math.max(...rects.map((r) => r.y1)) };
}
export const touches = (a: Rect, b: Rect, gap = 0): boolean => a.x0 < b.x1 + gap && a.x1 > b.x0 - gap && a.y0 < b.y1 + gap && a.y1 > b.y0 - gap;

export function mapItems(p: Plan, ids: ReadonlySet<string>, fn: <T extends PlanItem>(i: T) => T): Plan {
  return { ...p, tables: p.tables.map((t) => (ids.has(t.id) ? fn(t) : t)), decor: p.decor.map((d) => (ids.has(d.id) ? fn(d) : d)) };
}
export const removeItems = (p: Plan, ids: ReadonlySet<string>): Plan => ({ ...p, tables: p.tables.filter((t) => !ids.has(t.id)), decor: p.decor.filter((d) => !ids.has(d.id)) });
/** Taşan öğeler için bölge büyür; masa hiçbir zaman planın dışında kalmaz. */
export function grow(p: Plan): Plan {
  const all = union(itemsOf(p).map(bounds));
  if (!all) return p;
  const width = Math.min(MAX_SIZE, Math.max(p.width, snap(all.x1 + EDGE + GRID / 2)));
  const height = Math.min(MAX_SIZE, Math.max(p.height, snap(all.y1 + EDGE + GRID / 2)));
  return width === p.width && height === p.height ? p : { ...p, width, height };
}
export const moveItems = (p: Plan, ids: ReadonlySet<string>, dx: number, dy: number): Plan => mapItems(p, ids, (i) => ({ ...i, x: Math.round(i.x + dx), y: Math.round(i.y + dy) }));

function snapAxis(lo: number, hi: number, d: number, lines: number[], threshold: number): number {
  let best: number | null = null;
  for (const line of lines) {
    for (const p of [lo, (lo + hi) / 2, hi]) {
      const off = line - (p + d);
      if (Math.abs(off) <= threshold && (best === null || Math.abs(off) < Math.abs(best))) best = off;
    }
  }
  return Math.max(best === null ? snap(lo + d) - lo : d + best, EDGE - lo);
}
/** Sürüklenen seçim önce komşu masaların kenar ve ortasına, yakında kimse yoksa ızgaraya oturur. */
export function snapMove(moving: Rect, others: Rect[], dx: number, dy: number, threshold: number): { dx: number; dy: number; guides: Guide[] } {
  const linesOf = (a: 'x' | 'y') => others.flatMap((o) => (a === 'x' ? [o.x0, (o.x0 + o.x1) / 2, o.x1] : [o.y0, (o.y0 + o.y1) / 2, o.y1]));
  const x = snapAxis(moving.x0, moving.x1, dx, linesOf('x'), threshold);
  const y = snapAxis(moving.y0, moving.y1, dy, linesOf('y'), threshold);
  const m: Rect = { x0: moving.x0 + x, x1: moving.x1 + x, y0: moving.y0 + y, y1: moving.y1 + y };
  const guides: Guide[] = [];
  for (const axis of ['x', 'y'] as const) {
    const [lo, hi, side0, side1] = axis === 'x' ? (['x0', 'x1', 'y0', 'y1'] as const) : (['y0', 'y1', 'x0', 'x1'] as const);
    for (const at of new Set([m[lo], (m[lo] + m[hi]) / 2, m[hi]])) {
      const hit = others.filter((o) => [o[lo], (o[lo] + o[hi]) / 2, o[hi]].some((v) => Math.abs(v - at) < 0.5));
      if (hit.length) guides.push({ axis, at, from: Math.min(m[side0], ...hit.map((o) => o[side0])), to: Math.max(m[side1], ...hit.map((o) => o[side1])) });
    }
  }
  return { dx: x, dy: y, guides };
}

/** Tutamaç yönü: köşede ikisi de dolu, kenarda biri 0. */
export interface Handle { hx: -1 | 0 | 1; hy: -1 | 0 | 1 }
export const minSize = (i: PlanItem): { w: number; h: number } => (isTable(i) ? { w: 56, h: 48 } : i.kind === 'wall' || i.kind === 'door' ? { w: 24, h: 8 } : { w: 32, h: 32 });
/** Karşı kenar yerinde kalır; döndürülmüş masada da imleç tutamacı izler. */
export function resize<T extends PlanItem>(b: T, { hx, hy }: Handle, dx: number, dy: number): T {
  const c = Math.cos(rad(b.rotation));
  const s = Math.sin(rad(b.rotation));
  const min = minSize(b);
  let w = hx ? Math.max(min.w, snap(b.w + hx * (dx * c + dy * s))) : b.w;
  let h = hy ? Math.max(min.h, snap(b.h + hy * (dy * c - dx * s))) : b.h;
  if (isEven(b)) w = h = Math.max(hx ? w : min.w, hy ? h : min.h);
  const sx = (hx * (w - b.w)) / 2;
  const sy = (hy * (h - b.h)) / 2;
  const cx = b.x + b.w / 2 + sx * c - sy * s;
  const cy = b.y + b.h / 2 + sx * s + sy * c;
  return { ...b, w, h, x: Math.round(cx - w / 2), y: Math.round(cy - h / 2) };
}
/** Orta noktası yerinde kalarak boyutlanır. */
export function setSize<T extends PlanItem>(b: T, w: number, h: number): T {
  const min = minSize(b);
  const nw = Math.max(min.w, w);
  const nh = isEven(b) ? nw : Math.max(min.h, h);
  return { ...b, w: nw, h: nh, x: Math.round(b.x + (b.w - nw) / 2), y: Math.round(b.y + (b.h - nh) / 2) };
}
/** Üstteki döndürme tutamacı imleci izler, 15 derecede bir durur. */
export function angleTo(b: Box, px: number, py: number, step = 15): number {
  const a = (Math.atan2(py - (b.y + b.h / 2), px - (b.x + b.w / 2)) * 180) / Math.PI + 90;
  return turn(Math.round(a / step) * step);
}

export type Edge = 'left' | 'center' | 'right' | 'top' | 'middle' | 'bottom';
export function align(p: Plan, ids: ReadonlySet<string>, edge: Edge): Plan {
  const all = union(itemsOf(p).filter((i) => ids.has(i.id)).map(bounds));
  if (!all) return p;
  return mapItems(p, ids, (i) => {
    const b = bounds(i);
    const dx = edge === 'left' ? all.x0 - b.x0 : edge === 'right' ? all.x1 - b.x1 : edge === 'center' ? (all.x0 + all.x1 - b.x0 - b.x1) / 2 : 0;
    const dy = edge === 'top' ? all.y0 - b.y0 : edge === 'bottom' ? all.y1 - b.y1 : edge === 'middle' ? (all.y0 + all.y1 - b.y0 - b.y1) / 2 : 0;
    return { ...i, x: Math.round(i.x + dx), y: Math.round(i.y + dy) };
  });
}
/** Baştaki ve sondaki yerinde kalır, aradakiler eşit boşlukla dizilir. Üst üste binenler açılır. */
export function distribute(p: Plan, ids: ReadonlySet<string>, axis: 'x' | 'y'): Plan {
  const [lo, hi] = axis === 'x' ? (['x0', 'x1'] as const) : (['y0', 'y1'] as const);
  const list = itemsOf(p).filter((i) => ids.has(i.id)).map((i) => ({ id: i.id, b: bounds(i) })).sort((a, b) => a.b[lo] + a.b[hi] - b.b[lo] - b.b[hi]);
  if (list.length < 3) return p;
  const start = (list[0] as (typeof list)[number]).b[lo];
  const free = Math.max(...list.map((i) => i.b[hi])) - start - list.reduce((a, i) => a + i.b[hi] - i.b[lo], 0);
  const gap = free < 0 ? GAP / 2 : free / (list.length - 1);
  const shift = new Map<string, number>();
  let at = start;
  for (const i of list) {
    shift.set(i.id, at - i.b[lo]);
    at += i.b[hi] - i.b[lo] + gap;
  }
  return mapItems(p, ids, (i) => ({ ...i, [axis]: Math.round(i[axis] + (shift.get(i.id) ?? 0)) }));
}

/** Yeni masanın kişi sayısı. */
export const SEATS: Record<TableShape, number> = { square: 4, round: 4, rect: 6, booth: 6, bar: 6 };
const DECOR: Record<DecorKind, { w: number; h: number }> = { wall: { w: 320, h: 16 }, door: { w: 96, h: 16 }, counter: { w: 280, h: 88 }, plant: { w: 72, h: 72 }, text: { w: 200, h: 48 } };
export const SHAPES = Object.keys(SEATS) as TableShape[];
export const DECORS = Object.keys(DECOR) as DecorKind[];

/** Sandalyelerin üst üste binmeyeceği ölçü. */
export function sizeForSeats(shape: TableShape, seats: number): { w: number; h: number } {
  const n = Math.min(seats, 24);
  const chair = 38;
  const up = (v: number) => Math.ceil(v / GRID) * GRID;
  const side = shape === 'bar' ? n : shape === 'booth' ? Math.ceil(n / 2) : Math.ceil((n - (n >= 4 ? (n % 2 ? 1 : 2) : n % 2)) / 2);
  const len = up((side + 1) * chair);
  const even = Math.max(n <= 2 ? 96 : 120, shape === 'round' ? up((n * chair) / Math.PI - 22) : len);
  if (shape === 'square' || shape === 'round') return { w: even, h: even };
  return shape === 'bar' ? { w: Math.max(96, len), h: 72 } : { w: Math.max(n <= 4 ? 160 : 208, len), h: 120 };
}
/** Eklenmeye hazır yeni öğe; yeri ayrıca verilir. */
export const newItem = (kind: TableShape | DecorKind, name: string): PlanItem =>
  kind in SEATS
    ? { id: newId(), name, seats: SEATS[kind as TableShape], shape: kind as TableShape, x: 0, y: 0, ...sizeForSeats(kind as TableShape, SEATS[kind as TableShape]), rotation: 0 }
    : { id: newId(), kind: kind as DecorKind, label: name || null, x: 0, y: 0, ...DECOR[kind as DecorKind], rotation: 0 };
/** Kişi artınca masa gerekirse büyür, elle verilen ölçü küçültülmez. */
export function withSeats(t: PlanTable, seats: number): PlanTable {
  const need = sizeForSeats(t.shape, seats);
  const tall = t.h > t.w;
  const [w, h] = tall ? [t.w, Math.max(t.h, need.w)] : [Math.max(t.w, need.w), t.h];
  return { ...setSize(t, w, h), seats };
}
export function withShape(t: PlanTable, shape: TableShape): PlanTable {
  const need = sizeForSeats(shape, t.seats);
  return setSize({ ...t, shape }, shape === t.shape ? t.w : need.w, shape === t.shape ? t.h : need.h);
}

const SPLIT = /^(.*?)(\d+)$/;
export const sameName = (a: string, b: string) => a.trim().toLocaleLowerCase() === b.trim().toLocaleLowerCase();
/**
 * Sıradaki masa adları: "B12" → "B13", "05" → "06", "VIP" → "VIP 2".
 * `after` yoksa bölgedeki en büyük numaradan devam eder.
 */
export function nextNames(count: number, taken: readonly string[], mine: readonly string[], after?: string): string[] {
  const used = new Set(taken.map((n) => n.trim().toLocaleLowerCase()));
  let from = after;
  if (from === undefined) {
    const nums = mine.flatMap((n) => {
      const m = SPLIT.exec(n);
      return m ? [{ n, prefix: m[1] as string, v: Number(m[2]) }] : [];
    });
    const groups = [...Map.groupBy(nums, (x) => x.prefix).values()].sort((a, b) => b.length - a.length);
    from = groups[0]?.reduce((a, b) => (b.v > a.v ? b : a)).n ?? '0';
  }
  const m = SPLIT.exec(from);
  const prefix = m ? (m[1] as string) : from ? `${from} ` : '';
  const width = m?.[2]?.startsWith('0') && m[2].length > 1 ? m[2].length : 0;
  let v = m ? Number(m[2]) : 1;
  return Array.from({ length: count }, () => {
    let name: string;
    do name = `${prefix}${String(++v).padStart(width, '0')}`;
    while (used.has(name.toLocaleLowerCase()));
    used.add(name.toLocaleLowerCase());
    return name;
  });
}
const natural = (a: string, b: string) => a.localeCompare(b, undefined, { numeric: true });
/** Kopyalar yeni kimlik ve sıradaki numaraları alır. */
export function cloneItems(items: readonly PlanItem[], dx: number, dy: number, taken: readonly string[]): PlanItem[] {
  const tables = items.filter(isTable).sort((a, b) => natural(a.name, b.name));
  const names = nextNames(tables.length, taken, [], tables.at(-1)?.name ?? '0');
  const nameOf = new Map(tables.map((t, i) => [t.id, names[i] as string]));
  return items.map((i) => ({ ...i, id: newId(), x: i.x + dx, y: i.y + dy, ...(isTable(i) ? { name: nameOf.get(i.id) as string } : {}) }));
}
export const addItems = (p: Plan, items: readonly PlanItem[]): Plan => grow({ ...p, tables: [...p.tables, ...items.filter(isTable)], decor: [...p.decor, ...items.filter((i): i is PlanDecor => !isTable(i))] });

/** Bir sıraya kaç masa: dikdörtgene tam bölünen en dengeli sayı. */
export function columnsFor(count: number, max: number): number {
  const even = Array.from({ length: max }, (_, i) => i + 1).filter((c) => count % c === 0 && c >= count / c && (count / c > 1 || count <= 5));
  return even[0] ?? Math.max(1, Math.min(max, Math.ceil(Math.sqrt(count * 1.5))));
}
export const maxColumns = (width: number, w: number): number => Math.max(1, Math.floor((width - 2 * GAP + GAP) / (w + GAP)));
/** Sıralı masalar; var olanların altına, boş bölgede sol üste dizilir. */
export function gridTables(p: Plan, o: { shape: TableShape; seats: number; columns: number; names: readonly string[] }): PlanTable[] {
  const { w, h } = sizeForSeats(o.shape, o.seats);
  const all = union(itemsOf(p).map(bounds));
  const top = all ? snap(all.y1 + GAP) : GAP;
  return o.names.map((name, i) => ({ id: newId(), name, seats: o.seats, shape: o.shape, x: GAP + (i % o.columns) * (w + GAP), y: top + Math.floor(i / o.columns) * (h + GAP), w, h, rotation: 0 }));
}
/** Yeni öğe görünen alanda soldan sağa ilk boş yere konur; yer yoksa planın altına. */
export function freeSpot(p: Plan, size: { w: number; h: number }, view: Rect): { x: number; y: number } {
  const taken = itemsOf(p).map(bounds);
  const x0 = Math.max(GAP, Math.ceil(view.x0 / GRID) * GRID + EDGE);
  const y0 = Math.max(GAP, Math.ceil(view.y0 / GRID) * GRID + EDGE);
  for (let y = y0; y + size.h <= view.y1 - EDGE / 2; y += GRID) {
    for (let x = x0; x + size.w <= view.x1 - EDGE / 2; x += GRID) {
      if (!taken.some((t) => touches({ x0: x, y0: y, x1: x + size.w, y1: y + size.h }, t, GAP))) return { x, y };
    }
  }
  const all = union(taken);
  return { x: GAP, y: all ? snap(all.y1 + GAP) : GAP };
}

/** Aynı adı taşıyan ve adsız masalar; kaydetmeden önce gösterilir. */
export function nameProblems(p: Plan): Map<string, 'empty' | 'twice'> {
  const seen = new Map<string, string>();
  const out = new Map<string, 'empty' | 'twice'>();
  for (const t of p.tables) {
    const key = t.name.trim().toLocaleLowerCase();
    const first = seen.get(key);
    if (!key) out.set(t.id, 'empty');
    else if (first) out.set(first, 'twice').set(t.id, 'twice');
    else seen.set(key, t.id);
  }
  return out;
}
const FIELDS = ['id', 'x', 'y', 'w', 'h', 'rotation', 'name', 'seats', 'shape', 'kind', 'label'] as const;
/** Öğelerin sırası önemsizdir; sunucu masaları ada göre sıralı verir. */
export function samePlan(a: Plan, b: Plan): boolean {
  const key = (p: Plan) => JSON.stringify([p.width, p.height, itemsOf(p).map((i) => FIELDS.map((f) => (i as unknown as Record<string, unknown>)[f] ?? null)).sort((x, y) => String(x[0]).localeCompare(String(y[0])))]);
  return a === b || key(a) === key(b);
}
