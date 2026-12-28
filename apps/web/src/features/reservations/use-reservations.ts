import type { ReservationDay, ReservationView, SavedReservation, WaitingView } from '@ubipos/contracts';
import { addDays, businessDate, localParts, zonedTime } from '@ubipos/core';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { ApiError, api } from '../../lib/api.ts';
import { useFormat } from '../../lib/format.ts';
import { useNow } from '../../lib/hooks.ts';
import { useSession } from '../../lib/session.ts';
import { errorText, showError, toast } from '../../lib/toast.ts';
import { confirm } from '../../ui/index.ts';
import { useFloor } from '../floor/use-floor.ts';
import { HOUR, MIN } from './model.ts';

const dayKey = (date: string) => ['reservations', 'day', date];
export const useDay = (date: string) => useQuery({ queryKey: dayKey(date), queryFn: () => api.get<ReservationDay>(`/reservations?date=${date}`), refetchInterval: 60_000 });
export const useWaiting = () => useQuery({ queryKey: ['reservations', 'waiting'], queryFn: () => api.get<WaitingView[]>('/waitlist'), refetchInterval: 60_000 });

/** İşletmenin saat dilimi ve iş gününe göre saat işleri; bilgisayarın kendi dilimi kullanılmaz. */
export function useClock() {
  const { venue } = useSession();
  const { timeZone, dayStartMinutes } = venue;
  const today = businessDate(useNow(30_000), timeZone, dayStartMinutes);
  return useMemo(() => ({
    today, tomorrow: addDays(today, 1),
    /** Gece yarısından sonraki saat aynı iş gününün devamıdır. */
    at: (date: string, minutes: number) => zonedTime(minutes < dayStartMinutes ? addDays(date, 1) : date, minutes, timeZone),
    range: (date: string) => ({ from: zonedTime(date, dayStartMinutes, timeZone), to: zonedTime(addDays(date, 1), dayStartMinutes, timeZone) }),
    dateOf: (at: number) => businessDate(at, timeZone, dayStartMinutes),
    minutesOf: (at: number) => {
      const p = localParts(at, timeZone);
      return p.hour * 60 + p.minute;
    },
  }), [today, timeZone, dayStartMinutes]);
}
/** 2 sa, 1 sa 30 dk, 45 dk. */
export function useSpan(): (ms: number) => string {
  const { t } = useTranslation('reservations');
  const f = useFormat();
  return (ms) => (ms >= HOUR && ms % HOUR === 0 ? t('hours', { n: ms / HOUR }) : f.elapsed(ms));
}
export function useTableText(): (ids: string[]) => string {
  const { t } = useTranslation('reservations');
  const { data } = useFloor();
  return (ids) => {
    const names = ids.map((id) => data?.tables.find((x) => x.id === id)?.name).filter((x) => !!x);
    return names.length ? t('tables', { count: names.length, names: names.join(', ') }) : t('noTable');
  };
}

/** Çakışmada kiminle çakıştığını söyler; kişi isterse yine de yapar. Vazgeçilir veya olmazsa null döner. */
export function useOverbook() {
  const { t } = useTranslation('reservations');
  return async <T,>(run: (force: boolean) => Promise<T>): Promise<T | null> => {
    try {
      return await run(false).catch(async (e: unknown) => {
        if (!(e instanceof ApiError) || e.code !== 'RESERVATION_CONFLICT') throw e;
        return (await confirm(t('conflict.title'), { body: errorText(e), yes: t('conflict.save'), tone: 'amber' })) ? run(true) : null;
      });
    } catch (e) {
      showError(e);
      return null;
    }
  };
}

export interface Place { startAt: number; minutes: number; tableIds: string[] }
export const placeOf = (r: ReservationView): Place => ({ startAt: r.startAt, minutes: (r.endAt - r.startAt) / MIN, tableIds: r.tableIds });
/** Saat, süre veya masa değişikliği: kutu hemen yerine geçer, çakışırsa sorulur, sonra geri alınabilir. */
export function useMove(date: string) {
  const { t } = useTranslation('reservations');
  const qc = useQueryClient();
  const f = useFormat();
  const overbook = useOverbook();
  const tableText = useTableText();
  const move = async (r: ReservationView, to: Place, undo = true): Promise<void> => {
    const span = to.minutes * MIN;
    const from = r.seatedAt ?? to.startAt;
    await qc.cancelQueries({ queryKey: dayKey(date) });
    qc.setQueryData<ReservationDay>(dayKey(date), (d) => d && { ...d, reservations: d.reservations.map((x) => (x.id === r.id ? { ...x, startAt: to.startAt, endAt: to.startAt + span, busyFrom: from, busyTo: from + span, tableIds: to.tableIds } : x)) });
    const done = await overbook((force) => api.post<SavedReservation>(`/reservations/${r.id}/move`, { ...to, force }));
    void qc.invalidateQueries({ queryKey: ['reservations'] });
    if (!done) return;
    toast(done.occupied ? t('occupiedNow', { table: done.occupied }) : t('moved', { name: r.name, from: f.time(from), to: f.time(from + span), table: tableText(to.tableIds) }), {
      ...(done.occupied ? { tone: 'warn' as const } : {}), ...(undo ? { action: { label: t('common:undo'), run: () => void move(r, placeOf(r), false) } } : {}),
    });
  };
  return move;
}

/** Gelmedi, iptal ve geri alma. */
export function useStatus() {
  const { t } = useTranslation('reservations');
  const qc = useQueryClient();
  const overbook = useOverbook();
  const set = async (r: Pick<ReservationView, 'id' | 'name'>, status: 'confirmed' | 'cancelled' | 'no_show', reason = ''): Promise<boolean> => {
    const ok = await overbook(async (force) => {
      await api.post(`/reservations/${r.id}/status`, { status, reason, force });
      return true;
    });
    void qc.invalidateQueries({ queryKey: ['reservations'] });
    if (ok) toast(t(`done.${status}`, { name: r.name }), status === 'confirmed' ? {} : { action: { label: t('common:undo'), run: () => void set(r, 'confirmed') } });
    return !!ok;
  };
  return set;
}
