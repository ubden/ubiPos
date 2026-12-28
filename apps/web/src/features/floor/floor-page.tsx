import type { AreaView, DecorView, TableView } from '@ubipos/contracts';
import { newId } from '@ubipos/core';
import { useQuery } from '@tanstack/react-query';
import { Link, useNavigate } from '@tanstack/react-router';
import clsx from 'clsx';
import { Bike, LayoutGrid, List, PencilRuler, Plus, ShoppingBag, Store, TreePalm } from 'lucide-react';
import { useLayoutEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { type Format, useFormat } from '../../lib/format.ts';
import { useLongPress, useNow, useStored, useWide } from '../../lib/hooks.ts';
import { useSession, useSettings } from '../../lib/session.ts';
import { GuestOrdersButton } from '../qrmenu/guest-orders.tsx';
import { Badge, Button, Chip, Empty, IconButton, Loading, PageHeader, Segmented } from '../../ui/index.ts';
import { GuestsModal } from './pickers.tsx';
import { NextSteps } from './next-steps.tsx';
import { TableSheet } from './table-sheet.tsx';
import { CardTable, DOT, PlanTable } from './table-tile.tsx';
import { joinedNames, openOrdersQuery, orderLink, useFloor } from './use-floor.ts';

type Filter = 'all' | 'free' | 'busy' | 'mine';
const STATES = ['occupied', 'ready', 'bill', 'reserved', 'attention'] as const;

export default function FloorPage() {
  const { t } = useTranslation('floor');
  const { data } = useFloor();
  const { data: open } = useQuery(openOrdersQuery);
  const f = useFormat();
  const { user, can, venue } = useSession();
  const settings = useSettings();
  const wide = useWide();
  const go = useNavigate();
  const [view, setView] = useStored<'plan' | 'list'>('qa-floor-view', wide ? 'plan' : 'list');
  const [areaId, setArea] = useStored<string | null>('qa-area', null);
  const [filter, setFilter] = useState<Filter>('all');
  const [sheet, setSheet] = useState<string | null>(null);
  const [ask, setAsk] = useState<TableView | null>(null);
  if (!data) return <Loading />;
  const others = open?.filter((o) => o.type !== 'dine_in') ?? [];
  if (!data.tables.length) {
    return (
      <>
        <PageHeader title={t('common:nav.floor')} />
        <div className="no-bar flex shrink-0 gap-2 overflow-x-auto px-4 pb-3 sm:px-6"><Others list={others} f={f} /></div>
        <Empty icon={LayoutGrid} title={t('empty.title')} body={t('empty.body')} action={<div className="flex flex-wrap justify-center gap-2">{can('floor.manage') ? <Button tone="primary" icon={PencilRuler} onClick={() => void go({ to: '/floor/edit' })}>{t('empty.draw')}</Button> : null}<Button icon={ShoppingBag} onClick={() => void go({ to: '/quick' })}>{t('common:nav.quick')}</Button></div>} />
      </>
    );
  }
  const areas = data.areas.filter((a) => !user?.areaIds.length || user.areaIds.includes(a.id));
  const area = areas.find((a) => a.id === areaId) ?? areas[0];
  const showAll = view === 'list' && areaId === 'all';
  const shown = data.tables.filter((x) => (showAll ? areas.some((a) => a.id === x.areaId) : x.areaId === area?.id));
  const match = (x: TableView) => filter === 'all' || (filter === 'free' ? !x.order : filter === 'busy' ? !!x.order : x.order?.waiterId === user?.id);
  const busy = data.tables.filter((x) => x.order).length;
  const tap = (x: TableView) => {
    const root = x.joinedToId ? data.tables.find((y) => y.id === x.joinedToId) : x;
    if (x.state === 'attention') return setSheet(x.id);
    if (!root?.order && settings.orders.askGuests) return setAsk(root ?? x);
    void go(orderLink(x, data.tables));
  };
  const sheetTable = data.tables.find((x) => x.id === sheet);
  return (
    <>
      <PageHeader title={<span className="flex items-center gap-3">{t('common:nav.floor')}<Badge hue={busy ? 'primary' : 'gray'}>{t('busy', { n: busy, total: data.tables.length })}</Badge></span>}>
        <GuestOrdersButton count={data.tables.reduce((a, x) => a + x.pendingGuestOrders, 0)} />
        <Segmented size="sm" label={t('filter.label')} value={filter} onChange={setFilter} className="max-sm:order-1 max-sm:flex-1 max-sm:basis-3/4" options={(['all', 'free', 'busy', 'mine'] as const).map((k) => ({ value: k, label: t(`filter.${k}`) }))} />
        <Segmented size="sm" label={t('view')} value={view} onChange={setView} options={[{ value: 'plan', label: <span className="max-sm:sr-only">{t('plan')}</span>, icon: LayoutGrid }, { value: 'list', label: <span className="max-sm:sr-only">{t('list')}</span>, icon: List }]} />
        {can('floor.manage') ? <IconButton icon={PencilRuler} label={t('editPlan')} className="max-sm:order-2" onClick={() => void go({ to: '/floor/edit' })} /> : null}
      </PageHeader>
      <NextSteps />
      <div className="no-bar flex shrink-0 items-center gap-2 overflow-x-auto px-4 pb-3 sm:px-6">
        {areas.length > 1 ? (
          <>
          {view === 'list' ? <Chip on={showAll} onClick={() => setArea('all')}>{t('common:all')}</Chip> : null}
          {areas.map((a) => {
            const alert = data.tables.some((x) => x.areaId === a.id && (x.state === 'attention' || x.state === 'ready'));
            return <Chip key={a.id} className="shrink-0 whitespace-nowrap" on={!showAll && a.id === area?.id} onClick={() => setArea(a.id)}>{a.name}{alert && a.id !== area?.id ? <span className="size-2.5 rounded-full bg-coral" /> : null}</Chip>;
          })}
          <span aria-hidden className="mx-1 h-7 w-px shrink-0 bg-line-strong" />
          </>
        ) : null}
        <Others list={others} f={f} />
      </div>
      {view === 'plan' && area ? <Plan key={area.id} area={area} tables={shown} decor={data.decor.filter((d) => d.areaId === area.id)} f={f} match={match} all={data.tables} onTap={tap} onLong={(x) => setSheet(x.id)} />
        : <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-6 sm:px-6"><div className="grid grid-cols-[repeat(auto-fill,minmax(108px,1fr))] gap-2.5 sm:grid-cols-[repeat(auto-fill,minmax(132px,1fr))]">{shown.filter(match).map((x) => <ListTile key={x.id} t={x} all={data.tables} f={f} onTap={() => tap(x)} onLong={() => setSheet(x.id)} />)}</div>
          {shown.some(match) ? null : <Empty icon={LayoutGrid} title={t('noMatch')} />}</div>}
      <footer className="no-print hidden shrink-0 flex-wrap items-center gap-x-5 gap-y-1 border-t border-line px-6 py-2 text-sm text-muted md:flex">
        {STATES.map((s) => <span key={s} className="flex items-center gap-1.5"><span aria-hidden className={clsx('size-3 rounded-[4px]', DOT[s])} />{t(`state.${s}`)}</span>)}
        <span className="ml-auto">{venue.name}</span>
      </footer>
      {sheetTable ? <TableSheet table={sheetTable} all={data.tables} onClose={() => setSheet(null)} /> : null}
      {ask ? <GuestsModal title={ask.name} onClose={() => setAsk(null)} onPick={(n) => { setAsk(null); void go(orderLink(ask, data.tables, n)); }} /> : null}
    </>
  );
}

/** Masası olmayan açık siparişler gözden kaçmasın diye planın üstünde durur. */
function Others({ list, f }: { list: { id: string; type: string; title: string; total: number; openedAt: number }[]; f: Format }) {
  const { t } = useTranslation('floor');
  const { can } = useSession();
  const now = useNow(30_000);
  const go = useNavigate();
  if (!list.length && !can('orders.take')) return null;
  return (
    <>
      <button type="button" onClick={() => void go({ to: '/order/$id', params: { id: newId() }, search: { type: 'takeaway' } as never })} className="flex h-11 shrink-0 items-center gap-2 rounded-full border-2 border-dashed border-line-strong px-4 text-[15px] font-semibold text-muted hover:border-primary hover:text-primary-text"><Plus aria-hidden className="size-5" />{t('common:type.takeaway')}</button>
      {list.map((o) => (
        <Link key={o.id} to="/order/$id" params={{ id: o.id }} className="flex h-11 shrink-0 items-center gap-2.5 rounded-full border border-line-strong bg-card px-4">
          {o.type === 'delivery' ? <Bike aria-hidden className="size-5 text-teal-text" /> : <ShoppingBag aria-hidden className="size-5 text-teal-text" />}
          <span className="leading-tight"><span className="block max-w-40 truncate text-[15px] font-semibold">{o.title}</span><span className="block text-[13px] text-muted"><span className="num">{f.short(o.total)}</span>, {f.elapsed(now - o.openedAt)}</span></span>
        </Link>
      ))}
    </>
  );
}
function ListTile({ t, all, f, onTap, onLong }: { t: TableView; all: TableView[]; f: Format; onTap: () => void; onLong: () => void }) {
  const now = useNow(30_000);
  return <CardTable t={t} f={f} now={now} joined={joinedNames(t.id, all)} handlers={useLongPress(onTap, onLong)} />;
}
function PlanTile({ t, all, f, dim, onTap, onLong }: { t: TableView; all: TableView[]; f: Format; dim: boolean; onTap: () => void; onLong: () => void }) {
  const now = useNow(30_000);
  return <PlanTable t={t} f={f} now={now} dim={dim} joined={joinedNames(t.id, all)} handlers={useLongPress(onTap, onLong)} />;
}

export function Decor({ d }: { d: Pick<DecorView, 'kind' | 'label'> }) {
  if (d.kind === 'wall') return <span className="block size-full rounded-[3px] bg-line-strong" />;
  if (d.kind === 'door') return <span className="block size-full rounded-[3px] border-2 border-dashed border-line-strong" />;
  if (d.kind === 'plant') return <span className="grid size-full place-items-center rounded-full bg-green-soft text-green-text"><TreePalm aria-hidden className="size-3/5" strokeWidth={1.6} /></span>;
  if (d.kind === 'counter') return <span className="flex size-full items-center justify-center gap-2 rounded-ctl border-2 border-line-strong bg-sunk text-lg font-semibold text-muted"><Store aria-hidden className="size-6" />{d.label}</span>;
  return <span className="grid size-full place-items-center text-xl font-bold text-muted">{d.label}</span>;
}

/** Plan ekrana sığacak kadar küçülür; okunamayacak kadar küçülecekse kaydırılır. */
function Plan({ area, tables, decor, f, match, all, onTap, onLong }: { area: AreaView; tables: TableView[]; decor: DecorView[]; f: Format; match: (t: TableView) => boolean; all: TableView[]; onTap: (t: TableView) => void; onLong: (t: TableView) => void }) {
  const box = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(0);
  // Boş kenarlar kırpılır: masalar alanı doldursun.
  const items = [...tables, ...decor];
  const pad = 30;
  const x0 = Math.min(...items.map((i) => i.x), area.width) - pad;
  const y0 = Math.min(...items.map((i) => i.y), area.height) - pad;
  const w = Math.max(...items.map((i) => i.x + i.w), 300) + pad - x0;
  const h = Math.max(...items.map((i) => i.y + i.h), 200) + pad - y0;
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const fit = () => setScale(Math.max(0.56, Math.min(1.15, (el.clientWidth - 16) / w, (el.clientHeight - 8) / h)));
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, [w, h]);
  return (
    <div ref={box} className="min-h-0 flex-1 overflow-auto px-2 sm:px-4">
      {scale ? (
        <div className="mx-auto" style={{ width: w * scale, height: h * scale }}>
          <div className="relative origin-top-left" style={{ width: w, height: h, transform: `scale(${scale})` }}>
            <div className="absolute" style={{ left: -x0, top: -y0 }}>
              {decor.map((d) => <div key={d.id} aria-hidden className="absolute" style={{ left: d.x, top: d.y, width: d.w, height: d.h, transform: d.rotation ? `rotate(${d.rotation}deg)` : undefined }}><Decor d={d} /></div>)}
              {tables.map((x) => <PlanTile key={x.id} t={x} all={all} f={f} dim={!match(x)} onTap={() => onTap(x)} onLong={() => onLong(x)} />)}
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
