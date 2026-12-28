import clsx from 'clsx';
import { Maximize, Minus, Plus, RotateCw, Users } from 'lucide-react';
import { memo, type PointerEvent as Press, type ReactNode, type Ref, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { IconButton } from '../../ui/index.ts';
import { angleTo, bounds, type Guide, grow, type Handle, isEven, isTable, itemsOf, mapItems, moveItems, type Plan, type PlanItem, type Rect, resize, snapMove, touches, union } from './editor-geometry.ts';
import { Decor } from './floor-page.tsx';
import { Chairs, tileRadius } from './table-tile.tsx';

export interface CanvasApi {
  /** Ekranda görünen bölüm, plan ölçüsüyle. */
  view: () => Rect;
  reveal: (r: Rect) => void;
  /** Şekil düğmesinden plana sürükleme. */
  place: (item: PlanItem, e: Press) => void;
  zoom: (by: number | 'fit') => void;
}
interface Point { x: number; y: number }
interface Live { plan: Plan; guides: Guide[]; marquee: Rect | null }
const MIN_ZOOM = 0.25;
const MAX_ZOOM = 1.6;

/** Kapanışı her çizimde yenilenen ama kimliği değişmeyen işlev: masalar boşuna yeniden çizilmez. */
function useStable<A extends unknown[]>(fn: (...a: A) => void): (...a: A) => void {
  const ref = useRef(fn);
  ref.current = fn;
  return useCallback((...a: A) => ref.current(...a), []);
}

export function Canvas({ ref, plan: saved, selected, marks, busy, multi, touch, onSelect, onCommit, onOpen, children }: {
  ref: Ref<CanvasApi>; plan: Plan; selected: ReadonlySet<string>; marks: ReadonlyMap<string, string>; busy: ReadonlySet<string>;
  /** Dokunmatikte her dokunuş seçime ekler. */
  multi: boolean; touch: boolean;
  onSelect: (ids: Set<string>) => void; onCommit: (p: Plan) => void; onOpen: (id: string) => void; children?: ReactNode;
}) {
  const scroller = useRef<HTMLDivElement>(null);
  const sheet = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState({ w: 0, h: 0 });
  const [zoom, setZoom] = useState<number | null>(null);
  const [live, setLive] = useState<Live | null>(null);
  const plan = live?.plan ?? saved;

  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const read = () => setBox({ w: el.clientWidth, h: el.clientHeight });
    read();
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const pad = touch ? 16 : 32;
  const fit = Math.min(1.1, (box.w - pad) / plan.width, (box.h - pad) / plan.height);
  // Telefonda plan sığdırılınca masalar okunmaz; kaydırılacak kadar büyük açılır.
  const scale = zoom ?? Math.max(touch ? 0.5 : MIN_ZOOM, fit);
  const setScale = (next: number) => {
    const el = scroller.current;
    const s = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, next));
    const [cx, cy] = el ? [(el.scrollLeft + el.clientWidth / 2) / scale, (el.scrollTop + el.clientHeight / 2) / scale] : [0, 0];
    setZoom(s);
    requestAnimationFrame(() => el?.scrollTo(cx * s - el.clientWidth / 2, cy * s - el.clientHeight / 2));
  };
  const zoomTo = (by: number | 'fit') => (by === 'fit' ? setZoom(touch && zoom === null ? Math.max(MIN_ZOOM, fit) : null) : setScale(scale * by));
  const wheel = useStable((e: WheelEvent) => {
    if (!e.ctrlKey) return;
    e.preventDefault();
    setScale(scale * (e.deltaY < 0 ? 1.1 : 1 / 1.1));
  });
  useEffect(() => {
    const el = scroller.current;
    el?.addEventListener('wheel', wheel, { passive: false });
    return () => el?.removeEventListener('wheel', wheel);
  }, [wheel]);

  const point = (e: { clientX: number; clientY: number }): Point => {
    const r = sheet.current?.getBoundingClientRect();
    return { x: (e.clientX - (r?.left ?? 0)) / scale, y: (e.clientY - (r?.top ?? 0)) / scale };
  };
  /** Bir sürükleme: eşik aşılınca başlar, kenara gelince plan kayar, Esc vazgeçirir. */
  const drag = (e: Press, onMove: (p: Point, e: PointerEvent) => void, onEnd: (how: 'tap' | 'done' | 'cancel', e: PointerEvent) => void) => {
    const start = { x: e.clientX, y: e.clientY };
    const slop = e.pointerType === 'mouse' ? 3 : 8;
    let last = e.nativeEvent;
    let moved = false;
    const step = (ev: PointerEvent) => {
      if (ev.pointerId !== e.pointerId) return;
      last = ev;
      if (!moved && Math.hypot(ev.clientX - start.x, ev.clientY - start.y) < slop) return;
      moved = true;
      onMove(point(ev), ev);
    };
    const edges = setInterval(() => {
      const el = scroller.current;
      if (!moved || !el) return;
      const r = el.getBoundingClientRect();
      const push = (at: number, lo: number, hi: number) => (at < lo + 28 ? -10 : at > hi - 28 ? 10 : 0);
      const [x, y] = [push(last.clientX, r.left, r.right), push(last.clientY, r.top, r.bottom)];
      const before = [el.scrollLeft, el.scrollTop];
      if (x || y) el.scrollBy(x, y);
      if (before[0] !== el.scrollLeft || before[1] !== el.scrollTop) onMove(point(last), last);
    }, 24);
    const stop = (how: 'tap' | 'done' | 'cancel') => {
      clearInterval(edges);
      window.removeEventListener('pointermove', step);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', cancel);
      window.removeEventListener('keydown', esc, true);
      setLive(null);
      onEnd(how, last);
    };
    const up = (ev: PointerEvent) => ev.pointerId === e.pointerId && stop(moved ? 'done' : 'tap');
    const cancel = (ev: PointerEvent) => ev.pointerId === e.pointerId && stop('cancel');
    const esc = (ev: KeyboardEvent) => {
      if (ev.key !== 'Escape') return;
      ev.stopPropagation();
      stop('cancel');
    };
    window.addEventListener('pointermove', step);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', cancel);
    window.addEventListener('keydown', esc, true);
  };
  const moving = (base: Plan, ids: ReadonlySet<string>, from: Point) => {
    const all = itemsOf(base);
    const mine = union(all.filter((i) => ids.has(i.id)).map(bounds)) as Rect;
    const others = all.filter((i) => !ids.has(i.id)).map(bounds);
    return (p: Point): Plan => {
      const s = snapMove(mine, others, p.x - from.x, p.y - from.y, 6 / scale);
      const next = moveItems(base, ids, s.dx, s.dy);
      setLive({ plan: next, guides: s.guides, marquee: null });
      return next;
    };
  };

  const onDown = useStable((id: string, e: Press<HTMLElement>) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    e.currentTarget.focus({ preventScroll: true });
    const add = e.shiftKey || e.ctrlKey || multi;
    const had = selected.has(id);
    const ids = had ? selected : new Set(add ? [...selected, id] : [id]);
    if (!had) onSelect(new Set(ids));
    const move = moving(saved, ids, point(e));
    let next = saved;
    drag(e, (p) => { next = move(p); }, (how) => {
      if (how === 'done') onCommit(grow(next));
      else if (how === 'tap' && had) onSelect(new Set(add ? [...selected].filter((x) => x !== id) : [id]));
    });
  });
  const onSheet = (e: Press<HTMLElement>) => {
    if (e.button !== 0) return;
    const from = point(e);
    const add = e.shiftKey || e.ctrlKey || multi;
    const mouse = e.pointerType !== 'touch';
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    let hit: string[] = [];
    drag(e, (p) => {
      // Dokunmatikte boş yer planı kaydırır; dikdörtgen seçim fareyledir.
      if (!mouse) return;
      const marquee = { x0: Math.min(from.x, p.x), y0: Math.min(from.y, p.y), x1: Math.max(from.x, p.x), y1: Math.max(from.y, p.y) };
      hit = itemsOf(saved).filter((i) => touches(bounds(i), marquee)).map((i) => i.id);
      setLive({ plan: saved, guides: [], marquee });
      onSelect(new Set(add ? [...selected, ...hit] : hit));
    }, (how) => {
      if (how === 'tap' && !add) onSelect(new Set());
    });
  };
  const only = selected.size === 1 ? itemsOf(plan).find((i) => selected.has(i.id)) : undefined;
  const onResize = (h: Handle, e: Press) => {
    if (e.button !== 0 || !only) return;
    e.stopPropagation();
    const from = point(e);
    let next = saved;
    drag(e, (p) => {
      next = mapItems(saved, selected, (i) => resize(i, h, p.x - from.x, p.y - from.y));
      setLive({ plan: next, guides: [], marquee: null });
    }, (how) => how === 'done' && onCommit(grow(next)));
  };
  const onTurn = (e: Press) => {
    if (e.button !== 0 || !only) return;
    e.stopPropagation();
    let next = saved;
    drag(e, (p) => {
      next = mapItems(saved, selected, (i) => ({ ...i, rotation: angleTo(i, p.x, p.y) }));
      setLive({ plan: next, guides: [], marquee: null });
    }, (how) => how === 'done' && onCommit(grow(next)));
  };

  useImperativeHandle(ref, () => ({
    zoom: zoomTo,
    view: () => {
      const el = scroller.current;
      if (!el) return { x0: 0, y0: 0, x1: saved.width, y1: saved.height };
      const r = el.getBoundingClientRect();
      const a = point({ clientX: r.left, clientY: r.top });
      return { x0: Math.max(0, a.x), y0: Math.max(0, a.y), x1: Math.min(saved.width, a.x + el.clientWidth / scale), y1: Math.min(saved.height, a.y + el.clientHeight / scale) };
    },
    reveal: (r) => requestAnimationFrame(() => {
      const el = scroller.current;
      const s = sheet.current;
      if (!el || !s) return;
      const v = el.getBoundingClientRect();
      const o = s.getBoundingClientRect();
      const k = o.width / s.offsetWidth;
      const [x0, y0, x1, y1] = [o.left + r.x0 * k - 24, o.top + r.y0 * k - 24, o.left + r.x1 * k + 24, o.top + r.y1 * k + 24];
      el.scrollBy({ left: x0 < v.left ? x0 - v.left : x1 > v.right ? Math.min(x1 - v.right, x0 - v.left) : 0, top: y0 < v.top ? y0 - v.top : y1 > v.bottom ? Math.min(y1 - v.bottom, y0 - v.top) : 0, behavior: 'smooth' });
    }),
    place: (item, e) => {
      const ids = new Set([item.id]);
      const inside = (ev: PointerEvent) => {
        const r = scroller.current?.getBoundingClientRect();
        return !!r && ev.clientX > r.left && ev.clientX < r.right && ev.clientY > r.top && ev.clientY < r.bottom;
      };
      let next = saved;
      let move: ((p: Point) => Plan) | null = null;
      drag(e, (p, ev) => {
        if (!inside(ev)) return setLive(null);
        if (!move) {
          const at = { ...item, x: Math.round(p.x - item.w / 2), y: Math.round(p.y - item.h / 2) };
          move = moving({ ...saved, tables: isTable(at) ? [...saved.tables, at] : saved.tables, decor: isTable(at) ? saved.decor : [...saved.decor, at] }, ids, p);
        }
        next = move(p);
      }, (how, ev) => {
        if (how !== 'done' || !move || !inside(ev)) return;
        onCommit(grow(next));
        onSelect(ids);
      });
    },
  }));

  const group = selected.size > 1 ? union(itemsOf(plan).filter((i) => selected.has(i.id)).map(bounds)) : null;
  return (
    <div className="relative flex min-h-0 min-w-0 flex-1">
      <div ref={scroller} className="flex min-h-0 min-w-0 flex-1 overflow-auto overscroll-contain bg-sunk">
        <div className={clsx('relative m-auto shrink-0', touch && 'mb-16')} style={{ width: plan.width * scale, height: plan.height * scale, visibility: box.w ? undefined : 'hidden' }}>
          <div ref={sheet} data-testid="plan" onPointerDown={onSheet} className="absolute top-0 left-0 origin-top-left bg-card select-none"
            style={{ width: plan.width, height: plan.height, transform: `scale(${scale})`, backgroundImage: 'radial-gradient(var(--line-strong) 1.5px, transparent 1.6px)', backgroundSize: '40px 40px', backgroundPosition: '-20px -20px' }}>
            {itemsOf(plan).map((i) => <Item key={i.id} i={i} on={selected.has(i.id)} mark={marks.get(i.id)} busy={busy.has(i.id)} scale={scale} onDown={onDown} onOpen={onOpen} />)}
            {live?.guides.map((g) => <span key={`${g.axis}${g.at}`} aria-hidden className="pointer-events-none absolute z-20 bg-coral" style={g.axis === 'x' ? { left: g.at - 0.75 / scale, top: g.from, width: 1.5 / scale, height: g.to - g.from } : { top: g.at - 0.75 / scale, left: g.from, height: 1.5 / scale, width: g.to - g.from }} />)}
            {live?.marquee ? <span aria-hidden className="pointer-events-none absolute z-20 border-primary bg-primary/10" style={{ ...place(live.marquee), borderWidth: 1.5 / scale }} /> : null}
            {group ? <span aria-hidden className="pointer-events-none absolute z-10 border-dashed border-primary-text" style={{ ...place({ x0: group.x0 - 22, y0: group.y0 - 22, x1: group.x1 + 22, y1: group.y1 + 22 }), borderWidth: 1.5 / scale }} /> : null}
            {only ? <Handles i={only} scale={scale} touch={touch} onResize={onResize} onTurn={onTurn} /> : null}
          </div>
        </div>
      </div>
      {children}
    </div>
  );
}
export function Zoom({ onZoom, className }: { onZoom: (by: number | 'fit') => void; className?: string }) {
  const { t } = useTranslation('editor');
  return <div className={clsx('flex shrink-0 items-center', className)}><IconButton icon={Minus} label={t('zoomOut')} onClick={() => onZoom(1 / 1.2)} /><IconButton icon={Plus} label={t('zoomIn')} onClick={() => onZoom(1.2)} /><IconButton icon={Maximize} label={t('zoomFit')} onClick={() => onZoom('fit')} /></div>;
}
const place = (r: Rect) => ({ left: r.x0, top: r.y0, width: r.x1 - r.x0, height: r.y1 - r.y0 });

const Item = memo(function Item({ i, on, mark, busy, scale, onDown, onOpen }: { i: PlanItem; on: boolean; mark: string | undefined; busy: boolean; scale: number; onDown: (id: string, e: Press<HTMLElement>) => void; onOpen: (id: string) => void }) {
  const { t } = useTranslation('editor');
  const box = { left: i.x, top: i.y, width: i.w, height: i.h, transform: i.rotation ? `rotate(${i.rotation}deg)` : undefined };
  const press = { 'aria-pressed': on, onPointerDown: (e: Press<HTMLButtonElement>) => onDown(i.id, e), onDoubleClick: () => onOpen(i.id) };
  if (!isTable(i)) {
    // İnce duvar parmakla tutulabilsin diye dokunma alanı çizimden geniştir.
    const reach = Math.max(0, (28 / scale - Math.min(i.w, i.h)) / 2);
    return (
      <div className={clsx('absolute', on && 'z-[5]')} style={box}>
        <button type="button" {...press} data-id={i.id} aria-label={i.label || t(`decor.${i.kind}`)} className={clsx('relative size-full cursor-grab touch-none active:cursor-grabbing', on && 'outline-3 outline-primary-text')}><span aria-hidden className="absolute" style={{ inset: -reach }} /><Decor d={i} /></button>
      </div>
    );
  }
  const small = Math.min(i.w, i.h) < 92;
  return (
    <div className={clsx('absolute', on && 'z-[5]')} style={box}>
      <Chairs shape={i.shape} seats={i.seats} w={i.w} h={i.h} tone="" />
      <button type="button" {...press} data-id={i.id} aria-label={t('tableLabel', { name: i.name, count: i.seats })} style={{ borderRadius: tileRadius(i.shape) }}
        className={clsx('relative flex size-full cursor-grab touch-none flex-col items-center justify-center border-2 leading-none shadow-tile active:cursor-grabbing', mark ? 'border-coral bg-coral-soft text-coral-text' : on ? 'border-primary bg-primary-soft text-primary-text' : 'border-line-strong bg-card')}>
        <span className="flex max-w-full flex-col items-center" style={{ transform: i.rotation ? `rotate(${-i.rotation}deg)` : undefined }}>
          <span className={clsx('num font-bold whitespace-nowrap', small ? 'text-[24px]' : 'text-[30px]')}>{i.name || '?'}</span>
          <span className={clsx('num mt-1.5 flex items-center gap-1 font-semibold text-muted', small ? 'text-[15px]' : 'text-[18px]')}><Users aria-hidden className="size-4" />{i.seats}</span>
        </span>
        {busy ? <span aria-hidden className="absolute top-2 right-2 size-3.5 rounded-full bg-primary" /> : null}
      </button>
    </div>
  );
});

const CURSORS = ['ns-resize', 'nesw-resize', 'ew-resize', 'nwse-resize'];
/** Boyutlandırma ve döndürme tutamaçları; ekrandaki boyları yakınlaştırmayla değişmez. */
function Handles({ i, scale, touch, onResize, onTurn }: { i: PlanItem; scale: number; touch: boolean; onResize: (h: Handle, e: Press) => void; onTurn: (e: Press) => void }) {
  const hit = (touch ? 38 : 24) / scale;
  const out = (touch ? 15 : 5) / scale;
  const thin = !isTable(i) && (i.kind === 'wall' || i.kind === 'door');
  const list: Handle[] = thin ? [{ hx: -1, hy: 0 }, { hx: 1, hy: 0 }] : [{ hx: -1, hy: -1 }, { hx: 1, hy: -1 }, { hx: 1, hy: 1 }, { hx: -1, hy: 1 }];
  if (!thin && !touch && !isEven(i)) {
    if (i.w * scale > 70) list.push({ hx: 0, hy: -1 }, { hx: 0, hy: 1 });
    if (i.h * scale > 70) list.push({ hx: -1, hy: 0 }, { hx: 1, hy: 0 });
  }
  const at = (h: Handle) => ({ width: hit, height: hit, left: `calc(${50 + h.hx * 50}% + ${h.hx * out - hit / 2}px)`, top: `calc(${50 + h.hy * 50}% + ${h.hy * out - hit / 2}px)` });
  const cursor = (h: Handle) => CURSORS[Math.round((((Math.atan2(h.hy, h.hx) * 180) / Math.PI + 90 + i.rotation + 360) % 180) / 45) % 4];
  const stem = (touch ? 46 : 38) / scale;
  // Klavyeyle aynı işler sağdaki panelden yapılır; tutamaçlar yalnız işaretçi içindir.
  return (
    <div aria-hidden className="pointer-events-none absolute z-20" style={{ left: i.x, top: i.y, width: i.w, height: i.h, transform: i.rotation ? `rotate(${i.rotation}deg)` : undefined }}>
      <span className="absolute left-1/2 bg-primary-text" style={{ width: 1.5 / scale, height: stem, top: -stem }} />
      <span data-handle="turn" onPointerDown={onTurn} className="pointer-events-auto absolute left-1/2 grid -translate-x-1/2 cursor-grab touch-none place-items-center" style={{ width: hit, height: hit, top: -stem - hit / 2 }}>
        <span className="grid place-items-center rounded-full border-primary bg-card text-primary-text" style={{ width: 22 / scale, height: 22 / scale, borderWidth: 1.5 / scale }}><RotateCw style={{ width: 13 / scale, height: 13 / scale }} strokeWidth={2.6} /></span>
      </span>
      {list.map((h) => (
        <span key={`${h.hx}${h.hy}`} data-handle={`${h.hx},${h.hy}`} onPointerDown={(e) => onResize(h, e)} className="pointer-events-auto absolute grid touch-none place-items-center" style={{ ...at(h), cursor: cursor(h) }}>
          <span className="block rounded-full border-primary bg-card" style={{ width: 12 / scale, height: 12 / scale, borderWidth: 2 / scale }} />
        </span>
      ))}
    </div>
  );
}
