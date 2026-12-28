import type { ReservationView } from '@ubipos/contracts';
import { useQuery } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { Armchair, CalendarClock, Pencil, Phone, StickyNote, Users } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { api } from '../../lib/api.ts';
import { useFormat } from '../../lib/format.ts';
import { useNow } from '../../lib/hooks.ts';
import { useCan } from '../../lib/session.ts';
import { Button, Failed, IconButton, Loading, Modal, ReasonModal } from '../../ui/index.ts';
import { Past } from './form.tsx';
import { StatusBadge } from './list.tsx';
import { lateBy, waitingToArrive } from './model.ts';
import { useClock, useSpan, useStatus, useTableText } from './use-reservations.ts';

const useOne = (id: string, known?: ReservationView) => useQuery({ queryKey: ['reservations', 'one', id], queryFn: () => api.get<ReservationView>(`/reservations/${id}`), ...(known ? { placeholderData: known } : {}) });

/** Rezervasyon kartı: bilgiler ve o durumda yapılabilecek işler. */
export function ReservationDetail({ id, known, seating, onSeat, onEdit, onClose }: { id: string; known?: ReservationView | undefined; seating: string | null; onSeat: (r: ReservationView) => void; onEdit: (r: ReservationView) => void; onClose: () => void }) {
  const { t } = useTranslation('reservations');
  const f = useFormat();
  const clock = useClock();
  const now = useNow(30_000);
  const span = useSpan();
  const go = useNavigate();
  const orders = useCan('orders.take');
  const tableText = useTableText();
  const setStatus = useStatus();
  const [cancelling, setCancelling] = useState(false);
  const one = useOne(id, known);
  const r = one.data;
  if (!r) return <Modal open onClose={onClose} title={t('common:nav.reservations')} size="sm">{one.error ? <Failed error={one.error} onRetry={() => void one.refetch()} /> : <Loading />}</Modal>;
  const date = clock.dateOf(r.startAt);
  const today = date === clock.today;
  const waits = waitingToArrive(r);
  const late = lateBy(r, now, clock.range(date).to);
  const set = (status: 'confirmed' | 'no_show') => void setStatus(r, status).then((ok) => ok && onClose());
  if (cancelling) return <ReasonModal open optional title={t('cancelTitle', { name: r.name })} reasons={[t('reasons.guest'), t('reasons.wrong'), t('reasons.full')]} yes={t('cancel')} onClose={() => setCancelling(false)} onPick={(reason) => void setStatus(r, 'cancelled', reason).then((ok) => ok && onClose())} />;
  const from = r.seatedAt ?? r.startAt;
  return (
    <Modal open onClose={onClose} size="sm" title={r.name} subtitle={r.createdBy ? t('takenBy', { name: r.createdBy, at: f.dateTime(r.createdAt) }) : undefined}
      head={waits || r.status === 'seated' ? <IconButton icon={Pencil} label={t('common:edit')} onClick={() => onEdit(r)} /> : null}
      footer={(
        <>
          {r.status === 'requested' ? <Button block size="lg" tone={today ? 'plain' : 'primary'} onClick={() => set('confirmed')}>{t('approve')}</Button> : null}
          {today && (waits || r.status === 'no_show') ? <Button block size="lg" tone="primary" busy={seating === r.id} onClick={() => onSeat(r)}>{t('arrivedSeat')}</Button> : null}
          {r.status === 'seated' && r.orderId && orders ? <Button block size="lg" tone="primary" onClick={() => void go({ to: '/order/$id', params: { id: r.orderId as string } })}>{t('openOrder')}</Button> : null}
          {waits ? <>{now >= r.startAt ? <Button className="flex-1" onClick={() => set('no_show')}>{t('noShow')}</Button> : null}<Button className="flex-1" onClick={() => setCancelling(true)}>{t('cancel')}</Button></> : null}
          {r.status === 'seated' || r.status === 'cancelled' || r.status === 'no_show' ? <Button className="flex-1" onClick={() => set('confirmed')}>{t(r.status === 'seated' ? 'unseat' : 'restore')}</Button> : null}
        </>
      )}>
      <div className="space-y-4 text-[17px]">
        <div className="flex flex-wrap gap-1.5 empty:hidden"><StatusBadge r={r} late={late} /><Past guest={r} /></div>
        <p className="flex items-center gap-3"><CalendarClock aria-hidden className="size-5 shrink-0 text-muted" /><span><b className="num text-xl">{f.time(from)}</b> – <span className="num">{f.time(from + r.endAt - r.startAt)}</span> <span className="text-muted">({span(r.endAt - r.startAt)})</span><span className="block text-[15px] text-muted">{today ? t('today') : f.day(date)}</span></span></p>
        <p className="flex items-center gap-3"><Users aria-hidden className="size-5 shrink-0 text-muted" />{t('people', { count: r.guests })}</p>
        <p className="flex items-center gap-3"><Armchair aria-hidden className="size-5 shrink-0 text-muted" />{tableText(r.tableIds)}</p>
        {r.phone ? <a href={`tel:${r.phone.replace(/[^\d+]/g, '')}`} className="num -my-2 flex min-h-11 items-center gap-3 font-semibold text-primary-text"><Phone aria-hidden className="size-5 shrink-0 text-muted" />{r.phone}</a> : null}
        {r.note ? <p className="flex items-start gap-3"><StickyNote aria-hidden className="mt-1 size-5 shrink-0 text-muted" /><span className="min-w-0 text-pretty break-words">{r.note}</span></p> : null}
        {r.cancelReason ? <p className="text-muted">{t('common:reason')}: {r.cancelReason}</p> : null}
      </div>
    </Modal>
  );
}
