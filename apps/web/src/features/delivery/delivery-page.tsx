import type { DeliveryBoard, DeliveryCard } from '@ubipos/contracts';
import { useNavigate } from '@tanstack/react-router';
import clsx from 'clsx';
import { Bike, Check, ChefHat, PhoneIncoming, Plus, RotateCcw, SquarePen, Users } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { api } from '../../lib/api.ts';
import { useFormat } from '../../lib/format.ts';
import { useCommand, useNow, useWide } from '../../lib/hooks.ts';
import { useCan } from '../../lib/session.ts';
import { showError, toast } from '../../lib/toast.ts';
import { Button, Chip, Empty, Failed, Loading, PageHeader, Segmented } from '../../ui/index.ts';
import { RecentCalls, useMissedCalls } from './calls.tsx';
import { CourierPicker, CouriersDialog, SettleDialog, useCourierState } from './couriers.tsx';
import { CourierScreen } from './courier-view.tsx';
import { assignable, type Column, COLUMNS, columnOf, openNewDelivery, refresh, useBoard, useMove } from './data.ts';
import { DeliverDialog } from './deliver-dialog.tsx';
import { Detail } from './detail.tsx';
import { OrderCard, type Primary } from './order-card.tsx';

export default function DeliveryPage() {
  const { t } = useTranslation('delivery');
  const { data, error, refetch } = useBoard();
  if (error && !data) return <><PageHeader title={t('title')} /><Failed error={error} onRetry={() => void refetch()} /></>;
  if (!data) return <><PageHeader title={t('title')} /><Loading /></>;
  return data.mode === 'courier' ? <CourierScreen board={data} /> : <Dispatch board={data} />;
}

type Dialog = { kind: 'couriers' } | { kind: 'calls' } | { kind: 'settle' | 'detail' | 'deliver' | 'send'; id: string } | { kind: 'assign'; ids: string[] };

function Dispatch({ board }: { board: DeliveryBoard }) {
  const { t } = useTranslation('delivery');
  const f = useFormat();
  const go = useNavigate();
  const wide = useWide();
  const now = useNow();
  const canSettle = useCan('cash.session');
  const missed = useMissedCalls();
  const state = useCourierState();
  const move = useMove();
  const [tab, setTab] = useState<Column>('new');
  const [picked, setPicked] = useState<string[]>([]);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const { cards, couriers } = board;
  const active = couriers.filter((c) => c.active);
  const chosen = cards.filter((c) => picked.includes(c.id) && assignable(c));
  const find = (id: string) => cards.find((c) => c.id === id);
  const close = () => setDialog(null);
  const leave = useCommand((c: DeliveryCard) => api.post('/deliveries/assign', { orderIds: [c.id], courierId: c.courierId, leave: true }), {
    refresh, onDone: (_, c) => toast(t('moved.on_way', { n: c.number }), { action: { label: t('common:undo'), run: () => void api.post(`/deliveries/${c.id}/move`, { status: c.status }).catch(showError) } }),
  });

  /** Kartın sıradaki işi; her kartta tek düğme vardır. */
  const primaryOf = (c: DeliveryCard): Primary | null => {
    const busy = (move.isPending && move.variables.card.id === c.id) || (leave.isPending && leave.variables.id === c.id);
    if (!c.paid && (c.drafts || !c.items.length)) return { label: t('action.finish'), icon: SquarePen, run: () => void go({ to: '/order/$id', params: { id: c.id }, search: { from: 'delivery' } as never }) };
    if (c.status === 'new' || c.status === 'preparing') return { label: t('action.ready'), icon: ChefHat, busy, run: () => move.mutate({ card: c, to: 'ready' }) };
    if (c.status === 'returned') return c.paid ? null : { label: t('action.again'), icon: RotateCcw, busy, run: () => move.mutate({ card: c, to: 'ready' }) };
    if (c.status === 'ready' && c.type === 'delivery') return { label: t('action.left'), icon: Bike, busy, run: () => (c.courierId || !active.length ? leave.mutate(c) : setDialog({ kind: 'send', id: c.id })) };
    if (c.status === 'delivered') return null;
    return { label: t(c.type === 'takeaway' ? 'action.handOver' : 'action.delivered'), icon: Check, busy, run: () => (c.paid || c.remaining <= 0 ? move.mutate({ card: c, to: 'delivered' }) : setDialog({ kind: 'deliver', id: c.id })) };
  };
  const toggle = (id: string) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));
  // Dönen paket ve sözü geçen sipariş üstte; teslim edilenlerde en yeni üstte.
  const sorted = (k: Column) => cards.filter((c) => columnOf(c) === k).sort((a, b) => (k === 'done' ? (b.deliveredAt ?? 0) - (a.deliveredAt ?? 0) : Number(b.status === 'returned') - Number(a.status === 'returned') || (a.promisedAt ?? a.openedAt) - (b.promisedAt ?? b.openedAt)));
  const list = (k: Column) => {
    const items = sorted(k);
    return items.length ? <div className="space-y-3">{items.map((c) => <OrderCard key={c.id} c={c} now={now} primary={primaryOf(c)} selected={picked.includes(c.id)} onSelect={assignable(c) ? () => toggle(c.id) : undefined} onOpen={() => setDialog({ kind: 'detail', id: c.id })} />)}</div> : <p className="px-1 py-6 text-center text-[15px] text-muted">{t(`empty.${k}`)}</p>;
  };
  const count = (k: Column) => cards.filter((c) => columnOf(c) === k).length;
  const busyCouriers = active.filter((c) => c.out || c.unsettled || c.cash);
  const detail = dialog?.kind === 'detail' ? find(dialog.id) : undefined;
  const paying = dialog?.kind === 'deliver' ? find(dialog.id) : undefined;
  const sending = dialog?.kind === 'send' ? find(dialog.id) : undefined;
  const settling = dialog?.kind === 'settle' ? couriers.find((c) => c.id === dialog.id) : undefined;
  return (
    <>
      <PageHeader title={wide ? t('title') : t('common:nav.delivery')}>
        <Button icon={PhoneIncoming} aria-label={t('calls:recent')} onClick={() => setDialog({ kind: 'calls' })}><span className="max-sm:hidden">{t('calls:recent')}</span>{missed ? <span className="num grid h-6 min-w-6 place-items-center rounded-full bg-coral px-1.5 text-sm font-bold text-white">{missed}</span> : null}</Button>
        <Button icon={Users} aria-label={t('couriers.title')} onClick={() => setDialog({ kind: 'couriers' })}><span className="max-sm:hidden">{t('couriers.title')}</span></Button>
        <Button tone="primary" icon={Plus} onClick={() => openNewDelivery()}>{t(wide ? 'new.title' : 'new.short')}</Button>
      </PageHeader>
      {busyCouriers.length ? <div className="no-bar flex shrink-0 gap-2 overflow-x-auto px-4 pb-3 sm:px-6">{busyCouriers.map((c) => <Chip key={c.id} className="min-h-11 shrink-0" disabled={!canSettle} onClick={() => setDialog({ kind: 'settle', id: c.id })}><Bike aria-hidden className="size-5 text-muted" /><b>{c.name}</b><span className="num text-muted">{state(c)}</span></Chip>)}</div> : null}
      {!cards.length ? <Empty icon={Bike} title={t('none')} body={t('noneBody')} action={<Button size="lg" icon={Plus} onClick={() => openNewDelivery()}>{t('new.title')}</Button>} />
        : wide ? (
          <div className="grid min-h-0 flex-1 grid-cols-4 gap-3 px-4 pb-4 sm:px-6">{COLUMNS.map((k) => (
            <section key={k} aria-label={t(`column.${k}`)} className="flex min-h-0 flex-col rounded-card bg-sunk"><h2 className="flex items-baseline gap-2 px-3.5 pt-3 pb-2 font-bold">{t(`column.${k}`)}<span className="num text-muted">{count(k)}</span></h2><div className="min-h-0 flex-1 overflow-y-auto px-2.5 pb-2.5">{list(k)}</div></section>
          ))}</div>
        ) : (
          <>
            <div className="shrink-0 px-4 pb-3 sm:px-6"><Segmented className="[&>button]:px-1.5" label={t('title')} value={tab} onChange={setTab} options={COLUMNS.map((k) => ({ value: k, label: <>{t(`tab.${k}`)}{count(k) ? <span className="num">{count(k)}</span> : null}</> }))} /></div>
            <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-6 sm:px-6">{list(tab)}</div>
          </>
        )}
      {chosen.length ? (
        <div className={clsx('animate-rise flex shrink-0 items-center gap-2 border-t border-line bg-card px-4 py-3 sm:px-6')}>
          <p className="min-w-0 flex-1 leading-tight"><span className="block truncate font-bold">{t('picked', { count: chosen.length })}</span><span className="num block text-[15px] text-muted">{f.money(chosen.reduce((a, c) => a + c.total, 0))}</span></p>
          <Button onClick={() => setPicked([])}>{t('common:cancel')}</Button>
          <Button tone="primary" icon={Bike} onClick={() => setDialog({ kind: 'assign', ids: chosen.map((c) => c.id) })}>{t('assign.title')}</Button>
        </div>
      ) : null}
      {dialog?.kind === 'calls' ? <RecentCalls onClose={close} /> : null}
      {dialog?.kind === 'couriers' ? <CouriersDialog couriers={couriers} onClose={close} onSettle={(id) => setDialog({ kind: 'settle', id })} /> : null}
      {settling ? <SettleDialog key={settling.id} id={settling.id} phone={settling.phone} onClose={close} /> : null}
      {dialog?.kind === 'assign' ? <CourierPicker cards={dialog.ids.map(find).filter((c) => !!c)} couriers={couriers} onClose={(done) => { close(); if (done) setPicked([]); }} /> : null}
      {sending ? <CourierPicker leave cards={[sending]} couriers={couriers} onClose={close} /> : null}
      {paying ? <DeliverDialog key={paying.id} card={paying} onClose={close} /> : null}
      {detail ? <Detail key={detail.id} card={detail} primary={primaryOf(detail)} feeAllowed={board.feeAllowed} onAssign={() => setDialog({ kind: 'assign', ids: [detail.id] })} onClose={close} /> : null}
    </>
  );
}
