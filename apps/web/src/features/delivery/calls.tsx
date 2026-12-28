import type { CallView } from '@ubipos/contracts';
import { CARD_MS } from '@ubipos/contracts';
import { useQuery } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import clsx from 'clsx';
import { Bike, CalendarPlus, ClipboardList, Phone, PhoneMissed, X } from 'lucide-react';
import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { api } from '../../lib/api.ts';
import { useFormat } from '../../lib/format.ts';
import { useCommand, useNow } from '../../lib/hooks.ts';
import { onEvent } from '../../lib/live.ts';
import { useSession } from '../../lib/session.ts';
import { play } from '../../lib/sound.ts';
import { Badge, Button, Empty, Failed, IconButton, Loading, Modal } from '../../ui/index.ts';
import { openNewDelivery, tel, useNewDelivery } from './data.ts';

/** Konuşma başlamadıysa kart bu süreden sonra tek satıra iner, ekranın üstünü kapatmaz. */
const FULL_MS = 30_000;
const seedOf = (c: CallView) => ({ callId: c.id, ...(c.customer ? { customerId: c.customer.id } : {}), ...(c.number ? { phone: c.number } : {}) });
const useHandle = () => useCommand((id: string) => api.post(`/calls/${id}/handle`, {}), { refresh: [['calls']] });
/** Paketleri yöneten kişi mi; kurye aramaları görmez. */
function useTakesCalls(): boolean {
  const { can, user } = useSession();
  return !!user && can('delivery.manage') && can('orders.take');
}

/** Kasa ekranında çalan telefonlar. Başka kasada ilgilenilen arama burada da kapanır. */
export function CallCards() {
  const { t } = useTranslation('calls');
  const { device } = useSession();
  const on = useTakesCalls() && device.mode === 'register';
  const now = useNow(1000);
  const { data } = useQuery({ queryKey: ['calls', 'live'], queryFn: () => api.get<CallView[]>('/calls?live=1'), enabled: on, staleTime: 0 });
  useEffect(() => {
    if (!on) return;
    const heard = new Set<string>();
    return onEvent((e) => {
      const c = e.type === 'call' ? (e.data as CallView) : null;
      if (c?.status !== 'ringing' || c.handledAt || heard.has(c.id)) return;
      heard.add(c.id);
      play('call');
    });
  }, [on]);
  const taking = useNewDelivery((x) => x.seed);
  const list = on ? (data?.filter((c) => now - c.at < CARD_MS && c.id !== taking?.callId) ?? []) : [];
  if (!list.length) return null;
  // Yandan açılan pencerenin üstünü kapatmasın: pencere açıkken kartlar onun soluna geçer.
  return <section aria-label={t('incoming')} aria-live="assertive" className="no-print pointer-events-none fixed inset-x-0 top-0 z-[60] flex flex-col gap-2 p-2 sm:right-3 sm:left-auto sm:w-[396px] lg:[body:has(.animate-sheet)_&]:right-[568px]">{list.map((c, i) => <CallCard key={c.id} c={c} brief={i > 0 || !!taking || (c.status !== 'answered' && now - c.at > FULL_MS)} busy={!!taking} />)}</section>;
}

/** En yeni arama ayrıntılı, öncekiler tek satırdır. Sipariş yazılırken gelen arama pencereyi değiştirmez, yalnız görünür. */
function CallCard({ c, brief, busy }: { c: CallView; brief: boolean; busy: boolean }) {
  const { t } = useTranslation('calls');
  const f = useFormat();
  const go = useNavigate();
  const { can } = useSession();
  const handle = useHandle();
  const missed = c.status === 'missed';
  const Icon = missed ? PhoneMissed : Phone;
  const { customer } = c;
  const order = () => openNewDelivery(seedOf(c));
  const reserve = () => {
    handle.mutate(c.id);
    void go({ to: '/reservations', search: (c.number ? { phone: c.number } : {}) as never });
  };
  return (
    <article className={clsx('animate-rise pointer-events-auto rounded-card border border-line-strong bg-card shadow-pop', brief ? 'py-2 pr-2 pl-4' : 'p-4')}>
      <div className={clsx('flex gap-3', brief ? 'items-center' : 'items-start')}>
        {brief ? null : <span className={clsx('grid size-11 shrink-0 place-items-center rounded-full', missed ? 'bg-coral-soft text-coral-text' : 'bg-green-soft text-green-text')}><Icon aria-hidden className="size-6" /></span>}
        <div className="min-w-0 flex-1">
          <p className={clsx('truncate text-sm font-semibold', missed ? 'text-coral-text' : 'text-muted')}>{t(`status.${c.status}`)}{c.line ? `, ${t('line', { line: c.line })}` : ''}{brief && (customer || c.name) && c.number ? <span className="num">, {c.number}</span> : null}</p>
          <p className={clsx('truncate leading-tight font-extrabold', brief ? 'text-[17px]' : 'text-xl')}>{customer?.name ?? c.name ?? (c.number ? <span className="num">{c.number}</span> : t('hidden'))}</p>
          {!brief && (customer || c.name) && c.number ? <p className="num text-[17px] font-semibold">{c.number}</p> : null}
          {brief || customer || !c.number ? null : <p className="text-[15px] text-muted">{t('unknown')}</p>}
        </div>
        {brief && !busy ? <IconButton icon={Bike} tone="soft" label={t('newOrder')} onClick={order} /> : null}
        <IconButton icon={X} label={t('common:close')} className={brief ? '' : '-mt-1.5 -mr-1.5'} onClick={() => handle.mutate(c.id)} />
      </div>
      {brief ? null : (
        <>
          {c.number ? null : <p className="mt-2 text-[15px] text-pretty text-muted">{t('hiddenBody')}</p>}
          {customer?.blocked ? <div className="mt-2"><Badge hue="coral">{t('blocked')}</Badge></div> : null}
          {customer?.address ? <p className="mt-2 line-clamp-2 text-[15px]">{customer.address}</p> : null}
          {customer?.note ? <p className="mt-1 line-clamp-2 text-[15px] font-medium text-amber-text">{customer.note}</p> : null}
          {customer?.lastOrder ? <p className="mt-1 line-clamp-2 text-[15px] text-muted">{t('lastOrder', { at: f.dateTime(customer.lastOrder.at), items: customer.lastOrder.items })}, <span className="num">{f.money(customer.lastOrder.total)}</span></p> : null}
          <div className="mt-3 flex flex-wrap gap-2">
            <Button tone="primary" icon={Bike} className="grow px-3!" onClick={order}>{t('newOrder')}</Button>
            {can('reservations.manage') ? <Button icon={CalendarPlus} className="grow px-3!" onClick={reserve}>{t('reserve')}</Button> : null}
          </div>
        </>
      )}
    </article>
  );
}

const useRecent = (enabled = true) => useQuery({ queryKey: ['calls', 'recent'], queryFn: () => api.get<CallView[]>('/calls'), enabled });
/** Bugün cevapsız kalan ve henüz bakılmamış aramalar. */
export function useMissedCalls(): number {
  const now = useNow(60_000);
  return useRecent(useTakesCalls()).data?.filter((c) => c.status === 'missed' && !c.handledAt && now - c.at < 12 * 3_600_000).length ?? 0;
}
export function RecentCalls({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation('calls');
  const f = useFormat();
  const go = useNavigate();
  const { can } = useSession();
  const now = useNow(10_000);
  const { data, error, refetch } = useRecent();
  const handle = useHandle();
  return (
    <Modal open side onClose={onClose} title={t('recent')}>
      {error ? <Failed error={error} onRetry={() => void refetch()} /> : !data ? <Loading /> : data.length ? (
        <ul className="-my-3 divide-y divide-line">{data.map((c) => {
          const open = c.status === 'missed' && !c.handledAt;
          const Icon = c.status === 'missed' ? PhoneMissed : Phone;
          // Kaynakların çoğu yalnız çalmayı bildirir; eski kayıtta "Arıyor" yazmasın.
          const told = c.status === 'missed' || c.status === 'ended' || (now - c.at < CARD_MS && !c.handledAt);
          return (
            <li key={c.id} className="flex items-center gap-3 py-2.5">
              <Icon aria-hidden className={`size-5 shrink-0 ${open ? 'text-coral-text' : 'text-muted'}`} />
              <div className="min-w-0 flex-1">
                <p className={`truncate ${open ? 'font-bold' : 'font-semibold'}`}>{c.customer?.name ?? c.name ?? (c.number ? <span className="num">{c.number}</span> : t('hidden'))}</p>
                <p className="num truncate text-[15px] text-muted">{[f.dateTime(c.at), (c.customer || c.name) && c.number, told && t(`status.${c.status}`)].filter(Boolean).join(', ')}</p>
              </div>
              {open ? <IconButton icon={X} label={t('seen')} onClick={() => handle.mutate(c.id)} /> : null}
              {c.number ? <a href={tel(c.number)} aria-label={t('callBack')} title={t('callBack')} className="grid size-11 shrink-0 place-items-center rounded-ctl hover:bg-sunk sm:hidden"><Phone aria-hidden className="size-[22px]" /></a> : null}
              {c.orderId ? <IconButton icon={ClipboardList} label={t('openOrder')} onClick={() => void go({ to: '/order/$id', params: { id: c.orderId as string }, search: { from: 'delivery' } as never })} /> : <IconButton icon={Bike} tone="soft" label={t('newOrder')} onClick={() => { onClose(); openNewDelivery(seedOf(c)); }} />}
            </li>
          );
        })}</ul>
      ) : <Empty icon={Phone} title={t('none')} body={t('noneBody')} {...(can('settings.manage') ? { action: <Button onClick={() => void go({ to: '/settings/callerid' as never })}>{t('setup')}</Button> } : {})} />}
    </Modal>
  );
}
