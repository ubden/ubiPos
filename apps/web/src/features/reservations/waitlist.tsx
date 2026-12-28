import type { WaitingView } from '@ubipos/contracts';
import { newId } from '@ubipos/core';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import clsx from 'clsx';
import { BellRing, Hourglass, Minus, Phone, Plus, Undo2 } from 'lucide-react';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { api } from '../../lib/api.ts';
import { useFormat } from '../../lib/format.ts';
import { useCommand, useNow } from '../../lib/hooks.ts';
import { toast } from '../../lib/toast.ts';
import { Badge, Button, Empty, Failed, Field, IconButton, Input, Loading, Modal, Spinner } from '../../ui/index.ts';
import { GuestPick } from './form.tsx';
import { MIN } from './model.ts';
import { useWaiting } from './use-reservations.ts';

/** Kapıda bekleyenler, geliş sırasıyla. */
export function WaitingList({ seating, onSeat, onAdd, onEdit }: { seating: string | null; onSeat: (w: WaitingView) => void; onAdd: () => void; onEdit: (w: WaitingView) => void }) {
  const { t } = useTranslation('reservations');
  const f = useFormat();
  const now = useNow();
  const { data, error, refetch } = useWaiting();
  const set = useCommand((v: { w: WaitingView; status: 'waiting' | 'called' | 'left' }) => api.post(`/waitlist/${v.w.id}/status`, { status: v.status }), {
    refresh: [['reservations']],
    onDone: (_, { w, status }) => status === 'left' && toast(t('done.left', { name: w.name }), { action: { label: t('common:undo'), run: () => set.mutate({ w, status: w.status }) } }),
  });
  if (error && !data) return <Failed error={error} onRetry={() => void refetch()} />;
  if (!data) return <Loading />;
  if (!data.length) return <Empty icon={Hourglass} title={t('empty.waiting')} action={<Button tone="primary" icon={Plus} onClick={onAdd}>{t('addWaiting')}</Button>} />;
  return (
    <ol className="mx-auto w-full max-w-4xl divide-y divide-line overflow-hidden rounded-card border border-line bg-card">
      {data.map((w) => {
        const waited = now - w.createdAt;
        const over = w.quotedMinutes !== null && waited > w.quotedMinutes * MIN && w.quotedMinutes > 0;
        return (
          <li key={w.id} className={clsx('flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3', w.status === 'called' && 'bg-amber-soft/60')}>
            <button type="button" onClick={() => onEdit(w)} className="-my-1 min-h-12 min-w-0 flex-1 basis-56 rounded-ctl py-1 text-left hover:bg-sunk">
              <span className="flex flex-wrap items-center gap-x-2 gap-y-1"><span className="truncate font-bold">{w.name}</span><span>{t('people', { count: w.guests })}</span>{w.status === 'called' ? <Badge hue="amber" icon={BellRing}>{now - w.updatedAt < MIN ? t('called') : t('calledFor', { time: f.elapsed(now - w.updatedAt) })}</Badge> : null}</span>
              <span className={clsx('block truncate text-[15px]', over ? 'font-semibold text-coral-text' : 'text-muted')}>{w.quotedMinutes ? t('waitedOf', { time: f.elapsed(waited), quoted: f.elapsed(w.quotedMinutes * MIN) }) : t('waited', { time: f.elapsed(waited) })}{w.note ? <span className="font-normal text-muted"> · {w.note}</span> : null}</span>
            </button>
            <div className="flex flex-1 flex-wrap items-center justify-end gap-1 sm:flex-none sm:gap-2">
              {w.phone ? <a href={`tel:${w.phone.replace(/[^\d+]/g, '')}`} aria-label={t('callPhone', { phone: w.phone })} title={w.phone} className="grid size-11 shrink-0 place-items-center rounded-ctl hover:bg-sunk"><Phone aria-hidden className="size-[22px]" /></a> : null}
              <Button tone="ghost" onClick={() => set.mutate({ w, status: 'left' })}>{t('left')}</Button>
              {w.status === 'called' ? <IconButton icon={Undo2} label={t('callUndo')} onClick={() => set.mutate({ w, status: 'waiting' })} /> : <Button onClick={() => set.mutate({ w, status: 'called' })}>{t('call')}</Button>}
              <Button tone="soft" busy={seating === w.id} onClick={() => onSeat(w)}>{t('seat')}</Button>
            </div>
          </li>
        );
      })}
    </ol>
  );
}

export function WaitingForm({ edit, onClose }: { edit?: WaitingView; onClose: () => void }) {
  const { t } = useTranslation('reservations');
  const f = useFormat();
  const qc = useQueryClient();
  const formId = useId();
  const [id] = useState(() => edit?.id ?? newId());
  const [guests, setGuests] = useState(edit?.guests ?? 2);
  const [name, setName] = useState(edit?.name ?? '');
  const [phone, setPhone] = useState(edit?.phone ?? '');
  const [note, setNote] = useState(edit?.note ?? '');
  /** null: süre doluluktan hesaplanır. */
  const [own, setOwn] = useState<number | null>(edit?.quotedMinutes ?? null);
  const guess = useQuery({ queryKey: ['reservations', 'estimate', guests], queryFn: () => api.get<{ minutes: number | null }>(`/waitlist/estimate?guests=${guests}`), enabled: own === null, placeholderData: (old) => old });
  const minutes = own ?? guess.data?.minutes ?? null;
  const save = useCommand(() => api.put(`/waitlist/${id}`, { name: name.trim(), phone: phone.trim(), guests, note: note.trim(), quotedMinutes: own }), { onDone: () => { void qc.invalidateQueries({ queryKey: ['reservations'] }); onClose(); } });
  return (
    <Modal open side onClose={onClose} title={edit ? edit.name : t('addWaiting')} footer={<Button type="submit" form={formId} tone="primary" size="lg" block disabled={!name.trim()} busy={save.isPending}>{t('common:save')}</Button>}>
      <form id={formId} className="space-y-5" onSubmit={(e) => { e.preventDefault(); if (name.trim() && !save.isPending) save.mutate(); }}>
        <GuestPick value={guests} onChange={setGuests} />
        <div className="grid gap-5 sm:grid-cols-2">
          <Field label={t('name')}><Input value={name} maxLength={120} autoComplete="off" className="!h-12" onChange={(e) => setName(e.target.value)} /></Field>
          <Field label={<>{t('phone')} <span className="font-normal text-muted">({t('common:optional')})</span></>}><Input type="tel" inputMode="tel" value={phone} maxLength={30} autoComplete="off" className="num !h-12" onChange={(e) => setPhone(e.target.value)} /></Field>
        </div>
        <div>
          <p className="mb-1.5 text-sm font-semibold">{t('estimate')}</p>
          <div className="flex items-center gap-2">
            <IconButton icon={Minus} tone="soft" label={t('shorter')} disabled={!minutes} onClick={() => setOwn(Math.max(0, (minutes ?? 0) - 5))} />
            <span aria-live="polite" className="min-w-28 text-center text-lg font-bold">{minutes === null ? (guess.isLoading ? <Spinner className="size-5" /> : '–') : minutes ? f.elapsed(minutes * MIN) : t('noWait')}</span>
            <IconButton icon={Plus} tone="soft" label={t('longer')} disabled={(minutes ?? 0) >= 600} onClick={() => setOwn((minutes ?? 0) + 5)} />
          </div>
          {minutes === null && !guess.isLoading ? <p className="mt-1.5 text-sm text-muted">{t('noFit')}</p> : null}
        </div>
        <Field label={t('common:note')}><Input value={note} maxLength={300} className="!h-12" onChange={(e) => setNote(e.target.value)} /></Field>
      </form>
    </Modal>
  );
}
