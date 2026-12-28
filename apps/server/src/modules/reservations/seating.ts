/** Masa önerisi: saf hesap, veritabanına dokunmaz. */
export interface Seat { id: string; areaId: string; name: string; seats: number; shape: string; x: number; y: number; w: number; h: number; rotation: number }

/** Aralarındaki boşluk bundan azsa iki masa yan yana çekilebilir (plan birimi; bir masa yaklaşık 120). */
const REACH = 100;
const MAX_TABLES = 6;
/** Çok büyük planda deneme sayısı sınırlı kalsın. */
const MAX_SETS = 20_000;
/** Sabit oturma yerleri birleştirilmez. */
const FIXED = ['booth', 'bar'];

const byName = (a: Seat, b: Seat) => a.name.localeCompare(b.name, undefined, { numeric: true });

/** Döndürülmüş masanın kapladığı dik kutu. */
function box(t: Seat) {
  const a = (t.rotation * Math.PI) / 180;
  const w = Math.abs(t.w * Math.cos(a)) + Math.abs(t.h * Math.sin(a));
  const h = Math.abs(t.w * Math.sin(a)) + Math.abs(t.h * Math.cos(a));
  const cx = t.x + t.w / 2;
  const cy = t.y + t.h / 2;
  return { x0: cx - w / 2, y0: cy - h / 2, x1: cx + w / 2, y1: cy + h / 2 };
}
/** Yan yana veya alt alta duran iki masa; çapraz duranlar komşu sayılmaz. */
export function adjacent(a: Seat, b: Seat): boolean {
  if (a.areaId !== b.areaId || FIXED.includes(a.shape) || FIXED.includes(b.shape)) return false;
  const p = box(a);
  const q = box(b);
  const gapX = Math.max(p.x0, q.x0) - Math.min(p.x1, q.x1);
  const gapY = Math.max(p.y0, q.y0) - Math.min(p.y1, q.y1);
  return Math.min(gapX, gapY) < 0 && Math.max(gapX, gapY) <= REACH;
}
function spread(ts: Seat[]): number {
  const b = ts.map(box);
  return Math.max(...b.map((x) => x.x1)) - Math.min(...b.map((x) => x.x0)) + Math.max(...b.map((x) => x.y1)) - Math.min(...b.map((x) => x.y0));
}

/** Boş masalardan en uygunu: önce en az yer artan tek masa, yoksa en az sayıda komşu masa. Uygun yer yoksa boş liste. */
export function suggestTables(free: Seat[], guests: number): string[] {
  const list = [...free].sort(byName);
  const single = list.filter((t) => t.seats >= guests).sort((a, b) => a.seats - b.seats || Number(a.shape === 'bar') - Number(b.shape === 'bar'))[0];
  if (single) return [single.id];

  const near = list.map((a) => list.flatMap((b, i) => (a !== b && adjacent(a, b) ? [i] : [])));
  const seats = (set: number[]) => set.reduce((n, i) => n + (list[i] as Seat).seats, 0);
  let level = list.map((_, i) => [i]);
  for (let size = 2; size <= MAX_TABLES; size++) {
    const seen = new Set<string>();
    const next: number[][] = [];
    for (const set of level) {
      for (const j of new Set(set.flatMap((i) => near[i] ?? []))) {
        if (set.includes(j)) continue;
        const grown = [...set, j].sort((a, b) => a - b);
        const key = grown.join();
        if (seen.has(key) || seen.size >= MAX_SETS) continue;
        seen.add(key);
        next.push(grown);
      }
    }
    const fits = next.filter((s) => seats(s) >= guests).map((s) => ({ s, over: seats(s) - guests, spread: spread(s.map((i) => list[i] as Seat)) }));
    const best = fits.sort((a, b) => a.over - b.over || a.spread - b.spread)[0];
    if (best) return best.s.map((i) => (list[i] as Seat).id);
    level = next;
  }
  return [];
}
