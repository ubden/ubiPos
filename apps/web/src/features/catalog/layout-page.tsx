import type { CatalogView, LayoutPage, ProductView } from '@ubipos/contracts';
import { newId } from '@ubipos/core';
import { closestCenter, type CollisionDetection, DndContext, type DragEndEvent, DragOverlay, KeyboardSensor, type KeyboardCoordinateGetter, MouseSensor, pointerWithin, TouchSensor, useDraggable, useDroppable, useSensor, useSensors } from '@dnd-kit/core';
import { SortableContext, useSortable } from '@dnd-kit/sortable';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import clsx from 'clsx';
import { ArrowLeft, ArrowRight, Check, LayoutGrid, Link2, ListOrdered, Pencil, Plus, Redo2, Save, SearchX, Smartphone, Trash2, Undo2, X } from 'lucide-react';
import { type CSSProperties, type ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { api } from '../../lib/api.ts';
import { catalogQuery, fold, usePages } from '../../lib/catalog.ts';
import { useFormat } from '../../lib/format.ts';
import { useDrafts } from '../../lib/history.ts';
import { useStored, useWide } from '../../lib/hooks.ts';
import { showError, toast } from '../../lib/toast.ts';
import { UnsavedGuard } from '../../lib/unsaved.tsx';
import { Button, ColorPicker, Empty, Failed, Field, IconButton, Input, Loading, Modal, PALETTE, SearchInput, Segmented, Select, Switch } from '../../ui/index.ts';
import { SortableList, useSortSpeech } from '../../ui/sortable.tsx';
import { GRID, pageClass, pageColor, TileFace, tileClass, usePhotos } from '../pos/product-grid.tsx';
import { copyPages, pagesFromCategories, placeTile, removeTile, setTile, shownTiles } from './layout-model.ts';
import { changed } from './parts.tsx';
import { CatalogHeader } from './tabs.tsx';

type Surface = 'pos' | 'waiter';
const NONE: LayoutPage[] = [];
export default function LayoutPageScreen() {
  const { data, error, refetch } = useQuery(catalogQuery);
  return (
    <>
      <CatalogHeader />
      {data ? <Designer c={data} /> : error ? <Failed error={error} onRetry={() => void refetch()} /> : <Loading />}
    </>
  );
}

const TILE = 't:';
const SOURCE = 's:';
/** Düğme aralarında ve son düğmeden sonra da doğru yeri bulur. */
const detect: CollisionDetection = (args) => {
  const tiles = args.droppableContainers.filter((x) => x.id !== 'grid');
  const p = args.pointerCoordinates;
  if (!p) return closestCenter({ ...args, droppableContainers: tiles });
  const hits = pointerWithin(args);
  const tile = hits.find((h) => h.id !== 'grid');
  if (tile) return [tile];
  const last = tiles.map((x) => args.droppableRects.get(x.id)).filter((r) => !!r).at(-1);
  if (!hits.length || !last || p.y > last.bottom || (p.y >= last.top && p.x > last.right)) return hits;
  return closestCenter({ ...args, droppableContainers: tiles, collisionRect: { left: p.x, right: p.x, top: p.y, bottom: p.y, width: 0, height: 0 } });
};

/** Sağ ve sol ok sıradaki düğmeye (satır sonunda alt satıra), yukarı ve aşağı ok en yakın düğmeye götürür. */
const step: KeyboardCoordinateGetter = (e, { context: { active, over, collisionRect, droppableRects, droppableContainers } }) => {
  if (!active || !collisionRect || !e.code.startsWith('Arrow')) return undefined;
  e.preventDefault();
  const all = droppableContainers.getEnabled().filter((x) => x.id !== 'grid').flatMap((x) => { const r = droppableRects.get(x.id); return r ? [{ id: x.id, r, cx: r.left + r.width / 2 }] : []; }).sort((a, b) => a.r.top - b.r.top || a.r.left - b.r.left);
  const at = all.findIndex((x) => x.id === (over?.id ?? active.id));
  const now = all[at];
  if (!now) return undefined;
  const near = (list: typeof all) => list.filter((x) => x.r.top === list[0]?.r.top).sort((a, b) => Math.abs(a.cx - now.cx) - Math.abs(b.cx - now.cx))[0];
  const to = e.code === 'ArrowRight' ? all[at + 1] : e.code === 'ArrowLeft' ? all[at - 1] : e.code === 'ArrowDown' ? near(all.filter((x) => x.r.top > now.r.top)) : near(all.filter((x) => x.r.top < now.r.top).reverse());
  return to ? { x: to.cx - collisionRect.width / 2, y: to.r.top } : undefined;
};

function Designer({ c }: { c: CatalogView }) {
  const { t } = useTranslation('catalog');
  const f = useFormat();
  const qc = useQueryClient();
  const wide = useWide();
  const [surface, setSurface] = useStored<Surface>('qa-layout-surface', 'pos');
  const draft = useDrafts<LayoutPage[]>(surface, c.layouts, (a, b) => !changed(a, b));
  const pages = draft.value ?? NONE;
  const [pageId, setPageId] = useState<string | null>(null);
  const page = pages.find((p) => p.id === pageId) ?? pages[0];
  const [tileId, setTileId] = useState<string | null>(null);
  const [drag, setDrag] = useState<string | null>(null);
  const [dialog, setDialog] = useState<'page' | 'pages' | 'products' | 'color' | null>(null);
  const [saving, setSaving] = useState(false);
  const products = useMemo(() => new Map(c.products.map((p) => [p.id, p])), [c]);
  const colors = useMemo(() => new Map(c.categories.map((x) => [x.id, x.color])), [c]);
  const colorOf = (p: ProductView, own?: string) => own ?? p.color ?? colors.get(p.categoryId) ?? '#566876';
  const live = usePages(c, surface, t('pos:top'));
  const tiles = page ? shownTiles(page, c).map((x) => ({ ...x, product: products.get(x.productId) as ProductView })) : [];
  const photos = usePhotos((page ? tiles : (live[0]?.tiles ?? [])).map((x) => x.product));
  const selected = tiles.find((x) => x.productId === tileId);
  const at = selected ? tiles.indexOf(selected) : -1;
  const type = surface === 'pos' ? 'quick' : 'dine_in';

  const editPage = (fn: (p: LayoutPage) => LayoutPage, key?: string) => page && draft.change((all) => all.map((p) => (p.id === page.id ? fn(p) : p)), key && `${key}:${page.id}`);
  const undoToast = (text: string) => toast(text, { action: { label: t('common:undo'), run: draft.undo } });
  const replace = (next: LayoutPage[], text: string) => {
    draft.change(() => next);
    setPageId(null);
    setTileId(null);
    if (pages.length) undoToast(text);
  };
  const add = (productId: string) => { editPage((p) => placeTile(p, c, productId, Number.POSITIVE_INFINITY)); };
  const remove = (productId: string) => {
    if (!page) return;
    const next = removeTile(page, c, productId);
    editPage(() => next);
    setTileId(null);
    if (page.categoryId && !next.categoryId) undoToast(t('layout.unlinked', { name: page.name }));
  };
  const move = (by: number) => selected && editPage((p) => placeTile(p, c, selected.productId, at + by));
  const addPage = () => {
    const id = newId();
    draft.change((all) => [...all, { id, name: t('layout.page', { n: all.length + 1 }), color: PALETTE[all.length % PALETTE.length] as string, tiles: [] }]);
    setPageId(id);
    setTileId(null);
    setDialog('page');
  };
  const removePage = () => {
    if (!page) return;
    draft.change((all) => all.filter((p) => p.id !== page.id));
    setDialog(null);
    setPageId(null);
    undoToast(t('deletedNamed', { name: page.name }));
  };
  const save = async (): Promise<boolean> => {
    setSaving(true);
    try {
      for (const { id, value } of draft.dirty) {
        await api.put(`/layouts/${id}`, { pages: value.map((p, i) => ({ ...p, name: p.name.trim() || t('layout.page', { n: i + 1 }) })) });
        draft.saved(id, value);
      }
      void qc.invalidateQueries({ queryKey: ['catalog'] });
      toast(t('common:saved'));
      return true;
    } catch (e) {
      showError(e);
      return false;
    } finally {
      setSaving(false);
    }
  };

  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 5 } }), useSensor(TouchSensor, { activationConstraint: { delay: 180, tolerance: 8 } }),
    // Enter düğmeyi seçer, boşluk taşımaya başlar.
    useSensor(KeyboardSensor, { coordinateGetter: step, keyboardCodes: { start: ['Space'], end: ['Space', 'Enter'], cancel: ['Escape'] } }),
  );
  const speech = useSortSpeech((id) => products.get(id.slice(2))?.name ?? '', (id) => (id === 'grid' ? tiles.length : tiles.findIndex((x) => TILE + x.productId === id)));
  const drop = ({ active, over }: DragEndEvent) => {
    setDrag(null);
    if (!over) return;
    const productId = String(active.id).slice(2);
    const index = over.id === 'grid' ? Number.POSITIVE_INFINITY : tiles.findIndex((x) => TILE + x.productId === over.id);
    if (active.id === over.id || (over.id !== 'grid' && index < 0)) return;
    editPage((p) => placeTile(p, c, productId, index));
    setTileId(String(active.id).startsWith(TILE) ? productId : null);
  };

  const onKey = (e: KeyboardEvent) => {
    const key = e.key.toLowerCase();
    const ctrl = e.ctrlKey || e.metaKey;
    if (ctrl && key === 's') {
      e.preventDefault();
      if (draft.dirty.length && !saving) void save();
      return;
    }
    const el = e.target as HTMLInputElement;
    const typing = /TEXTAREA|SELECT/.test(el.tagName) || (el.tagName === 'INPUT' && !/radio|checkbox/.test(el.type));
    if (drag || typing || document.querySelector('[role=dialog]')) return;
    const run = ctrl ? { z: e.shiftKey ? draft.redo : draft.undo, y: draft.redo }[key] : tileId ? { delete: () => remove(tileId), backspace: () => remove(tileId), escape: () => setTileId(null) }[key] : undefined;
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

  const steps = <><IconButton icon={Undo2} label={t('common:undo')} disabled={!draft.canUndo} onClick={draft.undo} /><IconButton icon={Redo2} label={t('editor:redo')} disabled={!draft.canRedo} onClick={draft.redo} /></>;
  const toolbar = (
    <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-line bg-card px-3 py-2 sm:px-4">
      <Segmented<Surface> label={t('tab.layout')} value={surface} onChange={(v) => { setSurface(v); setPageId(null); setTileId(null); }} options={[{ value: 'pos', label: t('layout.pos') }, { value: 'waiter', label: t('layout.waiter') }]} />
      <span className="flex-1" />
      {wide || !page ? steps : null}
      <Button tone={pages.length || draft.dirty.length ? 'primary' : 'plain'} icon={Save} busy={saving} disabled={!draft.dirty.length} onClick={() => void save()}>{t('common:save')}</Button>
    </div>
  );
  const guard = <UnsavedGuard dirty={draft.dirty.length > 0} onSave={save} />;
  if (!c.products.length) return <>{toolbar}<Empty icon={LayoutGrid} title={t('menuEmpty')} body={t('layout.needProducts')} /></>;
  const posPages = draft.get('pos') ?? NONE;
  if (!page) {
    const fromPos = surface === 'waiter' && posPages.length > 0;
    return (
      <>
        {toolbar}
        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-5 sm:px-6">
          <h2 className="text-xl font-extrabold">{t(fromPos ? 'layout.usesPos' : 'layout.usesCategories')}</h2>
          <p className="mt-1 max-w-2xl text-pretty text-muted">{t('layout.start')}</p>
          <div className="mt-4 flex flex-wrap gap-2">
            {fromPos ? <Button tone="primary" onClick={() => replace(copyPages(posPages), '')}>{t('layout.fromPos')}</Button> : null}
            <Button tone={fromPos ? 'plain' : 'primary'} onClick={() => replace(pagesFromCategories(c), '')}>{t('layout.fromCategories')}</Button>
            <Button icon={Plus} onClick={addPage}>{t('layout.emptyPage')}</Button>
          </div>
          <h3 className="mt-7 mb-2 text-sm font-semibold text-muted">{t('layout.now')}</h3>
          <div inert className="rounded-card border border-line bg-bg p-3">
            <div className="flex flex-wrap gap-1.5">{live.map((p, i) => <span key={p.id} className={clsx(pageClass(i === 0), 'lg:!min-h-11 lg:!whitespace-nowrap')} style={i ? undefined : { background: pageColor(p.color) }}><span className="size-3 rounded-[4px]" style={{ background: i ? p.color : '#fff' }} />{p.name}</span>)}</div>
            <div className={clsx(GRID, 'mt-3')}>{live[0]?.tiles.slice(0, 18).map((x) => <div key={x.product.id} className={tileClass(x.wide, x.product.soldOut, photos)} style={{ '--tint': x.color } as CSSProperties}><TileFace p={x.product} type={type} f={f} photos={photos} /></div>)}</div>
          </div>
        </div>
        {guard}
      </>
    );
  }

  const auto = live[0]?.id === 'top' ? live[0] : undefined;
  const pageList = (
    <>
      {auto ? <p title={t('layout.auto')} className="flex min-h-11 items-center gap-2.5 px-3.5 text-[15px] leading-tight font-semibold text-muted"><span aria-hidden className="size-3 shrink-0 rounded-[4px]" style={{ background: auto.color }} />{auto.name}</p> : null}
      <SortableList items={pages} nameOf={(p) => p.name} className="space-y-0.5" onSort={(list) => draft.change(() => list)}>
        {(p, handle) => {
          const on = p.id === page.id;
          return (
            <div className={clsx(pageClass(on), '!gap-1 !px-1.5 max-lg:h-12 max-lg:!bg-transparent max-lg:text-ink')} style={on ? { background: pageColor(p.color) } : undefined}>
              <span className={clsx('[&>button]:!ml-0 [&>button]:!w-6', on && 'lg:[&>button]:!text-white')}>{handle}</span>
              <span aria-hidden className="mr-1 size-3 shrink-0 rounded-[4px]" style={{ background: on && wide ? '#fff' : p.color }} />
              <button type="button" aria-pressed={on} onClick={() => { setPageId(p.id); setTileId(null); if (!wide) setDialog(null); }} className="min-h-11 min-w-0 flex-1 text-left break-words">{p.name || t('layout.page', { n: pages.indexOf(p) + 1 })}</button>
            </div>
          );
        }}
      </SortableList>
    </>
  );
  const pageTools = (
    <div className="grid gap-1.5">
      <Button icon={Plus} tone="soft" className="!px-2" onClick={addPage}>{t('layout.addPage')}</Button>
      <Button tone="ghost" className="!h-auto min-h-11 !px-2 !whitespace-normal text-muted" onClick={() => { replace(NONE, t('layout.cleared')); setDialog(null); }}>{t(surface === 'waiter' && posPages.length ? 'layout.clearToPos' : 'layout.clear')}</Button>
    </div>
  );
  const source = <Source c={c} canDrag={wide} have={new Set(tiles.map((x) => x.productId))} colorOf={colorOf} onAdd={add} />;
  const settings = selected ? (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-2"><Button icon={ArrowLeft} disabled={at === 0} onClick={() => move(-1)}>{t('layout.before')}</Button><Button icon={ArrowRight} disabled={at === tiles.length - 1} onClick={() => move(1)}>{t('layout.after')}</Button></div>
      <Switch checked={!!selected.wide} label={t('layout.wide')} onChange={(on) => editPage((p) => setTile(p, c, selected.productId, { wide: on }))} />
      <div><ColorPicker label={t('common:color')} value={colorOf(selected.product, selected.color)} onChange={(color) => editPage((p) => setTile(p, c, selected.productId, { color }), `color:${selected.productId}`)} />
        {selected.color ? <Button tone="ghost" size="sm" className="mt-2 !px-1 text-primary-text" onClick={() => editPage((p) => setTile(p, c, selected.productId, { color: null }))}>{t('layout.ownColor')}</Button> : null}</div>
      <Button icon={Trash2} block onClick={() => remove(selected.productId)}>{t('layout.remove')}</Button>
    </div>
  ) : null;

  const grid = (
    <Grid phone={surface === 'waiter'} empty={!tiles.length}>
      <SortableContext items={tiles.map((x) => TILE + x.productId)} strategy={() => null}>
        {tiles.map((x) => <DragTile key={x.productId} id={TILE + x.productId} wide={!!x.wide} soldOut={x.product.soldOut} color={colorOf(x.product, x.color)} on={x.productId === tileId} phone={surface === 'waiter'} photos={photos} label={x.product.name} fresh={!!drag?.startsWith(SOURCE)} onClick={() => setTileId(x.productId === tileId ? null : x.productId)}><TileFace p={x.product} type={type} f={f} photos={photos} /></DragTile>)}
      </SortableContext>
    </Grid>
  );
  const dragged = drag ? products.get(drag.slice(2)) : undefined;
  const draggedTile = tiles.find((x) => TILE + x.productId === drag);
  return (
    <>
      {toolbar}
      <DndContext sensors={sensors} collisionDetection={detect} accessibility={speech} onDragStart={({ active }) => setDrag(String(active.id))} onDragCancel={() => setDrag(null)} onDragEnd={drop}>
        <div className="flex min-h-0 flex-1">
          {wide ? <nav aria-label={t('layout.pages')} className="flex w-[168px] shrink-0 flex-col border-r border-line bg-card"><div className="min-h-0 flex-1 overflow-y-auto p-2">{pageList}</div><div className="border-t border-line p-2">{pageTools}</div></nav> : null}
          <section className="flex min-w-0 flex-1 flex-col">
            {wide ? null : (
              <div className="no-bar flex shrink-0 gap-1.5 overflow-x-auto border-b border-line px-3 py-2">
                <IconButton icon={ListOrdered} tone="soft" label={t('layout.pages')} onClick={() => setDialog('pages')} />
                {pages.map((p) => { const on = p.id === page.id; return <button key={p.id} type="button" aria-pressed={on} onClick={() => { setPageId(p.id); setTileId(null); }} className={pageClass(on)} style={on ? { background: pageColor(p.color) } : undefined}><span aria-hidden className="size-3 rounded-[4px]" style={{ background: on ? '#fff' : p.color }} />{p.name}</button>; })}
              </div>
            )}
            <div className="flex shrink-0 items-center gap-1 px-3 pt-2 lg:px-4">
              <h2 className="truncate text-lg font-bold">{page.name}</h2><IconButton icon={Pencil} label={t('editNamed', { name: page.name })} onClick={() => setDialog('page')} />
              {page.categoryId ? <span className="flex min-w-0 max-lg:hidden items-center gap-1.5 text-sm text-muted"><Link2 aria-hidden className="size-4 shrink-0" /><span className="truncate">{t('layout.linked', { name: c.categories.find((x) => x.id === page.categoryId)?.name ?? '' })}</span></span> : null}
              {wide ? null : <><span className="flex-1" />{steps}</>}
            </div>
            {/* biome-ignore lint/a11y/noStaticElementInteractions: boş yere dokunmak seçimi kaldırır; klavyede Esc aynı işi yapar */}
            {/* biome-ignore lint/a11y/useKeyWithClickEvents: klavyede Esc */}
            <div className="min-h-0 flex-1 overflow-y-auto p-3 lg:px-4" onClick={(e) => e.target === e.currentTarget && setTileId(null)}>{grid}</div>
          </section>
          {wide ? (
            <aside aria-label={t('layout.source')} className="flex w-[372px] shrink-0 flex-col border-l border-line bg-card xl:w-[400px]">
              {selected ? <div className="min-h-0 flex-1 overflow-y-auto p-4"><h2 className="mb-4 flex items-center justify-between gap-2 text-lg font-bold">{selected.product.name}<IconButton icon={X} size="sm" label={t('unpick')} onClick={() => setTileId(null)} /></h2>{settings}</div> : source}
            </aside>
          ) : null}
        </div>
        {wide ? null : (
          <div className="shrink-0 border-t border-line bg-card px-3 py-2">
            {selected ? (
              <div className="flex items-center gap-1.5"><p className="min-w-0 flex-1 truncate font-bold">{selected.product.name}</p>
                <IconButton icon={ArrowLeft} tone="soft" label={t('layout.before')} disabled={at === 0} onClick={() => move(-1)} /><IconButton icon={ArrowRight} tone="soft" label={t('layout.after')} disabled={at === tiles.length - 1} onClick={() => move(1)} />
                <IconButton icon={Pencil} tone="soft" label={t('common:edit')} onClick={() => setDialog('color')} /><IconButton icon={Trash2} tone="soft" label={t('layout.remove')} onClick={() => remove(selected.productId)} /><IconButton icon={X} label={t('unpick')} onClick={() => setTileId(null)} />
              </div>
            ) : <Button block icon={Plus} onClick={() => setDialog('products')}>{t('layout.addProducts')}</Button>}
          </div>
        )}
        <DragOverlay dropAnimation={null}>{dragged ? <div className={clsx(tileClass(false, false, photos), drag?.startsWith(TILE) ? 'w-full' : 'w-[134px]', 'opacity-80 shadow-pop', surface === 'waiter' && !photos && '!h-[84px]')} style={{ '--tint': colorOf(dragged, draggedTile?.color) } as CSSProperties}><TileFace p={dragged} type={type} f={f} photos={photos} /></div> : null}</DragOverlay>
      </DndContext>
      {dialog === 'page' ? <PageDialog c={c} page={page} onChange={(part, key) => editPage((p) => { const { categoryId, ...rest } = { ...p, ...part }; return categoryId ? { ...rest, categoryId } : rest; }, key)} onDelete={removePage} onClose={() => setDialog(null)} /> : null}
      {dialog === 'pages' ? <Modal open size="sm" title={t('layout.pages')} onClose={() => setDialog(null)} footer={<div className="w-full">{pageTools}</div>}>{pageList}</Modal> : null}
      {dialog === 'products' ? <Modal open bare title={t('layout.addProducts')} subtitle={page.name} onClose={() => setDialog(null)}>{source}</Modal> : null}
      {dialog === 'color' && selected ? <Modal open size="sm" title={selected.product.name} onClose={() => setDialog(null)}>{settings}</Modal> : null}
      {guard}
    </>
  );
}

function Grid({ phone, empty, children }: { phone: boolean; empty: boolean; children: ReactNode }) {
  const { t } = useTranslation('catalog');
  const { setNodeRef, isOver } = useDroppable({ id: 'grid' });
  const body = (
    <div ref={setNodeRef} className={clsx(GRID, 'min-h-60 content-start rounded-card', empty && ['place-content-center border-2 border-dashed', isOver ? 'border-primary bg-primary-soft' : 'border-line-strong'])} style={phone ? { gridTemplateColumns: 'repeat(auto-fill,minmax(106px,1fr))' } : undefined}>
      {empty ? <p className="col-span-full max-w-xs px-6 text-center text-pretty text-muted">{t('layout.dropHere')}</p> : children}
    </div>
  );
  // Garson telefonunda bir sıraya kaç düğme sığdığı burada görünür.
  return phone ? <div className="mx-auto max-w-[375px] rounded-[22px] border-2 border-line-strong bg-bg p-3"><Smartphone aria-label={t('layout.waiter')} className="mx-auto mb-2 size-5 text-muted" />{body}</div> : body;
}
function DragTile({ id, wide, soldOut, color, on, phone, photos, label, fresh, onClick, children }: { id: string; wide: boolean; soldOut: boolean; color: string; on: boolean; phone: boolean; photos: boolean; label: string; fresh: boolean; onClick: () => void; children: ReactNode }) {
  const s = useSortable({ id });
  const over = s.isOver && !s.isDragging;
  const after = over && !fresh && s.activeIndex < s.overIndex;
  return (
    <div ref={s.setNodeRef} className={clsx('relative', wide && 'col-span-2')}>
      {over ? <span aria-hidden className={clsx('absolute -inset-y-1 z-10 w-1.5 rounded-full bg-primary', after ? '-right-[7px]' : '-left-[7px]')} /> : null}
      <button type="button" {...s.attributes} {...s.listeners} aria-pressed={on} aria-label={label} onClick={onClick} style={{ '--tint': color } as CSSProperties}
        className={clsx(tileClass(false, soldOut, photos), 'w-full cursor-grab', phone && !photos && '!h-[84px]', s.isDragging && 'opacity-30', on && 'ring-3 ring-primary')}>{children}</button>
    </div>
  );
}

/** Sayfaya eklenecek ürünler: dokununca sona eklenir, sürükleyince istenen yere. Telefonda liste sayfayı örttüğü için yalnız dokunulur. */
function Source({ c, canDrag, have, colorOf, onAdd }: { c: CatalogView; canDrag: boolean; have: ReadonlySet<string>; colorOf: (p: ProductView) => string; onAdd: (id: string) => void }) {
  const { t } = useTranslation('catalog');
  const [q, setQ] = useState('');
  const groups = useMemo(() => {
    const words = fold(q).split(/\s+/).filter(Boolean);
    return c.categories.map((category) => ({ category, products: c.products.filter((p) => p.categoryId === category.id && words.every((w) => fold(p.name).includes(w))) })).filter((g) => g.products.length);
  }, [c, q]);
  return (
    <>
      <div className="shrink-0 p-3 pb-2"><p className="mb-2 px-1 text-[15px] text-pretty text-muted">{t(canDrag ? 'layout.sourceHint' : 'layout.tapHint')}</p><SearchInput value={q} onChange={setQ} placeholder={t('search')} /></div>
      <div className="min-h-0 flex-1 overflow-y-auto px-3 pb-4">
        {groups.map(({ category, products }) => (
          <section key={category.id} className="mb-3">
            <h3 className="flex items-center gap-2 px-1 py-1.5 text-sm font-semibold text-muted"><span aria-hidden className="size-2.5 rounded-[3px]" style={{ background: category.color }} />{category.name}</h3>
            <div className="grid grid-cols-2 gap-1.5">{products.map((p) => <SourceItem key={p.id} p={p} canDrag={canDrag} color={colorOf(p)} have={have.has(p.id)} onAdd={onAdd} />)}</div>
          </section>
        ))}
        {groups.length ? null : <Empty icon={SearchX} title={t('notFound', { q })} />}
      </div>
    </>
  );
}
function SourceItem({ p, canDrag, color, have, onAdd }: { p: ProductView; canDrag: boolean; color: string; have: boolean; onAdd: (id: string) => void }) {
  const { t } = useTranslation('catalog');
  const d = useDraggable({ id: SOURCE + p.id, disabled: have || !canDrag });
  // Klavyede Enter ve boşluk ekler; sürükleme yalnız fare ve dokunmayladır.
  const { onKeyDown: _, ...listeners } = d.listeners ?? {};
  return (
    <button type="button" ref={d.setNodeRef} {...listeners} disabled={have} aria-label={have ? t('layout.onPage', { name: p.name }) : t('layout.addNamed', { name: p.name })} onClick={() => onAdd(p.id)} style={{ '--tint': color } as CSSProperties}
      className={clsx('flex min-h-12 min-w-0 items-center gap-2 rounded-ctl px-2.5 py-1.5 text-left text-[15px] leading-tight font-medium', have ? 'bg-sunk text-muted' : 'tint cursor-grab hover:brightness-[0.97]', d.isDragging && 'opacity-40')}>
      <span className="line-clamp-2 min-w-0 flex-1 break-words">{p.name}</span>{have ? <Check aria-hidden className="size-4 shrink-0" /> : <Plus aria-hidden className="size-4 shrink-0 text-muted" />}
    </button>
  );
}

function PageDialog({ c, page, onChange, onDelete, onClose }: { c: CatalogView; page: LayoutPage; onChange: (part: Partial<LayoutPage>, key?: string) => void; onDelete: () => void; onClose: () => void }) {
  const { t } = useTranslation('catalog');
  return (
    <Modal open size="sm" title={t('layout.pageSettings')} onClose={onClose} footer={<><Button icon={Trash2} className="mr-auto" onClick={onDelete}>{t('layout.deletePage')}</Button><Button tone="primary" onClick={onClose}>{t('common:ok')}</Button></>}>
      <form className="space-y-5" onSubmit={(e) => { e.preventDefault(); onClose(); }}>
        <Field label={t('common:name')}><Input autoFocus value={page.name} maxLength={120} onFocus={(e) => e.target.select()} onChange={(e) => onChange({ name: e.target.value }, 'name')} className="font-semibold" /></Field>
        <ColorPicker label={t('common:color')} value={page.color} onChange={(color) => onChange({ color }, 'color')} />
        <Field label={t('layout.link')} hint={t('layout.linkHint')}><Select value={page.categoryId ?? ''} onChange={(id) => onChange({ categoryId: id } as Partial<LayoutPage>)} options={[{ value: '', label: t('layout.notLinked') }, ...c.categories.map((x) => ({ value: x.id, label: x.name }))]} /></Field>
      </form>
    </Modal>
  );
}
