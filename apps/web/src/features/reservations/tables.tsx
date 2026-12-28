import type { TableOptions } from '@ubipos/contracts';
import { useQuery } from '@tanstack/react-query';
import clsx from 'clsx';
import { Users } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { api } from '../../lib/api.ts';
import { useFormat } from '../../lib/format.ts';
import { Button, Failed, Loading, Modal, Notice } from '../../ui/index.ts';
import { useFloor } from '../floor/use-floor.ts';

export interface TableAsk { startAt: number; guests: number; minutes: number; except?: string | undefined }
/** O saatte boş ve dolu masalar ile öneri. */
export function useTableOptions(q: TableAsk, enabled = true) {
  const params = new URLSearchParams({ startAt: String(q.startAt), guests: String(q.guests), minutes: String(q.minutes), ...(q.except ? { except: q.except } : {}) });
  return useQuery({ queryKey: ['reservations', 'tables', params.toString()], queryFn: () => api.get<TableOptions>(`/reservations/tables?${params}`), placeholderData: (old) => old, enabled, staleTime: 15_000 });
}

/** Masa seçimi; birden çok seçilirse birleştirilir. `now`: hemen oturtulacak, dolu masa seçilemez. */
export function TableChooser({ title, ask, value, yes, now, notice, busy, onNone, onPick, onClose }: { title: string; ask: TableAsk; value: string[] | null; yes: string; now?: boolean; notice?: string | null; busy?: boolean; onNone?: () => void; onPick: (ids: string[], force: boolean) => void; onClose: () => void }) {
  const { t } = useTranslation('reservations');
  const f = useFormat();
  const floor = useFloor();
  const options = useTableOptions(ask);
  const [picked, setPicked] = useState<string[] | null>(value);
  const ids = picked ?? options.data?.suggested ?? [];
  const info = new Map(options.data?.tables.map((x) => [x.id, x]));
  const tables = floor.data?.tables ?? [];
  const chosen = tables.filter((x) => ids.includes(x.id));
  const seats = chosen.reduce((n, x) => n + x.seats, 0);
  const clash = chosen.map((x) => ({ x, c: info.get(x.id)?.conflict })).find((y) => y.c);
  const flip = (id: string) => setPicked(ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]);
  return (
    <Modal open onClose={onClose} title={title} subtitle={t('people', { count: ask.guests })} size="lg" footer={(
      <>
        <span aria-live="polite" className={clsx('min-w-0 flex-1 text-[15px]', seats && seats < ask.guests ? 'font-semibold text-amber-text' : 'text-muted')}>{seats ? t(seats < ask.guests ? 'seatsShort' : 'seats', { count: seats }) : null}</span>
        {onNone ? <Button onClick={onNone}>{t('noTable')}</Button> : null}
        <Button tone={clash ? 'amber' : 'primary'} disabled={!ids.length} busy={busy ?? false} onClick={() => onPick(ids, !!clash)}>{clash ? t('conflict.yes') : yes}</Button>
      </>
    )}>
      {notice && !picked ? <div className="mb-4"><Notice hue="amber">{notice}</Notice></div> : null}
      {clash?.c ? <div className="mb-4"><Notice hue="coral">{t('conflict.body', { table: clash.x.name, name: clash.c.name, from: f.time(clash.c.from), to: f.time(clash.c.to) })}</Notice></div> : null}
      {options.error ? <Failed error={options.error} onRetry={() => void options.refetch()} /> : !floor.data || !options.data ? <Loading /> : (
        <div className="space-y-5">
          {floor.data.areas.map((a) => {
            const list = tables.filter((x) => x.areaId === a.id);
            return list.length ? (
              <section key={a.id}>
                <h3 className="mb-2 text-sm font-semibold text-muted">{a.name}</h3>
                <div className="grid grid-cols-[repeat(auto-fill,minmax(96px,1fr))] gap-2">
                  {list.map((x) => {
                    const i = info.get(x.id);
                    const on = ids.includes(x.id);
                    // Hemen oturtulacaksa adisyonu açık masa seçilemez; ileri saat için yalnız uyarıdır.
                    const full = !!now && !!(tables.find((y) => y.id === x.joinedToId) ?? x).order;
                    const state = !full && i?.conflict ? `${f.time(i.conflict.from)} ${i.conflict.name}` : full || i?.occupiedUntil ? t('occupied') : t('free');
                    return (
                      <button key={x.id} type="button" aria-pressed={on} disabled={full} onClick={() => flip(x.id)} className={clsx('flex min-h-[68px] min-w-0 flex-col justify-between rounded-ctl border-2 px-2.5 py-2 text-left disabled:opacity-45', on ? 'border-primary bg-primary text-white' : i?.conflict || i?.occupiedUntil ? 'border-line bg-sunk' : 'border-line-strong bg-card hover:border-primary')}>
                        <span className="flex items-center justify-between gap-1"><span className="num truncate text-xl leading-none font-bold">{x.name}</span><span className="flex items-center gap-1 text-[13px] opacity-80"><Users aria-hidden className="size-3.5" /><span className="num">{x.seats}</span></span></span>
                        <span className={clsx('truncate text-[13px]', !on && (!full && i?.conflict ? 'text-coral-text' : full || i?.occupiedUntil ? 'text-amber-text' : 'text-green-text'))}>{state}</span>
                      </button>
                    );
                  })}
                </div>
              </section>
            ) : null;
          })}
        </div>
      )}
    </Modal>
  );
}
