import { type ReservationView, type Seated, stayMinutes, type WaitingView } from '@ubipos/contracts';
import { newId } from '@ubipos/core';
import { useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { type ReactNode, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ApiError, api } from '../../lib/api.ts';
import { useCan, useSettings } from '../../lib/session.ts';
import { errorText, showError, toast } from '../../lib/toast.ts';
import { MIN } from './model.ts';
import { TableChooser } from './tables.tsx';
import { useStatus } from './use-reservations.ts';

type Guest = { kind: 'reservation'; r: ReservationView } | { kind: 'waiting'; r: WaitingView };
/** Misafiri oturtur ve sipariş ekranına geçer. Masa yoksa veya doluysa önce masa seçtirir. */
export function useSeat(): { seat: (g: Guest) => void; busy: string | null; dialog: ReactNode } {
  const { t } = useTranslation('reservations');
  const qc = useQueryClient();
  const go = useNavigate();
  const orders = useCan('orders.take');
  const setStatus = useStatus();
  const { stay } = useSettings().orders;
  const [busy, setBusy] = useState<string | null>(null);
  const [choose, setChoose] = useState<{ g: Guest; at: number; notice: string | null } | null>(null);
  const run = async (g: Guest, tableIds?: string[], force = false) => {
    setBusy(g.r.id);
    try {
      const { orderId } = await api.post<Seated>(`/${g.kind === 'waiting' ? 'waitlist' : 'reservations'}/${g.r.id}/seat`, { orderId: newId(), ...(tableIds ? { tableIds } : {}), force });
      setChoose(null);
      for (const key of ['reservations', 'floor', 'orders']) void qc.invalidateQueries({ queryKey: [key] });
      if (orders) return void go({ to: '/order/$id', params: { id: orderId } });
      toast(t('done.seated', { name: g.r.name }), g.kind === 'reservation' ? { action: { label: t('common:undo'), run: () => void setStatus(g.r, 'confirmed') } } : {});
    } catch (e) {
      const pick = e instanceof ApiError && ['TABLE_HAS_ORDER', 'TABLE_REQUIRED', 'RESERVATION_CONFLICT'].includes(e.code);
      if (!pick) return showError(e);
      void qc.invalidateQueries({ queryKey: ['reservations', 'tables'] });
      setChoose({ g, at: Date.now(), notice: e.code === 'TABLE_REQUIRED' ? null : errorText(e) });
    } finally {
      setBusy(null);
    }
  };
  const g = choose?.g;
  return {
    busy,
    seat: (x) => (x.kind === 'waiting' || !x.r.tableIds.length ? setChoose({ g: x, at: Date.now(), notice: null }) : void run(x)),
    dialog: choose && g ? (
      <TableChooser key={choose.at} now title={t('seatWhere', { name: g.r.name })} notice={choose.notice} value={null} busy={busy === g.r.id} yes={t('seat')} onClose={() => setChoose(null)} onPick={(ids, force) => void run(g, ids, force)}
        ask={{ startAt: choose.at, guests: g.r.guests, minutes: g.kind === 'reservation' ? (g.r.endAt - g.r.startAt) / MIN : stayMinutes(stay, g.r.guests), except: g.kind === 'reservation' ? g.r.id : undefined }} />
    ) : null,
  };
}
