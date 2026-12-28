import { type FloorView, type ReservationDay, type ReservationView, stayMinutes, type TableView } from '@ubipos/contracts';
import clsx from 'clsx';
import { Clock, TriangleAlert, Users } from 'lucide-react';
import { type KeyboardEvent, type PointerEvent as RPointerEvent, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useFormat } from '../../lib/format.ts';
import { useNow } from '../../lib/hooks.ts';
import { useSettings } from '../../lib/session.ts';
import { HOUR, lanes, lateBy, marks, MIN, retable, snap, STEP, waitingToArrive } from './model.ts';
import { type Place, placeOf, useClock, useMove, useSpan, useTableText } from './use-reservations.ts';

/** Bir saatin genişliği, masa sütunu ve bir kutunun yüksekliği (px). */
const HOUR_PX = 104;
const LABEL_PX = 116;
const LANE_PX = 48;
const EDGE = 56;
const px = (ms: number) => (ms / HOUR) * HOUR_PX;

/** Taşınan kutu: hangi satırdan alındı, şimdi nereye denk geliyor. */
interface Drag { r: ReservationView; mode: 'move' | 'resize'; row: string | null; to: Place; toRow: string | null; keys: boolean }
interface Grab { r: ReservationView; mode: Drag['mode']; row: string | null; x: number; y: number; /** Kutunun başı ile parmağın tuttuğu yer arası (ms). */ offset: number; timer: ReturnType<typeof setTimeout> | null }

export function Timeline({ day, floor, onOpen, onNew }: { day: ReservationDay; floor: FloorView; onOpen: (id: string) => void; onNew: (tableId: string | null, startAt?: number) => void }) {
  const { t } = useTranslation('reservations');
  const f = useFormat();
  const clock = useClock();
  const now = useNow(30_000);
  const span = useSpan();
  const { stay } = useSettings().orders;
  const move = useMove(day.date);
  const tableText = useTableText();
  const hintId = useId();
  const box = useRef<HTMLDivElement>(null);
  const [drag, setDragState] = useState<Drag | null>(null);
  const dragging = useRef<Drag | null>(null);
  const grab = useRef<Grab | null>(null);
  const pointer = useRef({ x: 0, y: 0 });
  const skipClick = useRef(false);
  const refocus = useRef<{ id: string; row: string | null } | null>(null);
  const [said, setSaid] = useState('');
  const [hover, setHover] = useState<{ row: string | null; at: number } | null>(null);
  const setDrag = (d: Drag | null) => {
    dragging.current = d;
    setDragState(d);
  };

  const list = day.reservations.filter((r) => r.status !== 'cancelled' && r.status !== 'no_show');
  const today = now >= day.from && now < day.to;
  const groups = useMemo(() => {
    const byName = (a: TableView, b: TableView) => a.name.localeCompare(b.name, undefined, { numeric: true });
    return floor.areas.map((a) => ({ area: a, tables: floor.tables.filter((x) => x.areaId === a.id).sort(byName) })).filter((g) => g.tables.length);
  }, [floor]);
  const loose = list.some((r) => !r.tableIds.length);
  const rows: (string | null)[] = [...(loose ? [null] : []), ...groups.flatMap((g) => g.tables.map((x) => x.id))];
  const inRow = (row: string | null) => list.filter((r) => (row === null ? !r.tableIds.length : r.tableIds.includes(row)));
  /** Rezervasyonsuz oturanların adisyonu; yalnız masanın dolu olduğunu gösterir. */
  const walkIn = (x: TableView) => {
    const o = (x.joinedToId ? floor.tables.find((y) => y.id === x.joinedToId) : x)?.order;
    return today && o && !list.some((r) => r.orderId === o.id) ? { from: o.openedAt, to: Math.max(o.openedAt + stayMinutes(stay, o.guests || 2) * MIN, now + STEP) } : null;
  };
  const x = (at: number) => px(Math.min(Math.max(at, day.from), day.to) - day.from);
  const width = px(day.to - day.from);
  const spanOf = (d: Drag) => ({ from: d.r.seatedAt ?? d.to.startAt, to: (d.r.seatedAt ?? d.to.startAt) + d.to.minutes * MIN });
  const clashes = (d: Drag) => {
    const s = spanOf(d);
    return list.some((o) => o.id !== d.r.id && o.status !== 'completed' && o.tableIds.some((id) => d.to.tableIds.includes(id)) && o.busyFrom < s.to && o.busyTo > s.from);
  };

  // İlk açılışta bugünde şimdiye, diğer günlerde ilk kayda (yoksa öğleye) gelinir.
  const start = useRef(today ? now - HOUR : Math.min(...list.map((r) => r.startAt), clock.at(day.date, 12 * 60)) - HOUR);
  useLayoutEffect(() => {
    if (box.current) box.current.scrollLeft = px(start.current - day.from) - 24;
  }, [day.from]);

  const finish = (save: boolean) => {
    const d = dragging.current;
    if (grab.current?.timer) clearTimeout(grab.current.timer);
    grab.current = null;
    setDrag(null);
    if (!d) return;
    const from = placeOf(d.r);
    const same = from.startAt === d.to.startAt && from.minutes === d.to.minutes && d.row === d.toRow;
    if (d.keys) refocus.current = { id: d.r.id, row: save ? d.toRow : d.row };
    if (!save || same) return setSaid(d.keys ? t('drag.cancelled', { name: d.r.name }) : '');
    setSaid('');
    void move(d.r, d.to);
  };
  // Klavyeyle taşınan kutu başka satıra geçince odak onunla gider.
  useEffect(() => {
    const to = refocus.current;
    const el = to && !drag ? box.current?.querySelector<HTMLElement>(`[data-row="${to.row ?? ''}"] [data-block="${to.id}"]`) : null;
    if (!el) return;
    refocus.current = null;
    el.focus();
  });

  /** Parmağın veya farenin altındaki saat ve masa. */
  const follow = () => {
    const g = grab.current;
    const el = box.current;
    if (!g || !el) return;
    const at = day.from + ((pointer.current.x - el.getBoundingClientRect().left + el.scrollLeft - LABEL_PX) / HOUR_PX) * HOUR;
    const was = placeOf(g.r);
    if (g.mode === 'resize') {
      const from = g.r.seatedAt ?? g.r.startAt;
      const minutes = Math.min(720, Math.max(15, Math.round((snap(at - g.offset) - from) / MIN)));
      return setDrag({ r: g.r, mode: 'resize', row: g.row, to: { ...was, minutes }, toRow: g.row, keys: false });
    }
    const over = [...el.querySelectorAll<HTMLElement>('[data-row]')].find((x) => {
      const b = x.getBoundingClientRect();
      return pointer.current.y >= b.top && pointer.current.y < b.bottom;
    })?.dataset.row;
    const toRow = over === undefined ? (dragging.current?.toRow ?? g.row) : over || null;
    const startAt = Math.min(day.to - STEP, Math.max(day.from, snap(at - g.offset)));
    setDrag({ r: g.r, mode: 'move', row: g.row, to: { startAt, minutes: was.minutes, tableIds: retable(was.tableIds, g.row, toRow) }, toRow, keys: false });
  };
  const live = useRef({ follow, finish });
  live.current = { follow, finish };
  const begin = useRef(() => {});

  useEffect(() => {
    const el = box.current;
    let frame = 0;
    // Kenara gelince çizelge kendiliğinden kayar.
    const scroll = () => {
      frame = 0;
      if (!el || !dragging.current || dragging.current.keys) return;
      const b = el.getBoundingClientRect();
      const { x: px0, y } = pointer.current;
      const pull = (near: number) => Math.max(0, Math.min(1, (EDGE - near) / EDGE)) * 14;
      const dx = pull(b.right - px0) - pull(px0 - b.left - LABEL_PX);
      const dy = dragging.current.mode === 'resize' ? 0 : pull(b.bottom - y) - pull(y - b.top - 40);
      if (dx || dy) {
        const was = [el.scrollLeft, el.scrollTop];
        el.scrollBy(dx, dy);
        if (was[0] !== el.scrollLeft || was[1] !== el.scrollTop) live.current.follow();
      }
      frame = requestAnimationFrame(scroll);
    };
    begin.current = () => {
      setHover(null);
      live.current.follow();
      if (!frame) frame = requestAnimationFrame(scroll);
    };
    const onMove = (e: PointerEvent) => {
      const g = grab.current;
      if (!g) return;
      pointer.current = { x: e.clientX, y: e.clientY };
      if (dragging.current) return live.current.follow();
      const far = Math.hypot(e.clientX - g.x, e.clientY - g.y);
      if (g.timer) {
        // Uzun basış dolmadan parmak kaydıysa sayfa kaydırılıyordur.
        if (far > 10) {
          clearTimeout(g.timer);
          grab.current = null;
        }
      } else if (far > 5) begin.current();
    };
    const onUp = () => {
      if (dragging.current && !dragging.current.keys) {
        skipClick.current = true;
        setTimeout(() => { skipClick.current = false; }, 0);
      }
      if (grab.current) live.current.finish(true);
    };
    const onCancel = () => grab.current && live.current.finish(false);
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key !== 'Escape' || !grab.current || !dragging.current) return;
      live.current.finish(false);
      skipClick.current = true;
      window.addEventListener('pointerup', () => setTimeout(() => { skipClick.current = false; }, 0), { once: true });
    };
    const hold = (e: TouchEvent) => dragging.current && e.cancelable && e.preventDefault();
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onCancel);
    window.addEventListener('keydown', onKey);
    el?.addEventListener('touchmove', hold, { passive: false });
    return () => {
      cancelAnimationFrame(frame);
      if (grab.current?.timer) clearTimeout(grab.current.timer);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onCancel);
      window.removeEventListener('keydown', onKey);
      el?.removeEventListener('touchmove', hold);
    };
  }, []);

  const press = (e: RPointerEvent, r: ReservationView, row: string | null, mode: Drag['mode']) => {
    if (e.button !== 0 || r.status === 'completed' || (mode === 'move' && r.status === 'seated')) return;
    const el = box.current;
    if (!el) return;
    if (dragging.current) finish(false);
    const at = day.from + ((e.clientX - el.getBoundingClientRect().left + el.scrollLeft - LABEL_PX) / HOUR_PX) * HOUR;
    const edge = mode === 'move' ? r.startAt : r.endAt - r.startAt + (r.seatedAt ?? r.startAt);
    const touch = e.pointerType === 'touch' && mode === 'move';
    pointer.current = { x: e.clientX, y: e.clientY };
    grab.current = {
      r, mode, row, x: e.clientX, y: e.clientY, offset: at - edge,
      timer: touch ? setTimeout(() => {
        if (!grab.current) return;
        grab.current.timer = null;
        navigator.vibrate?.(15);
        begin.current();
      }, 300) : null,
    };
  };

  /** Boşluk alır ve bırakır; oklar 15 dakika veya bir masa kaydırır, Shift ile süre değişir. */
  const onBlockKey = (e: KeyboardEvent, r: ReservationView, row: string | null) => {
    const d = dragging.current;
    if (!d) {
      if (e.key !== ' ' || !(waitingToArrive(r) || r.status === 'seated')) return;
      e.preventDefault();
      setDrag({ r, mode: r.status === 'seated' ? 'resize' : 'move', row, to: placeOf(r), toRow: row, keys: true });
      return setSaid(t('drag.picked', { name: r.name }));
    }
    if (!d.keys) return;
    if (e.key === ' ' || e.key === 'Enter') {
      e.preventDefault();
      return finish(true);
    }
    if (e.key === 'Escape') {
      e.preventDefault();
      return finish(false);
    }
    const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
    const vertical = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    if (!step && !vertical) return;
    e.preventDefault();
    let next = d;
    if (step && (e.shiftKey || d.mode === 'resize')) next = { ...d, to: { ...d.to, minutes: Math.min(720, Math.max(15, d.to.minutes + step * 15)) } };
    else if (step) next = { ...d, to: { ...d.to, startAt: Math.min(day.to - STEP, Math.max(day.from, snap(d.to.startAt) + step * STEP)) } };
    else if (vertical && d.mode === 'move') {
      const toRow = rows[Math.min(rows.length - 1, Math.max(0, rows.indexOf(d.toRow) + vertical))] ?? null;
      next = { ...d, toRow, to: { ...d.to, tableIds: retable(d.r.tableIds, d.row, toRow) } };
    }
    setDrag(next);
    const s = spanOf(next);
    setSaid([`${f.time(s.from)}–${f.time(s.to)}`, tableText(next.to.tableIds), ...(clashes(next) ? [t('drag.clash')] : [])].join(', '));
    requestAnimationFrame(() => box.current?.querySelector('[data-ghost]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' }));
  };

  const slotAt = (e: React.MouseEvent) => day.from + Math.floor((e.clientX - e.currentTarget.getBoundingClientRect().left) / (HOUR_PX / 2)) * (HOUR / 2);
  const canAdd = (at: number) => at + HOUR / 2 > now;
  const ghost = drag ? { ...spanOf(drag), clash: clashes(drag) } : null;

  const renderRow = (row: string | null, table?: TableView) => {
    const held = table ? walkIn(table) : null;
    const { placed, count } = lanes([...inRow(row).map((r) => ({ from: r.busyFrom, to: r.busyTo, r })), ...(held ? [{ ...held, r: null }] : [])]);
    const target = !!drag && (row === null ? !drag.to.tableIds.length : drag.to.tableIds.includes(row));
    const slot = hover && hover.row === row && !drag ? hover.at : null;
    return (
      <div key={row ?? 'none'} className="flex border-b border-line">
        <button type="button" onClick={() => onNew(row)} aria-label={t('newAt', { table: tableText(row ? [row] : []) })} style={{ width: LABEL_PX }} className={clsx('sticky left-0 z-20 flex shrink-0 items-center justify-between gap-1.5 border-r border-line-strong px-3 text-left hover:bg-sunk', target ? 'bg-primary-soft' : 'bg-card')}>
          <span className={clsx('truncate font-bold', table ? 'num text-lg' : 'text-[15px]')}>{table?.name ?? t('noTable')}</span>
          {table ? <span className="flex items-center gap-1 text-[13px] text-muted"><Users aria-hidden className="size-3.5" /><span className="num">{table.seats}</span></span> : null}
        </button>
        {/* biome-ignore lint/a11y/noStaticElementInteractions lint/a11y/useKeyWithClickEvents: klavyeyle aynı iş satır başındaki düğmeden yapılır */}
        <div data-row={row ?? ''} className={clsx('relative', target && 'bg-primary-soft/60', slot !== null && 'cursor-pointer')} style={{ width, height: count * LANE_PX }}
          onClick={(e) => { const at = slotAt(e); if (canAdd(at)) onNew(row, at); }}
          onPointerMove={(e) => {
            if (e.pointerType !== 'mouse' || grab.current) return;
            const at = slotAt(e);
            const free = canAdd(at) && !(e.target as Element).closest('[data-block]');
            if (!free) return hover && setHover(null);
            if (hover?.row !== row || hover.at !== at) setHover({ row, at });
          }}
          onPointerLeave={() => hover && setHover(null)}>
          {slot !== null ? <span className="num pointer-events-none absolute inset-y-1 flex items-center rounded-lg border border-dashed border-primary px-1.5 text-sm font-semibold text-primary-text" style={{ left: x(slot), width: HOUR_PX / 2 }}>{f.time(slot)}</span> : null}
          {placed.map((p) => {
            const style = { left: x(p.from) + 1, width: Math.max(28, x(p.to) - x(p.from) - 2), top: p.lane * LANE_PX + 2, height: LANE_PX - 4 };
            if (!p.r) return <span key="walk-in" className="held-lines pointer-events-none absolute flex items-center overflow-hidden rounded-lg border border-line-strong bg-sunk px-2 text-sm font-semibold whitespace-nowrap text-muted" style={style}>{t('occupied')}</span>;
            return <Block key={p.r.id} r={p.r} row={row} style={style} late={lateBy(p.r, now, day.to)} faded={drag?.r.id === p.r.id} hintId={hintId} text={tableText(p.r.tableIds)} onOpen={onOpen} onPress={press} onKey={onBlockKey} onBlur={() => dragging.current?.keys && finish(false)} />;
          })}
          {drag && ghost && target ? (
            <span data-ghost className={clsx('pointer-events-none absolute z-10 flex scroll-mt-16 scroll-mb-4 scroll-ml-32 scroll-mr-6 flex-col justify-center overflow-hidden rounded-lg border-2 px-2 leading-tight shadow-pop', ghost.clash ? 'border-coral bg-coral-soft text-coral-text' : 'border-primary bg-card text-primary-text')} style={{ left: x(ghost.from), width: Math.max(36, x(ghost.to) - x(ghost.from)), top: 1, height: LANE_PX - 2 }}>
              <span className="num truncate text-sm font-bold">{f.time(ghost.from)}–{f.time(ghost.to)}</span>
              <span className="truncate text-[13px]">{drag.mode === 'resize' ? span(ghost.to - ghost.from) : drag.r.name}</span>
            </span>
          ) : null}
        </div>
      </div>
    );
  };

  const hours = marks(day.from, day.to, HOUR);
  return (
    <section ref={box} aria-label={t('timeline')} className={clsx('relative min-h-0 flex-1 overflow-auto overscroll-contain border-t border-line bg-card', drag && 'select-none', drag && !drag.keys && (drag.mode === 'resize' ? 'cursor-ew-resize' : 'cursor-grabbing'))}
      onClickCapture={(e) => { if (skipClick.current) { e.stopPropagation(); e.preventDefault(); } }}>
      <p id={hintId} className="sr-only">{t('drag.hint')}</p>
      <p aria-live="assertive" className="sr-only">{said}</p>
      <div className="relative" style={{ width: LABEL_PX + width }}>
        <div className="sticky top-0 z-30 flex h-10 border-b border-line-strong bg-card">
          <div className="sticky left-0 z-10 shrink-0 border-r border-line-strong bg-card" style={{ width: LABEL_PX }} />
          <div className="relative">
            {hours.map((h, i) => today && Math.abs(x(h) - x(now)) < 44 ? null : <span key={h} className={clsx('num absolute inset-y-0 flex items-center text-sm font-semibold text-muted', i ? '-translate-x-1/2' : 'pl-1.5')} style={{ left: x(h) }}>{f.time(h)}</span>)}
            {today ? <span className="num absolute inset-y-1.5 flex -translate-x-1/2 items-center rounded-md bg-coral px-1.5 text-sm font-bold text-white" style={{ left: x(now) }}><span className="sr-only">{t('nowIs')} </span>{f.time(now)}</span> : null}
          </div>
        </div>
        <div className="relative">
          <div aria-hidden className="pointer-events-none absolute inset-y-0" style={{ left: LABEL_PX, width }}>
            {hours.map((h) => <span key={h} className="absolute inset-y-0 w-px bg-line" style={{ left: x(h) }} />)}
            {today ? <span className="absolute inset-y-0 left-0 border-r-2 border-coral bg-sunk/60" style={{ width: x(now) + 1 }} /> : null}
          </div>
          {loose ? renderRow(null) : null}
          {groups.map((g) => (
            <div key={g.area.id}>
              {groups.length > 1 || loose ? <h2 className="relative border-b border-line bg-sunk py-1 text-sm font-bold text-muted"><span className="sticky left-0 inline-block px-3">{g.area.name}</span></h2> : null}
              {g.tables.map((tb) => renderRow(tb.id, tb))}
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

function Block({ r, row, style, late, faded, hintId, text, onOpen, onPress, onKey, onBlur }: { r: ReservationView; row: string | null; style: { left: number; width: number; top: number; height: number }; late: number; faded: boolean; hintId: string; text: string; onOpen: (id: string) => void; onPress: (e: RPointerEvent, r: ReservationView, row: string | null, mode: 'move' | 'resize') => void; onKey: (e: KeyboardEvent, r: ReservationView, row: string | null) => void; onBlur: () => void }) {
  const { t } = useTranslation('reservations');
  const f = useFormat();
  const open = waitingToArrive(r);
  const status = late ? t('late', { time: f.elapsed(late) }) : t(`status.${r.status}`);
  return (
    <div data-block-box className={clsx('absolute', faded && 'opacity-40')} style={style}>
      <button type="button" data-block={r.id} aria-label={`${f.time(r.startAt)}, ${r.name}, ${t('people', { count: r.guests })}, ${text}, ${status}`} title={`${f.time(r.startAt)} ${r.name}, ${t('people', { count: r.guests })}`} aria-describedby={open || r.status === 'seated' ? hintId : undefined}
        onClick={(e) => { e.stopPropagation(); onOpen(r.id); }} onPointerDown={(e) => onPress(e, r, row, 'move')} onKeyDown={(e) => onKey(e, r, row)} onKeyUp={(e) => e.key === ' ' && e.preventDefault()} onBlur={onBlur} onContextMenu={(e) => e.preventDefault()}
        className={clsx('flex size-full scroll-mt-16 scroll-ml-32 flex-col justify-center overflow-hidden rounded-lg px-2 text-left leading-tight', late ? 'bg-coral-soft text-coral-text' : { requested: 'bg-amber-soft text-amber-text', confirmed: 'bg-teal-soft text-teal-text', seated: 'bg-primary text-white', completed: 'bg-sunk text-muted', cancelled: '', no_show: '' }[r.status], open && 'cursor-grab')}>
        <span className="flex max-w-full items-center gap-1 text-sm font-bold">{late ? <Clock aria-hidden className="size-3.5 shrink-0" strokeWidth={2.6} /> : r.blocked || (open && r.noShows) ? <TriangleAlert aria-hidden className="size-3.5 shrink-0" strokeWidth={2.6} /> : null}<span className="truncate">{r.name}</span></span>
        <span className="max-w-full truncate text-[13px]"><span className="num">{f.time(r.seatedAt ?? r.startAt)}</span> · {t('people', { count: r.guests })}</span>
      </button>
      {open || r.status === 'seated' ? <span aria-hidden onPointerDown={(e) => { e.stopPropagation(); onPress(e, r, row, 'resize'); }} className="absolute inset-y-0 -right-1 grid w-3.5 cursor-ew-resize touch-none place-items-center pointer-coarse:-right-2 pointer-coarse:w-7"><span className="h-5 w-[3px] rounded-full bg-current opacity-45" /></span> : null}
    </div>
  );
}
