import type { KitchenTicketView, KitchenView } from '@ubipos/contracts';
import { useQuery } from '@tanstack/react-query';
import clsx from 'clsx';
import { Ban, BellRing, Check, ChefHat, CircleSlash, Flame, History, ListOrdered, Moon, Printer, Sun, Undo2, Volume2, VolumeX } from 'lucide-react';
import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { api } from '../../lib/api.ts';
import { fold, useCatalog } from '../../lib/catalog.ts';
import { useFormat } from '../../lib/format.ts';
import { useCommand, useNow, useStored, useWide } from '../../lib/hooks.ts';
import { queryClient } from '../../lib/query.ts';
import { useSession } from '../../lib/session.ts';
import { toast } from '../../lib/toast.ts';
import { Badge, Button, Empty, IconButton, Loading, Modal, SearchInput, Switch } from '../../ui/index.ts';
import { itemTotals, openItems, place, tone } from './board.ts';

const setTicket = (id: string, patch: (t: KitchenTicketView) => KitchenTicketView | null) =>
  queryClient.setQueriesData<KitchenView>({ queryKey: ['kitchen'] }, (v) => v && { ...v, tickets: v.tickets.flatMap((t) => (t.id === id ? (patch(t) ?? []) : t)) });

export default function KitchenPage() {
  const { t } = useTranslation('kitchen');
  const { device, can } = useSession();
  const [station, setStation] = useStored<string>('qa-kds-station', '');
  const only = device.mode === 'kitchen' && device.stationId ? device.stationId : station;
  const { data } = useQuery({ queryKey: ['kitchen', only], queryFn: () => api.get<KitchenView>(`/kitchen${only ? `?station=${only}` : ''}`), placeholderData: (o) => o });
  const [dark, setDark] = useStored('qa-kds-dark', true);
  const [mute, setMute] = useStored('qa-mute', false);
  const [totals, setTotals] = useStored('qa-kds-totals', false);
  const [dialog, setDialog] = useState<'recent' | 'soldOut' | null>(null);
  const wide = useWide();
  const now = useNow(1000);
  const drift = useRef(0);
  useEffect(() => {
    // Cihazın saati yanlış olsa da bekleme süresi sunucuya göre sayılır.
    if (data) drift.current = data.now - Date.now();
  }, [data]);

  const move = useCommand(({ id, to }: { id: string; to: string }) => api.post(`/kitchen/tickets/${id}/status`, { to }), { refresh: [['kitchen']] });
  const go = (k: KitchenTicketView, to: KitchenTicketView['status'], quiet = false) => {
    navigator.vibrate?.(12);
    setTicket(k.id, (x) => (to === 'served' ? null : { ...x, status: to, readyAt: to === 'ready' ? Date.now() : null }));
    move.mutate({ id: k.id, to });
    if (!quiet && to === 'ready') toast(t('doneToast', { title: k.title }), { action: { label: t('common:undo'), run: () => go({ ...k, status: 'ready' }, 'preparing', true) } });
  };
  const mark = useCommand(({ id, line, done }: { id: string; line: string; done: boolean }) => api.post(`/kitchen/tickets/${id}/items/${line}`, { done }), { refresh: [['kitchen']] });
  const toggle = (k: KitchenTicketView, line: string, done: boolean) => {
    setTicket(k.id, (x) => ({ ...x, items: x.items.map((i) => (i.lineId === line ? { ...i, done } : i)) }));
    mark.mutate({ id: k.id, line, done });
  };
  const reprint = useCommand((id: string) => api.post(`/kitchen/tickets/${id}/reprint`), { onDone: () => toast(t('reprinted')) });

  const active = useMemo(() => data?.tickets.filter((k) => k.kind !== 'order' || k.status === 'new' || k.status === 'preparing') ?? [], [data]);
  const ready = data?.tickets.filter((k) => k.kind === 'order' && k.status === 'ready') ?? [];
  const held = data?.tickets.filter((k) => k.status === 'held') ?? [];
  const box = useRef<HTMLDivElement>(null);
  const [cols, setCols] = useState(3);
  const loaded = !!data;
  // biome-ignore lint/correctness/useExhaustiveDependencies: kutu ilk veriden sonra çizilir
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setCols(Math.max(1, Math.floor((el.clientWidth + 12) / 292))));
    ro.observe(el);
    return () => ro.disconnect();
  }, [loaded]);
  const columns = useMemo(() => place(active, cols), [active, cols]);
  if (!data) return <Loading />;
  const stationOf = (id: string) => data.stations.find((s) => s.id === id);
  return (
    <div data-theme={dark ? 'dark' : 'light'} className="flex min-h-0 flex-1 flex-col bg-bg text-ink">
      <header className="flex min-h-16 shrink-0 items-center gap-2 border-b border-line bg-card px-3 sm:px-4">
        {device.mode === 'kitchen' && device.stationId ? <h1 className="flex-1 truncate text-xl font-extrabold">{stationOf(device.stationId)?.name}</h1> : (
          <div className="no-bar flex min-w-0 flex-1 gap-2 overflow-x-auto" role="group" aria-label={t('stations')}>
            {[{ id: '', name: t('common:all'), color: '' }, ...data.stations].map((s) => (
              <button key={s.id} type="button" aria-pressed={only === s.id} onClick={() => setStation(s.id)} className={clsx('flex h-11 shrink-0 items-center gap-2 rounded-full px-4 font-semibold', only === s.id ? 'bg-ink text-bg' : 'bg-sunk hover:bg-line')}>{s.color ? <span aria-hidden className="size-2.5 rounded-full" style={{ background: s.color }} /> : null}{s.name}</button>
            ))}
          </div>
        )}
        <IconButton icon={ListOrdered} label={t('totals')} tone={totals ? 'primary' : 'ghost'} aria-pressed={totals} onClick={() => setTotals(!totals)} />
        {can('kitchen.sold_out') ? <IconButton icon={CircleSlash} label={t('soldOut')} onClick={() => setDialog('soldOut')} /> : null}
        <IconButton icon={History} label={t('recent')} onClick={() => setDialog('recent')} />
        <IconButton icon={mute ? VolumeX : Volume2} label={t('common:sound')} aria-pressed={!mute} onClick={() => setMute(!mute)} />
        <IconButton icon={dark ? Sun : Moon} label={t('common:theme.label')} onClick={() => setDark(!dark)} className="max-sm:hidden" />
      </header>
      <div className="flex min-h-0 flex-1 max-lg:flex-col">
        <div className="min-h-0 flex-1 overflow-y-auto p-3">
          <div ref={box}>
            {active.length ? (
              <div className="flex items-start gap-3">
                {columns.map((col, i) => (
                  <div key={i} className="flex min-w-0 flex-1 flex-col gap-3">
                    {col.map((k) => <TicketCard key={k.id} k={k} now={now + drift.current} station={only ? undefined : stationOf(k.stationId)} limits={stationOf(k.stationId)} onStart={() => go(k, 'preparing')} onDone={() => go(k, k.kind === 'order' ? 'ready' : 'served')} onItem={(line, done) => toggle(k, line, done)} onPrint={() => reprint.mutate(k.id)} />)}
                  </div>
                ))}
              </div>
            ) : <Empty icon={ChefHat} title={t('empty')} body={t('emptyBody')} />}
          </div>
          {held.length ? (
            <section className="mt-6">
              <h2 className="mb-2 px-1 font-bold text-muted">{t('held')}</h2>
              <ul className="grid grid-cols-[repeat(auto-fill,minmax(240px,1fr))] gap-3">
                {held.map((k) => <li key={k.id} className="held-lines rounded-card border border-line bg-card p-3.5"><p className="flex items-baseline justify-between gap-2"><span className="text-lg font-bold">{k.title}</span>{k.course > 1 ? <span className="text-sm font-semibold text-muted">{t('pos:courseN', { n: k.course })}</span> : null}</p><p className="mt-1 text-muted">{k.items.map((i) => `${i.qty / 1000}× ${i.name}`).join(', ')}</p></li>)}
              </ul>
            </section>
          ) : null}
        </div>
        {totals ? <Totals list={active} /> : null}
        {ready.length ? (
          <aside className="shrink-0 border-line bg-card max-lg:max-h-[30dvh] max-lg:border-t lg:w-64 lg:border-l">
            <h2 className="flex h-12 items-center gap-2 px-4 font-bold text-green-text"><BellRing aria-hidden className="size-5" />{t('ready')}<span className="num ml-auto">{ready.length}</span></h2>
            <ul className="no-bar gap-2 overflow-auto px-3 pb-3 max-lg:flex lg:max-h-[calc(100%-48px)] lg:space-y-2">
              {ready.map((k) => (
                <li key={k.id} className="flex shrink-0 items-stretch overflow-hidden rounded-ctl bg-green-soft max-lg:w-60">
                  <button type="button" onClick={() => go(k, 'served')} className="min-w-0 flex-1 px-3.5 py-2.5 text-left"><span className="flex items-baseline justify-between gap-2 text-lg font-bold">{k.title}{k.readyAt ? <Clock ms={now + drift.current - k.readyAt} className="text-base font-semibold text-green-text" /> : null}</span><span className="block truncate text-sm text-muted">{k.order.waiter ?? k.subtitle}</span><span className="mt-1 block font-semibold text-green-text">{t('serve')}</span></button>
                  <button type="button" aria-label={t('common:undo')} title={t('common:undo')} onClick={() => go(k, 'preparing', true)} className="grid w-11 place-items-center border-l border-line text-muted hover:text-ink"><Undo2 aria-hidden className="size-5" /></button>
                </li>
              ))}
            </ul>
          </aside>
        ) : null}
      </div>
      {dialog === 'recent' ? (
        <Modal open onClose={() => setDialog(null)} title={t('recent')} size="md">
          {data.recent.length ? <ul className="-my-3 divide-y divide-line">{data.recent.map((k) => <Recent key={k.id} k={k} onBack={() => { move.mutate({ id: k.id, to: 'ready' }); setDialog(null); }} onPrint={() => reprint.mutate(k.id)} />)}</ul> : <Empty icon={History} title={t('noRecent')} />}
        </Modal>
      ) : null}
      {dialog === 'soldOut' ? <SoldOut onClose={() => setDialog(null)} /> : null}
      {wide ? null : <span className="safe-bottom" />}
    </div>
  );
}
function Clock({ ms, className }: { ms: number; className?: string }) {
  const s = Math.max(0, Math.floor(ms / 1000));
  return <span className={clsx('num', className)}>{Math.floor(s / 60)}:{String(s % 60).padStart(2, '0')}</span>;
}
const HEAD = { fresh: 'bg-sunk', warn: 'bg-amber text-[#14202b]', late: 'bg-coral text-white' } as const;

function TicketCard({ k, now, station, limits, onStart, onDone, onItem, onPrint }: { k: KitchenTicketView; now: number; station: KitchenView['stations'][number] | undefined; limits: KitchenView['stations'][number] | undefined; onStart: () => void; onDone: () => void; onItem: (line: string, done: boolean) => void; onPrint: () => void }) {
  const { t } = useTranslation('kitchen');
  const f = useFormat();
  const since = k.firedAt ?? k.createdAt;
  const look = tone(now - since, limits);
  const order = k.kind === 'order';
  const meta = [k.subtitle || (k.order.type === 'dine_in' ? '' : t(`common:type.${k.order.type}`)), k.order.waiter, k.order.guests ? t('floor:people', { count: k.order.guests }) : '', station?.name].filter(Boolean).join(', ');
  let hint: ReactNode = null;
  if (k.order.note && order) hint = <p className="bg-amber-soft px-4 py-2 font-semibold text-amber-text">{k.order.note}</p>;
  return (
    <article className={clsx('animate-pop overflow-hidden rounded-card border bg-card', order ? (look === 'late' ? 'border-coral' : 'border-line') : 'border-2 border-coral')}>
      <header className={clsx('flex items-start gap-2 px-4 py-2.5', order ? HEAD[look] : 'bg-coral-soft text-coral-text')}>
        <div className="min-w-0 flex-1">
          <h3 className="flex items-center gap-2 text-[22px] leading-tight font-extrabold break-words">{order ? null : <Ban aria-hidden className="size-6" />}{k.title}</h3>
          <p className={clsx('truncate text-[15px]', order && look === 'fresh' ? 'text-muted' : 'opacity-85')}>{order ? meta : t(`kind.${k.kind}`)}</p>
        </div>
        <div className="text-right"><Clock ms={now - since} className="text-[22px] leading-tight font-bold" />{k.course > 1 ? <p className="text-sm font-semibold">{t('pos:courseN', { n: k.course })}</p> : null}</div>
      </header>
      {hint}
      <ul className="divide-y divide-line">
        {k.items.map((i) => {
          const left = i.qty - (i.voided ?? 0);
          const gone = left <= 0;
          return (
            <li key={i.lineId}>
              <button type="button" disabled={!order || gone} aria-pressed={!!i.done} onClick={() => onItem(i.lineId, !i.done)} className={clsx('flex w-full items-start gap-3 px-4 py-2.5 text-left disabled:cursor-default', !gone && order && 'hover:bg-ink/4', (i.done || gone) && 'opacity-45')}>
                <span className="num min-w-7 text-[22px] leading-snug font-bold">{f.qty(gone ? i.qty : left)}</span>
                <span className="min-w-0 flex-1">
                  <span className={clsx('block text-lg leading-snug font-bold', (gone || !order) && 'line-through')}>{i.name}{i.portion ? <span className="font-medium">, {i.portion}</span> : null}</span>
                  {i.modifiers.map((m) => <span key={m} className="block leading-snug">{m}</span>)}
                  {i.note ? <span className="mt-0.5 block font-bold text-amber-text">{i.note}</span> : null}
                  {i.voided && !gone ? <Badge hue="coral" className="mt-1">{t('pos:voided', { n: f.qty(i.voided) })}</Badge> : null}
                </span>
                {i.done ? <Check aria-hidden className="mt-1 size-6 shrink-0 text-green-text" strokeWidth={3} /> : null}
              </button>
            </li>
          );
        })}
      </ul>
      <footer className="flex gap-2 border-t border-line p-2">
        {order ? <IconButton icon={Printer} label={t('reprint')} onClick={onPrint} size="lg" className="!size-12 text-muted" /> : null}
        {order ? <button type="button" aria-pressed={k.status === 'preparing'} onClick={onStart} disabled={k.status === 'preparing'} title={t('start')} aria-label={t('start')} className={clsx('grid size-12 shrink-0 place-items-center rounded-ctl', k.status === 'preparing' ? 'text-amber' : 'text-muted hover:bg-sunk')}><Flame aria-hidden className={clsx('size-6', k.status === 'preparing' && 'fill-current')} /></button> : null}
        <Button tone={order ? 'green' : 'coral'} size="lg" className="!h-12 flex-1" icon={Check} onClick={onDone}>{t(order ? 'done' : 'seen')}</Button>
      </footer>
    </article>
  );
}
function Totals({ list }: { list: KitchenTicketView[] }) {
  const { t } = useTranslation('kitchen');
  const f = useFormat();
  return (
    <aside className="shrink-0 overflow-y-auto border-line bg-card max-lg:max-h-[34dvh] max-lg:border-t lg:w-72 lg:border-l">
      <h2 className="sticky top-0 bg-card px-4 py-3 font-bold">{t('totals')}</h2>
      <ul className="divide-y divide-line px-4 pb-4">{itemTotals(list).map((x) => <li key={x.key} className="flex items-baseline gap-3 py-2"><span className="num min-w-8 text-2xl font-bold">{f.qty(x.qty)}</span><span className="min-w-0"><span className="block font-semibold">{x.name}</span>{x.detail ? <span className="block text-sm text-muted">{x.detail}</span> : null}</span></li>)}</ul>
      {list.some((k) => openItems(k).length) ? null : <p className="px-4 pb-4 text-muted">{t('empty')}</p>}
    </aside>
  );
}
function Recent({ k, onBack, onPrint }: { k: KitchenTicketView; onBack: () => void; onPrint: () => void }) {
  const { t } = useTranslation('kitchen');
  const f = useFormat();
  return (
    <li className="flex items-center gap-3 py-3">
      <div className="min-w-0 flex-1"><p className="font-bold">{k.title}<span className="num ml-2 font-medium text-muted">{k.servedAt ? f.time(k.servedAt) : ''}</span></p><p className="text-sm text-muted">{k.items.map((i) => `${f.qty(i.qty)}× ${i.name}`).join(', ')}</p></div>
      <IconButton icon={Printer} label={t('reprint')} onClick={onPrint} />
      <Button icon={Undo2} onClick={onBack}>{t('recall')}</Button>
    </li>
  );
}
function SoldOut({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation('kitchen');
  const catalog = useCatalog();
  const [q, setQ] = useState('');
  const set = useCommand((v: { id: string; soldOut: boolean }) => api.post(`/products/${v.id}/sold-out`, { soldOut: v.soldOut }), { refresh: [['catalog']] });
  const needle = fold(q);
  const list = (catalog?.products ?? []).filter((p) => !needle || fold(p.name).includes(needle)).sort((a, b) => Number(b.soldOut) - Number(a.soldOut));
  return (
    <Modal open onClose={onClose} title={t('soldOut')} subtitle={t('soldOutHint')} size="md" bare>
      <div className="sticky top-0 z-10 bg-card p-4 pb-2"><SearchInput value={q} onChange={setQ} placeholder={t('pos:searchProduct')} /></div>
      <div className="divide-y divide-line px-5 pb-4">{list.slice(0, 80).map((p) => <Switch key={p.id} label={p.name} checked={!p.soldOut} hint={p.soldOut ? t('pos:soldOut') : undefined} onChange={(on) => set.mutate({ id: p.id, soldOut: !on })} />)}</div>
    </Modal>
  );
}
