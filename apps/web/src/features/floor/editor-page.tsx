import type { FloorView } from '@ubipos/contracts';
import { useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, CopyPlus, LayoutGrid, ListChecks, Plus, Redo2, RotateCw, Save, Settings2, SlidersHorizontal, Trash2, Undo2, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ApiError, api } from '../../lib/api.ts';
import { useDrafts } from '../../lib/history.ts';
import { useMedia, useStored, useWide } from '../../lib/hooks.ts';
import { errorText, showError, toast } from '../../lib/toast.ts';
import { UnsavedGuard } from '../../lib/unsaved.tsx';
import { Button, Chip, Empty, Failed, IconButton, Loading, Modal } from '../../ui/index.ts';
import { AreasModal, useAreaCommands } from './editor-areas.tsx';
import { Canvas, type CanvasApi, Zoom } from './editor-canvas.tsx';
import {
  addItems, align, bounds, cloneItems, type DecorKind, distribute, EDGE, type Edge, freeSpot, GAP, GRID, gridTables, grow, isTable, itemsOf, mapItems, moveItems, nameProblems, newItem, nextNames, type Plan, type PlanItem, type PlanTable, type Rect, removeItems, SEATS, samePlan, setSize, snap, type TableShape, touches, turn, union, withSeats, withShape,
} from './editor-geometry.ts';
import { type BulkInput, BulkForm, Inspector, Palette, type PanelActions, Tips } from './editor-panel.tsx';
import { toPlan } from './editor-plan.ts';
import { useFloor } from './use-floor.ts';

export default function EditorPage() {
  const { data, error, refetch } = useFloor();
  return data ? <Editor floor={data} /> : error ? <Failed error={error} onRetry={() => void refetch()} /> : <Loading />;
}

function Editor({ floor }: { floor: FloorView }) {
  const { t } = useTranslation('editor');
  const qc = useQueryClient();
  const go = useNavigate();
  const wide = useWide();
  const touch = useMedia('(pointer: coarse)');
  const canvas = useRef<CanvasApi>(null);
  const nameInput = useRef<HTMLInputElement>(null);
  const clip = useRef<PlanItem[]>([]);
  const [stored, setStored] = useStored<string | null>('qa-area', null);
  const area = floor.areas.find((a) => a.id === stored) ?? floor.areas[0];
  const areaId = area?.id ?? '';
  const server = useMemo(() => Object.fromEntries(floor.areas.map((a) => [a.id, toPlan(floor, a)])), [floor]);
  const draft = useDrafts<Plan>(areaId, server, samePlan);
  const plan = draft.value;
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const [multi, setMulti] = useState(false);
  const [problem, setProblem] = useState<{ id: string; text: string } | null>(null);
  const [dialog, setDialog] = useState<'areas' | 'bulk' | 'edit' | null>(null);
  const [saving, setSaving] = useState(false);

  const items = useMemo(() => (plan ? itemsOf(plan).filter((i) => picked.has(i.id)) : []), [plan, picked]);
  const selected = useMemo(() => new Set(items.map((i) => i.id)), [items]);
  const busy = useMemo(() => new Set(floor.tables.filter((x) => x.order).map((x) => x.id)), [floor]);
  const marks = useMemo(() => {
    const m = new Map<string, string>();
    if (plan) for (const [id, kind] of nameProblems(plan)) m.set(id, kind === 'empty' ? t('nameNeeded') : t('errors:TABLE_NAME_TWICE', { table: plan.tables.find((x) => x.id === id)?.name ?? '' }));
    if (problem) m.set(problem.id, problem.text);
    return m;
  }, [plan, problem, t]);

  const open = (id: string) => {
    setStored(id);
    setPicked(new Set());
    setProblem(null);
  };
  const areaCommands = useAreaCommands(floor, open);
  const commit = (next: Plan, key?: string) => {
    setProblem(null);
    draft.change(() => next, key);
  };
  const edit = (fn: (p: Plan) => Plan, key?: string) => plan && commit(fn(plan), key && `${key}:${[...selected].join()}`);
  /** Numaralar bütün bölgelerde tek olsun: garson "5 numara" deyince hangi masa belli olmalı. */
  const taken = () => floor.areas.flatMap((a) => draft.get(a.id)?.tables.map((x) => x.name) ?? []);
  const names = (count: number, after?: string) => nextNames(count, taken(), plan?.tables.map((x) => x.name) ?? [], after ?? (plan?.tables.length ? undefined : lastNumber(taken())));
  const show = (list: PlanItem[]) => {
    setPicked(new Set(list.map((i) => i.id)));
    const r = union(list.map(bounds));
    if (r) canvas.current?.reveal(r);
  };

  const make = (kind: TableShape | DecorKind) => newItem(kind, kind in SEATS ? (names(1)[0] as string) : kind === 'text' ? t('decor.text') : kind === 'counter' ? t('decor.counter') : '');
  const add = (kind: TableShape | DecorKind) => {
    if (!plan) return;
    const item = make(kind);
    const at = { ...item, ...freeSpot(plan, item, canvas.current?.view() ?? { x0: 0, y0: 0, x1: plan.width, y1: plan.height }) };
    commit(addItems(plan, [at]));
    show([at]);
  };
  const addBulk = (v: BulkInput) => {
    if (!plan) return;
    const used = new Set(taken().map((n) => n.toLocaleLowerCase()));
    const list = used.has(v.first.toLocaleLowerCase()) ? names(v.count, v.first) : [v.first, ...nextNames(v.count - 1, [...taken(), v.first], [], v.first)];
    const tables = gridTables(plan, { shape: v.shape, seats: v.seats, columns: v.columns, names: list });
    commit(addItems(plan, tables));
    setDialog(null);
    show(tables);
  };
  /** Kopya önce sağa, sığmazsa alta konur; üst üste binmez. */
  const paste = (source: PlanItem[]) => {
    const r = union(source.map(bounds));
    if (!plan || !r) return;
    const others = itemsOf(plan).map(bounds);
    const [dx, dy] = [snap(r.x1 - r.x0 + GAP), snap(r.y1 - r.y0 + GAP)];
    const free = ([x, y]: readonly [number, number]) => {
      const to: Rect[] = source.map(bounds).map((b) => ({ x0: b.x0 + x, x1: b.x1 + x, y0: b.y0 + y, y1: b.y1 + y }));
      return to.every((b) => b.x1 <= plan.width - EDGE && b.y1 <= plan.height - EDGE && !others.some((o) => touches(o, b, GRID)));
    };
    const [x, y] = ([[0, 0], [dx, 0], [0, dy], [dx * 2, 0], [0, dy * 2], [dx, dy]] as const).find(free) ?? [0, Math.max(0, ...others.map((o) => o.y1)) + GAP - r.y0];
    const list = cloneItems(source, x, snap(y), taken());
    clip.current = list;
    commit(addItems(plan, list));
    show(list);
  };
  const remove = () => {
    if (!plan || !items.length) return;
    const blocked = items.find((i) => busy.has(i.id)) as PlanTable | undefined;
    const ids = new Set(items.filter((i) => !busy.has(i.id)).map((i) => i.id));
    if (ids.size) {
      commit(removeItems(plan, ids));
      toast(t('deleted', { count: ids.size }), { action: { label: t('common:undo'), run: draft.undo } });
    }
    setDialog(null);
    if (blocked) setProblem({ id: blocked.id, text: t('errors:TABLE_HAS_ORDER', { table: blocked.name }) });
  };
  const nudge = (dx: number, dy: number) => {
    const r = union(items.map(bounds));
    if (!r) return;
    const stay = (d: number, at: number) => (d < 0 ? Math.min(0, Math.max(d, EDGE - at)) : d);
    edit((p) => grow(moveItems(p, selected, stay(dx, r.x0), stay(dy, r.y0))), 'nudge');
  };
  const onTables = (fn: (x: PlanTable) => PlanTable, key?: string) => edit((p) => grow({ ...p, tables: p.tables.map((x) => (selected.has(x.id) ? fn(x) : x)) }), key);
  const act: PanelActions = {
    rename: (name) => onTables((x) => ({ ...x, name }), 'name'),
    seats: (n) => onTables((x) => withSeats(x, n), 'seats'),
    shape: (s) => onTables((x) => withShape(x, s)),
    label: (label) => edit((p) => ({ ...p, decor: p.decor.map((d) => (selected.has(d.id) ? { ...d, label: label || null } : d)) }), 'label'),
    size: (w, h) => edit((p) => grow(mapItems(p, selected, (i) => setSize(i, w, h))), 'size'),
    turn: (by) => edit((p) => grow(mapItems(p, selected, (i) => ({ ...i, rotation: turn(i.rotation + by) }))), 'turn'),
    align: (e: Edge) => edit((p) => align(p, selected, e)),
    distribute: (axis) => edit((p) => grow(distribute(p, selected, axis))),
    duplicate: () => { setDialog(null); paste(items); },
    remove,
  };

  const save = async (): Promise<boolean> => {
    setSaving(true);
    try {
      for (const { id, value } of draft.dirty) {
        const bad = [...nameProblems(value)].at(-1);
        if (bad) {
          if (id !== areaId) open(id);
          setPicked(new Set([bad[0]]));
          toast(bad[1] === 'empty' ? t('nameNeeded') : t('errors:TABLE_NAME_TWICE', { table: value.tables.find((x) => x.id === bad[0])?.name ?? '' }), { tone: 'error' });
          return false;
        }
        try {
          await api.put(`/areas/${id}/plan`, { ...value, tables: value.tables.map((x) => ({ ...x, name: x.name.trim() })) });
          draft.saved(id, value);
        } catch (e) {
          showError(e);
          const tableId = e instanceof ApiError ? String(e.params.tableId ?? '') : '';
          if (!tableId) return false;
          if (id !== areaId) open(id);
          // Bu sırada adisyon açılmış masa silinemez: plana geri konur ve gösterilir.
          const gone = value.tables.some((x) => x.id === tableId) ? undefined : server[id]?.tables.find((x) => x.id === tableId);
          if (gone) draft.change((p) => addItems(p, [gone]));
          setPicked(new Set([tableId]));
          setProblem({ id: tableId, text: errorText(e) });
          return false;
        }
      }
      void qc.invalidateQueries({ queryKey: ['floor'] });
      toast(t('common:saved'));
      return true;
    } finally {
      setSaving(false);
    }
  };

  const onKey = (e: KeyboardEvent) => {
    const el = e.target as HTMLElement;
    const ctrl = e.ctrlKey || e.metaKey;
    const key = e.key.toLowerCase();
    if (ctrl && key === 's') {
      e.preventDefault();
      if (draft.dirty.length && !saving) void save();
      return;
    }
    if (dialog || /INPUT|TEXTAREA|SELECT/.test(el.tagName) || document.querySelector('[role=dialog]')) return;
    const arrow = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    const step = e.shiftKey ? GRID * 5 : GRID;
    const run = ctrl
      ? { z: e.shiftKey ? draft.redo : draft.undo, y: draft.redo, a: () => plan && setPicked(new Set(itemsOf(plan).map((i) => i.id))), c: () => { if (items.length) clip.current = items; }, x: () => { clip.current = items; remove(); }, v: () => paste(clip.current), d: () => paste(items) }[key]
      : arrow && items.length ? () => nudge((arrow[0] as number) * step, (arrow[1] as number) * step)
      : { delete: remove, backspace: remove, escape: () => setPicked(new Set()), ...(el.dataset.id ? { ' ': () => setPicked(new Set([el.dataset.id as string])), enter: () => { setPicked(new Set([el.dataset.id as string])); focusName(); } } : {}) }[key];
    if (!run) return;
    e.preventDefault();
    run();
  };
  const keys = useRef(onKey);
  keys.current = onKey;
  useEffect(() => {
    const h = (e: KeyboardEvent) => keys.current(e);
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, []);
  const focusName = () => {
    if (!wide) setDialog('edit');
    setTimeout(() => nameInput.current?.select(), 60);
  };

  const areaBar = (
    <div className="no-bar flex min-w-0 flex-1 items-center gap-2 overflow-x-auto py-1">
      {floor.areas.map((a) => <Chip key={a.id} className="shrink-0 whitespace-nowrap" on={a.id === areaId} onClick={() => open(a.id)}>{a.name}{draft.dirty.some((d) => d.id === a.id) ? <span role="img" aria-label={t('unsaved')} className="size-2.5 rounded-full bg-amber" /> : null}</Chip>)}
      <IconButton icon={Plus} tone="soft" label={t('area.add')} busy={areaCommands.add.isPending} onClick={() => areaCommands.add.mutate()} />
      {floor.areas.length ? <IconButton icon={Settings2} tone="soft" label={t('area.title')} onClick={() => setDialog('areas')} /> : null}
    </div>
  );
  const head = (
    <header className="flex min-h-16 shrink-0 items-center gap-1 border-b border-line bg-card px-2 py-1.5 sm:gap-2 sm:px-4">
      <IconButton icon={ArrowLeft} label={t('back')} onClick={() => void go({ to: '/floor' })} className="rtl:rotate-180" />
      <h1 className="mr-2 min-w-0 truncate text-lg font-extrabold sm:text-xl">{t('title')}</h1>
      {wide ? areaBar : <span className="flex-1" />}
      <IconButton icon={Undo2} label={t('common:undo')} disabled={!draft.canUndo} onClick={draft.undo} />
      <IconButton icon={Redo2} label={t('redo')} disabled={!draft.canRedo} onClick={draft.redo} />
      <Button tone="primary" icon={Save} busy={saving} disabled={!draft.dirty.length} onClick={() => void save()}>{t('common:save')}</Button>
    </header>
  );
  if (!plan || !area) return <>{head}<Empty icon={LayoutGrid} title={t('area.none')} body={t('area.noneBody')} action={<Button tone="primary" icon={Plus} busy={areaCommands.add.isPending} onClick={() => areaCommands.add.mutate()}>{t('area.add')}</Button>} /></>;

  const one = items.length === 1 ? items[0] : undefined;
  const mark = one ? marks.get(one.id) : undefined;
  const inspector = items.length ? <Inspector items={items} act={act} mark={mark} nameRef={nameInput} /> : null;
  const palette = <Palette tall={!wide} onAdd={add} onDrag={(k, e) => canvas.current?.place(make(k), e)} onBulk={() => setDialog('bulk')} />;
  const title = one ? (isTable(one) ? t('floor:table', { name: one.name }) : t(`decor.${one.kind}`)) : t('selected', { count: items.length });
  return (
    <>
      {head}
      {wide ? null : <div className="shrink-0 border-b border-line bg-card px-3">{areaBar}</div>}
      {wide ? <div className="flex shrink-0 items-center justify-between border-b border-line bg-card py-1 pr-3">{palette}<Zoom onZoom={(by) => canvas.current?.zoom(by)} /></div> : null}
      <div className="flex min-h-0 flex-1">
        <Canvas key={areaId} ref={canvas} plan={plan} selected={selected} marks={marks} busy={busy} multi={multi} touch={touch || !wide} onSelect={setPicked} onCommit={commit} onOpen={(id) => { setPicked(new Set([id])); focusName(); }}>
          {wide ? null : <Zoom onZoom={(by) => canvas.current?.zoom(by)} className="absolute right-2 bottom-2 z-20 rounded-ctl border border-line bg-card shadow-tile" />}
          {plan.tables.length || plan.decor.length ? null : (
            <div className="pointer-events-none absolute inset-0 grid place-items-center overflow-y-auto p-3">
              <section className="animate-pop pointer-events-auto w-full max-w-md rounded-card border border-line bg-card p-5 shadow-pop">
                <h2 className="text-xl font-extrabold">{t('start.title')}</h2>
                <p className="mt-1 mb-4 text-pretty text-muted">{t('start.body')}</p>
                <BulkForm key={areaId} simple width={plan.width} first={names(1)[0] as string} onAdd={addBulk} />
              </section>
            </div>
          )}
        </Canvas>
        {wide ? (
          <aside aria-label={t('panel')} className="flex w-[288px] shrink-0 flex-col overflow-y-auto border-l border-line bg-card p-4">
            {items.length ? <h2 className="mb-4 flex items-center justify-between text-lg font-bold">{title}<IconButton icon={X} size="sm" label={t('deselect')} onClick={() => setPicked(new Set())} /></h2> : null}
            {inspector ?? <Tips keys={!touch} tables={plan.tables.length} seats={plan.tables.reduce((a, x) => a + x.seats, 0)} />}
          </aside>
        ) : null}
      </div>
      {wide ? null : (
        <div className="shrink-0 border-t border-line bg-card">
          {items.length ? (
            <div className="px-3 py-1.5">
              {mark ? <p role="alert" className="pt-1 text-sm font-medium text-coral-text">{mark}</p> : null}
              <div className="flex items-center gap-2"><p className="min-w-0 flex-1 truncate font-bold">{title}</p>
                <Button size="md" icon={ListChecks} tone={multi ? 'primary' : 'soft'} aria-pressed={multi} onClick={() => setMulti(!multi)}><span className="max-[400px]:sr-only">{t('multi')}</span></Button>
                <Button size="md" icon={SlidersHorizontal} tone="soft" onClick={() => setDialog('edit')}>{t('common:edit')}</Button>
                <IconButton icon={X} label={t('deselect')} onClick={() => { setPicked(new Set()); setMulti(false); }} />
              </div>
              <div className="mt-1.5 grid grid-cols-7 gap-1.5">
                {([[ArrowLeft, 'left', -1, 0], [ArrowUp, 'up', 0, -1], [ArrowDown, 'down', 0, 1], [ArrowRight, 'right', 1, 0]] as const).map(([icon, k, x, y]) => <IconButton key={k} icon={icon} tone="soft" className="!w-full" label={t(`nudge.${k}`)} onClick={() => nudge(x * GRID, y * GRID)} />)}
                <IconButton icon={RotateCw} tone="soft" className="!w-full" label={t('turn')} onClick={() => act.turn(15)} />
                <IconButton icon={CopyPlus} tone="soft" className="!w-full" label={t('duplicate')} onClick={act.duplicate} />
                <IconButton icon={Trash2} tone="soft" className="!w-full" label={t('common:delete')} onClick={remove} />
              </div>
            </div>
          ) : <div className="py-1">{palette}</div>}
        </div>
      )}
      {dialog === 'areas' ? <AreasModal floor={floor} onOpen={open} onClose={() => setDialog(null)} /> : null}
      {dialog === 'bulk' ? <Modal open onClose={() => setDialog(null)} title={t('bulk.title')} size="sm"><BulkForm width={plan.width} first={names(1)[0] as string} onAdd={addBulk} /></Modal> : null}
      {dialog === 'edit' && inspector ? <Modal open onClose={() => setDialog(null)} title={title} size="sm">{inspector}</Modal> : null}
      <UnsavedGuard dirty={draft.dirty.length > 0} onSave={save} />
    </>
  );
}
/** Boş bölgeye eklenen ilk masa, öbür bölgelerin bıraktığı numaradan başlar. */
function lastNumber(names: string[]): string {
  return String(Math.max(0, ...names.filter((n) => /^\d+$/.test(n)).map(Number)));
}
