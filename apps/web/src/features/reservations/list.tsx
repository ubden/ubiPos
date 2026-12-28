import type { ReservationDay, ReservationView } from '@ubipos/contracts';
import clsx from 'clsx';
import { Clock, StickyNote } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useFormat } from '../../lib/format.ts';
import { useNow } from '../../lib/hooks.ts';
import { Badge, Button, type Hue } from '../../ui/index.ts';
import { lateBy, waitingToArrive } from './model.ts';
import { useTableText } from './use-reservations.ts';

const HUE: Record<ReservationView['status'], Hue> = { requested: 'amber', confirmed: 'teal', seated: 'primary', completed: 'green', cancelled: 'gray', no_show: 'coral' };
/** Durum etiketi; geciken kayıtta ne kadar geciktiği. Bekleneni ayrıca yazmaya gerek yok. */
export function StatusBadge({ r, late }: { r: ReservationView; late: number }) {
  const { t } = useTranslation('reservations');
  const f = useFormat();
  if (late) return <Badge hue="coral" icon={Clock}>{t('late', { time: f.elapsed(late) })}</Badge>;
  return r.status === 'confirmed' ? null : <Badge hue={HUE[r.status]}>{t(`status.${r.status}`)}</Badge>;
}

/** Saat sıralı liste; işi bitenler sonda ki sıradaki misafir hep üstte dursun. */
export function DayList({ day, seating, onOpen, onSeat }: { day: ReservationDay; seating: string | null; onOpen: (id: string) => void; onSeat: (r: ReservationView) => void }) {
  const { t } = useTranslation('reservations');
  const f = useFormat();
  const now = useNow(30_000);
  const tableText = useTableText();
  const today = now >= day.from && now < day.to;
  const gone = (r: ReservationView) => r.status === 'cancelled' || r.status === 'no_show' || r.status === 'completed';
  const row = (r: ReservationView) => {
    const late = lateBy(r, now, day.to);
    return (
      <li key={r.id} className={clsx('flex items-center gap-2 pr-3', late && 'bg-coral-soft/50')}>
        <button type="button" onClick={() => onOpen(r.id)} className="flex min-h-[72px] min-w-0 flex-1 items-center gap-4 py-2.5 pl-4 text-left hover:bg-sunk">
          <span className={clsx('num w-14 shrink-0 text-xl font-bold', late ? 'text-coral-text' : gone(r) && 'text-muted')}>{f.time(r.startAt)}</span>
          <span className={clsx('min-w-0 flex-1 overflow-hidden', gone(r) && 'text-muted')}>
            <span className="flex flex-wrap items-center gap-x-2 gap-y-1"><span className={clsx('max-w-full truncate font-bold', r.status === 'cancelled' && 'line-through')}>{r.name}</span><StatusBadge r={r} late={late} />{waitingToArrive(r) && r.noShows ? <Badge hue="coral">{t('noShows', { count: r.noShows })}</Badge> : null}</span>
            <span className="block truncate text-[15px] text-muted">{t('people', { count: r.guests })}, {tableText(r.tableIds)}{r.note ? <><StickyNote aria-hidden className="mx-1.5 inline size-4 align-[-3px]" />{r.note}</> : null}</span>
          </span>
        </button>
        {today && waitingToArrive(r) ? <Button tone="soft" busy={seating === r.id} onClick={() => onSeat(r)}>{t('arrived')}</Button> : null}
      </li>
    );
  };
  const open = day.reservations.filter((r) => !gone(r));
  const rest = day.reservations.filter(gone);
  const box = 'divide-y divide-line overflow-hidden rounded-card border border-line bg-card';
  return (
    <div className="mx-auto w-full max-w-4xl space-y-6">
      {open.length ? <ul className={box}>{open.map(row)}</ul> : null}
      {rest.length ? <section><h2 className="mb-2 text-sm font-semibold text-muted">{t('goneTitle')}</h2><ul className={box}>{rest.map(row)}</ul></section> : null}
    </div>
  );
}
