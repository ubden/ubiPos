import { type KnownGuest, type ReservationView, type SavedReservation, stayMinutes } from '@ubipos/contracts';
import { newId } from '@ubipos/core';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import clsx from 'clsx';
import { Armchair, Minus, Plus } from 'lucide-react';
import { type ReactNode, useId, useLayoutEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ApiError, api } from '../../lib/api.ts';
import { useFormat } from '../../lib/format.ts';
import { useCommand, useDebounced, useMedia, useNow } from '../../lib/hooks.ts';
import { useSettings } from '../../lib/session.ts';
import { showError, toast } from '../../lib/toast.ts';
import { Badge, Button, Field, IconButton, Input, Modal, Notice, Segmented, Spinner, Textarea } from '../../ui/index.ts';
import { useFloor } from '../floor/use-floor.ts';
import { HOUR, MIN, marks, parseClock } from './model.ts';
import { TableChooser, useTableOptions } from './tables.tsx';
import { useClock, useSpan, useTableText } from './use-reservations.ts';

/** Gün seçimi: çoğu kayıt bugün veya yarın içindir, kalanı takvimden. */
export function DayPick({ value, onChange, min }: { value: string; onChange: (date: string) => void; min?: string }) {
  const { t } = useTranslation('reservations');
  const { today, tomorrow } = useClock();
  return (
    <div className="flex min-w-0 gap-2">
      <Segmented label={t('day')} value={value} onChange={onChange} options={[{ value: today, label: t('today') }, { value: tomorrow, label: t('tomorrow') }]} />
      <Input type="date" aria-label={t('date')} value={value} min={min} onChange={(e) => e.target.value && onChange(e.target.value)} className={clsx('num !h-12 min-w-0 flex-1 sm:!w-40 sm:flex-none', value !== today && value !== tomorrow && 'border-primary')} />
    </div>
  );
}

const QUICK = 'num h-12 min-w-12 shrink-0 rounded-ctl px-3 text-[17px] font-semibold';
/** Yazılan değer ile yanındaki hazır düğmeler aynı şeyi seçer; klavyeyle yalnız kutu gezilir. */
function Quick<T extends number>({ label, input, options, value, onPick }: { label: string; input: ReactNode; options: { value: T; label: string }[]; value: T; onPick: (v: T) => void }) {
  const box = useRef<HTMLDivElement>(null);
  // Seçilen düğme görünür kalır; parmakla kaydırırken yer değiştirmesin diye yalnız seçim değişince.
  useLayoutEffect(() => {
    const el = box.current?.querySelector<HTMLElement>(`[data-value="${value}"]`);
    if (el && box.current) box.current.scrollLeft = el.offsetLeft - box.current.clientWidth / 2 + el.clientWidth / 2;
  }, [value]);
  return (
    <div>
      <p className="mb-1.5 text-sm font-semibold">{label}</p>
      <div className="flex gap-2">
        {input}
        <div ref={box} className="relative -my-1 flex min-w-0 flex-1 gap-1.5 overflow-x-auto py-1">
          {options.map((o) => <button key={o.value} type="button" tabIndex={-1} data-value={o.value} aria-pressed={o.value === value} onClick={() => onPick(o.value)} className={clsx(QUICK, o.value === value ? 'bg-primary text-white' : 'bg-sunk hover:bg-line')}>{o.label}</button>)}
        </div>
      </div>
    </div>
  );
}
const TYPED = 'num !h-12 !w-[84px] shrink-0 !px-1 text-center text-xl font-bold';

function TimePick({ date, value, focus, onChange }: { date: string; value: number; focus: boolean; onChange: (at: number) => void }) {
  const { t } = useTranslation('reservations');
  const f = useFormat();
  const clock = useClock();
  const now = useNow(60_000);
  // Parmakla kullanılan cihazda klavye kendiliğinden açılıp hazır düğmeleri örtmesin.
  const mouse = useMedia('(pointer: fine)');
  const [text, setText] = useState<string | null>(null);
  const { from, to } = clock.range(date);
  const bad = text !== null && parseClock(text) === null;
  return (
    <Quick label={t('time')} value={value} onPick={(at) => { setText(null); onChange(at); }} options={marks(Math.max(from, Math.floor(now / (HOUR / 2)) * (HOUR / 2)), to, HOUR / 2).map((at) => ({ value: at, label: f.time(at) }))}
      input={<Input autoFocus={mouse && focus} inputMode="numeric" autoComplete="off" maxLength={5} aria-label={t('time')} aria-invalid={bad} value={text ?? f.time(value)} className={TYPED} onFocus={(e) => e.target.select()} onBlur={() => setText(null)}
        onChange={(e) => {
          setText(e.target.value);
          const m = parseClock(e.target.value);
          if (m !== null) onChange(clock.at(date, m));
        }} />} />
  );
}
export function GuestPick({ value, onChange }: { value: number; onChange: (n: number) => void }) {
  const { t } = useTranslation('reservations');
  const [text, setText] = useState<string | null>(null);
  return (
    <Quick label={t('guests')} value={value} onPick={(n) => { setText(null); onChange(n); }} options={[1, 2, 3, 4, 5, 6, 7, 8, 10, 12, 15, 20].map((n) => ({ value: n, label: String(n) }))}
      input={<Input inputMode="numeric" autoComplete="off" maxLength={3} aria-label={t('guests')} value={text ?? String(value)} className={TYPED} onFocus={(e) => e.target.select()} onBlur={() => setText(null)}
        onChange={(e) => {
          const s = e.target.value.replace(/\D/g, '');
          setText(s);
          if (Number(s) >= 1 && Number(s) <= 200) onChange(Number(s));
        }} />} />
  );
}
export function Past({ guest }: { guest: Pick<KnownGuest, 'noShows' | 'visits' | 'blocked'> }) {
  const { t } = useTranslation('reservations');
  if (!guest.noShows && !guest.visits && !guest.blocked) return null;
  return <span className="flex flex-wrap gap-1.5">{guest.blocked ? <Badge hue="coral">{t('blocked')}</Badge> : null}{guest.noShows ? <Badge hue="coral">{t('noShows', { count: guest.noShows })}</Badge> : null}{guest.visits ? <Badge hue="green">{t('visits', { count: guest.visits })}</Badge> : null}</span>;
}

export interface Preset { date: string; startAt?: number | undefined; tableIds?: string[] | undefined; phone?: string | undefined }
/** Hızlı kayıt: saat, kişi, ad. Masa ve süre kendiliğinden gelir, istenirse değiştirilir. */
export function ReservationForm({ edit, preset, onClose, onSaved }: { edit?: ReservationView; preset: Preset; onClose: () => void; onSaved: (date: string) => void }) {
  const { t } = useTranslation('reservations');
  const f = useFormat();
  const clock = useClock();
  const span = useSpan();
  const qc = useQueryClient();
  const tableText = useTableText();
  const floor = useFloor();
  const { stay } = useSettings().orders;
  const formId = useId();
  const mouse = useMedia('(pointer: fine)');
  const [id] = useState(() => edit?.id ?? newId());
  const past = preset.date < clock.today;
  const [date, setDate] = useState(() => (edit ? clock.dateOf(edit.startAt) : past ? clock.today : preset.date));
  const [startAt, setStart] = useState(() => edit?.startAt ?? preset.startAt ?? (date === clock.today ? Math.ceil(Date.now() / (HOUR / 2)) * (HOUR / 2) : clock.at(date, 19 * 60)));
  const [guests, setGuests] = useState(edit?.guests ?? 2);
  const [name, setName] = useState(edit?.name ?? '');
  const [phone, setPhone] = useState(edit?.phone ?? preset.phone ?? '');
  const [note, setNote] = useState(edit?.note ?? '');
  /** null: ayardaki süre ve önerilen masa. */
  const [own, setOwn] = useState<number | null>(edit ? (edit.endAt - edit.startAt) / MIN : null);
  const [tables, setTables] = useState<string[] | null>(edit ? edit.tableIds : (preset.tableIds ?? null));
  const [choosing, setChoosing] = useState(false);
  const minutes = own ?? stayMinutes(stay, guests);
  const seated = edit?.status === 'seated';

  // Ad elle yazılmadıysa telefonla bulunan ad yerine geçer.
  const [found, setFound] = useState('');
  const digits = useDebounced(phone, 250).replace(/[^\d+]/g, '');
  const known = useQuery({ queryKey: ['reservations', 'guest', digits], queryFn: () => api.get<KnownGuest | null>(`/reservations/guest?phone=${encodeURIComponent(digits)}`), enabled: digits.length >= 7 });
  const guest = digits.length >= 7 ? known.data : null;
  if (guest?.name && guest.name !== found) {
    setFound(guest.name);
    if (!name.trim() || name === found) setName(guest.name);
  }

  const { data: options } = useTableOptions({ startAt, guests, minutes, except: edit?.id }, !seated);
  const ids = tables ?? options?.suggested ?? [];
  const info = options?.tables.filter((x) => ids.includes(x.id)) ?? [];
  const nameOf = (x: string) => floor.data?.tables.find((y) => y.id === x)?.name ?? '';
  const clash = tables ? info.find((x) => x.conflict) : undefined;
  const occupied = info.find((x) => x.occupiedUntil);
  const seats = floor.data?.tables.filter((x) => ids.includes(x.id)).reduce((n, x) => n + x.seats, 0) ?? 0;

  const save = useCommand(() => api.put<SavedReservation>(`/reservations/${id}`, { name: name.trim(), phone: phone.trim(), guests, startAt, ...(own ? { minutes: own } : {}), tableIds: tables, note: note.trim(), source: preset.phone ? 'phone' : 'staff', force: !!clash }), {
    onDone: (r) => {
      void qc.invalidateQueries({ queryKey: ['reservations'] });
      toast([f.time(startAt), name.trim(), t('people', { count: guests }), tableText(r.tableIds)].join(', '));
      onSaved(date);
    },
    // Masa bu arada başkasına verildiyse form açık kalır ve kiminle çakıştığını gösterir.
    onError: (e) => (e instanceof ApiError && e.code === 'RESERVATION_CONFLICT' ? void qc.invalidateQueries({ queryKey: ['reservations', 'tables'] }) : showError(e)),
  });
  const changeDate = (d: string) => {
    setDate(d);
    setStart(clock.at(d, clock.minutesOf(startAt)));
  };
  return (
    <Modal open side onClose={onClose} title={edit ? edit.name : t('new')} footer={<Button type="submit" form={formId} tone={clash ? 'amber' : 'primary'} size="lg" block disabled={!name.trim()} busy={save.isPending}>{clash ? t('conflict.save') : t('common:save')}</Button>}>
      <form id={formId} className="space-y-5" onSubmit={(e) => { e.preventDefault(); if (name.trim() && !save.isPending) save.mutate(); }}>
        {seated ? null : (
          <>
            <DayPick value={date} min={clock.today} onChange={changeDate} />
            <TimePick date={date} value={startAt} focus={!edit && !preset.startAt} onChange={setStart} />
          </>
        )}
        <GuestPick value={guests} onChange={setGuests} />
        <div className="grid gap-5 sm:grid-cols-2">
          <Field label={t('name')}><Input autoFocus={mouse && !edit && !!preset.startAt} value={name} maxLength={120} autoComplete="off" className="!h-12" onChange={(e) => setName(e.target.value)} /></Field>
          <Field label={<>{t('phone')} <span className="font-normal text-muted">({t('common:optional')})</span></>}><Input type="tel" inputMode="tel" value={phone} maxLength={30} autoComplete="off" className="num !h-12" onChange={(e) => setPhone(e.target.value)} /></Field>
        </div>
        {guest ? <div className="-mt-2 space-y-1.5"><Past guest={guest} />{guest.note ? <p className="text-[15px] text-pretty text-muted">{guest.note}</p> : null}</div> : null}
        {seated ? null : (
          <section aria-label={t('table')} className="rounded-card border border-line">
            <div className="flex min-h-16 items-center gap-3 py-2 pr-2 pl-4">
              <Armchair aria-hidden className="size-6 shrink-0 text-muted" />
              <div className="min-w-0 flex-1">
                <p className="truncate font-bold">{!options && !tables ? <Spinner className="size-5" /> : ids.length ? tableText(ids) : tables ? t('noTable') : t('noneFree')}</p>
                {ids.length ? <p className={clsx('text-sm', seats < guests ? 'text-amber-text' : 'text-muted')}>{t(seats < guests ? 'seatsShort' : 'seats', { count: seats })}{tables ? '' : `, ${t('suggested')}`}</p> : tables ? null : <p className="text-sm text-muted">{t('savedWithout')}</p>}
              </div>
              <Button tone="ghost" onClick={() => setChoosing(true)}>{t('change')}</Button>
            </div>
            {!tables && options && !options.suggested.length && options.others.length ? (
              <div className="flex flex-wrap items-center gap-2 border-t border-line px-4 py-3"><span className="text-[15px]">{t('freeAt')}</span>{options.others.map((at) => <Button key={at} className="num" onClick={() => setStart(at)}>{f.time(at)}</Button>)}</div>
            ) : null}
            {clash?.conflict ? <div className="p-2 pt-0"><Notice hue="coral" action={<Button size="sm" className="!h-11" onClick={() => setTables(null)}>{t('suggest')}</Button>}>{t('conflict.body', { table: nameOf(clash.id), name: clash.conflict.name, from: f.time(clash.conflict.from), to: f.time(clash.conflict.to) })}</Notice></div>
              : occupied?.occupiedUntil ? <div className="p-2 pt-0"><Notice hue="amber">{t('occupiedUntil', { table: nameOf(occupied.id), at: f.time(occupied.occupiedUntil) })}</Notice></div> : null}
          </section>
        )}
        <details className="rounded-card border border-line px-4" open={!!edit}>
          <summary className="flex min-h-12 cursor-pointer items-center justify-between gap-3 font-semibold">{t('more')}<span className="font-normal text-muted">{span(minutes * MIN)}</span></summary>
          <div className="space-y-4 pb-4">
            <div>
              <p className="mb-1.5 text-sm font-semibold">{t('duration')}</p>
              <div className="flex items-center gap-2">
                <IconButton icon={Minus} tone="soft" label={t('shorter')} disabled={minutes <= 15} onClick={() => setOwn(minutes - 15)} />
                <span aria-live="polite" className="num min-w-28 text-center text-lg font-bold">{span(minutes * MIN)}</span>
                <IconButton icon={Plus} tone="soft" label={t('longer')} disabled={minutes >= 720} onClick={() => setOwn(minutes + 15)} />
                <span className="num ml-2 text-muted">{f.time((edit?.seatedAt ?? startAt) + minutes * MIN)}</span>
              </div>
            </div>
            <Field label={t('common:note')}><Textarea rows={2} value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} /></Field>
          </div>
        </details>
      </form>
      {choosing ? <TableChooser title={t('chooseTable')} ask={{ startAt, guests, minutes, except: edit?.id }} value={tables?.length ? tables : null} yes={t('common:ok')} onClose={() => setChoosing(false)} onNone={() => { setTables([]); setChoosing(false); }} onPick={(x) => { setTables(x); setChoosing(false); }} /> : null}
    </Modal>
  );
}
