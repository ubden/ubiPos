import type { ReservationView, WaitingView } from '@ubipos/contracts';
import { useNavigate, useSearch } from '@tanstack/react-router';
import { CalendarClock, ChartGantt, Hourglass, List, Plus, Printer } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { api } from '../../lib/api.ts';
import { useFormat } from '../../lib/format.ts';
import { useCommand, useStored, useWide } from '../../lib/hooks.ts';
import { toast } from '../../lib/toast.ts';
import { Button, Empty, Failed, IconButton, Loading, Page, PageHeader, Segmented } from '../../ui/index.ts';
import { useFloor } from '../floor/use-floor.ts';
import { ReservationDetail } from './detail.tsx';
import { DayPick, type Preset, ReservationForm } from './form.tsx';
import { DayList } from './list.tsx';
import { useSeat } from './seat.tsx';
import { Timeline } from './timeline.tsx';
import { useClock, useDay, useWaiting } from './use-reservations.ts';
import { WaitingForm, WaitingList } from './waitlist.tsx';

type View = 'timeline' | 'list' | 'waiting';
type Panel = { kind: 'new'; preset: Omit<Preset, 'date'> } | { kind: 'edit'; r: ReservationView } | { kind: 'open'; id: string } | { kind: 'wait'; w?: WaitingView } | null;

export default function ReservationsPage() {
  const { t } = useTranslation('reservations');
  const f = useFormat();
  const wide = useWide();
  const clock = useClock();
  const go = useNavigate();
  const [chosen, setChosen] = useState<string | null>(null);
  const date = chosen ?? clock.today;
  const [stored, setView] = useStored<View>('qa-reservations-view', 'timeline');
  const view = stored === 'timeline' && !wide ? 'list' : stored;
  const [panel, setPanel] = useState<Panel>(null);
  const day = useDay(date);
  const floor = useFloor();
  const waiting = useWaiting().data?.length ?? 0;
  const { seat, busy, dialog } = useSeat();
  const print = useCommand(() => api.post<{ printed: boolean }>('/reservations/print', { date }), { onDone: (r) => toast(t(r.printed ? 'printed' : 'floor:noPrinter'), { tone: r.printed ? 'ok' : 'warn' }) });

  // Arayan kartı ve masa planı buraya bağlantı verir; pencere açılınca adres sadeleşir ki yenilemede yeniden açılmasın.
  const { phone, new: fresh, id } = useSearch({ strict: false }) as { phone?: string | number; new?: unknown; id?: string };
  useEffect(() => {
    if (phone === undefined && !fresh && !id) return;
    const tel = String(phone ?? '').trim();
    setPanel(id ? { kind: 'open', id: String(id) } : { kind: 'new', preset: tel ? { phone: tel } : {} });
    void go({ to: '/reservations', replace: true });
  }, [phone, fresh, id, go]);

  const waitingView = view === 'waiting';
  const list = day.data?.reservations.filter((r) => r.status !== 'cancelled' && r.status !== 'no_show') ?? [];
  const guests = list.reduce((n, r) => n + r.guests, 0);
  const add = () => setPanel(waitingView ? { kind: 'wait' } : { kind: 'new', preset: {} });
  const addLabel = t(waitingView ? 'addWaiting' : 'new');
  const close = () => setPanel(null);
  const empty = waitingView ? !waiting : view === 'list' && !!day.data && !day.data.reservations.length;
  return (
    <>
      <PageHeader title={t('common:nav.reservations')} sub={waitingView ? t('waitingCount', { count: waiting }) : day.data ? `${t('count', { count: list.length })}, ${t('people', { count: guests })}` : ' '}>
        {waitingView ? null : <IconButton icon={Printer} label={t('printList')} busy={print.isPending} disabled={!list.length} onClick={() => print.mutate()} />}
        {empty ? null : wide ? <Button tone="primary" icon={Plus} onClick={add}>{addLabel}</Button> : <IconButton icon={Plus} tone="primary" label={addLabel} onClick={add} />}
      </PageHeader>
      <div className="flex shrink-0 flex-wrap items-center gap-2 px-4 pb-3 sm:px-6">
        <Segmented label={t('view')} value={view} onChange={setView} className="max-[899px]:w-full" options={[...(wide ? [{ value: 'timeline' as const, label: t('timeline'), icon: ChartGantt }] : []), { value: 'list', label: t('list'), icon: List }, { value: 'waiting', label: waiting ? `${t('waiting')} (${waiting})` : t('waiting'), icon: Hourglass }]} />
        {waitingView ? null : <DayPick value={date} onChange={(d) => setChosen(d === clock.today ? null : d)} />}
        {waitingView || !wide ? null : <span className="ml-auto truncate font-semibold">{f.day(date)}</span>}
      </div>
      {waitingView ? <Page><WaitingList seating={busy} onAdd={add} onEdit={(w) => setPanel({ kind: 'wait', w })} onSeat={(w) => seat({ kind: 'waiting', r: w })} /></Page>
        : day.error && !day.data ? <Failed error={day.error} onRetry={() => void day.refetch()} />
        : !day.data || !floor.data ? <Loading />
        : view === 'timeline' && floor.data.tables.length ? <Timeline key={date} day={day.data} floor={floor.data} onOpen={(x) => setPanel({ kind: 'open', id: x })} onNew={(tableId, startAt) => setPanel({ kind: 'new', preset: { startAt, tableIds: tableId ? [tableId] : undefined } })} />
        : day.data.reservations.length ? <Page><DayList day={day.data} seating={busy} onOpen={(x) => setPanel({ kind: 'open', id: x })} onSeat={(r) => seat({ kind: 'reservation', r })} /></Page>
        : <Empty icon={CalendarClock} title={t('empty.day')} action={<Button tone="primary" icon={Plus} onClick={add}>{t('new')}</Button>} />}
      {panel?.kind === 'new' ? <ReservationForm preset={{ date, ...panel.preset }} onClose={close} onSaved={(d) => { setChosen(d === clock.today ? null : d); close(); }} /> : null}
      {panel?.kind === 'edit' ? <ReservationForm edit={panel.r} preset={{ date }} onClose={close} onSaved={close} /> : null}
      {panel?.kind === 'open' ? <ReservationDetail id={panel.id} known={day.data?.reservations.find((r) => r.id === panel.id)} seating={busy} onClose={close} onEdit={(r) => setPanel({ kind: 'edit', r })} onSeat={(r) => seat({ kind: 'reservation', r })} /> : null}
      {panel?.kind === 'wait' ? <WaitingForm {...(panel.w ? { edit: panel.w } : {})} onClose={close} /> : null}
      {dialog}
    </>
  );
}
