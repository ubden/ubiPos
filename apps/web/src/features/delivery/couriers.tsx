import type { CourierAccount, CourierView, DeliveryCard } from '@ubipos/contracts';
import { newId } from '@ubipos/core';
import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import clsx from 'clsx';
import { Bike, HandCoins, Pencil, Plus, UserRoundX } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { api } from '../../lib/api.ts';
import { useFormat } from '../../lib/format.ts';
import { useCommand, useStored } from '../../lib/hooks.ts';
import { useBootstrap, useCan } from '../../lib/session.ts';
import { showError, toast } from '../../lib/toast.ts';
import { Badge, Button, Empty, Failed, Field, IconButton, Input, Loading, Modal, MoneyInput, Notice, Select, Switch } from '../../ui/index.ts';
import { refresh, tel } from './data.ts';

/** Kuryenin durumu: yolda kaç paketi var, üstünde ne kadar para var. */
export function useCourierState() {
  const { t } = useTranslation('delivery');
  const f = useFormat();
  return (c: CourierView) => [c.out ? t('couriers.out', { count: c.out }) : '', c.cash ? f.money(c.cash) : ''].filter(Boolean).join(', ') || t('couriers.free');
}

/** Seçilen paketler tek dokunuşla kuryeye verilir. `leave`: yola çıkma sorulmadan yapılır. */
export function CourierPicker({ cards, couriers, leave, onClose }: { cards: DeliveryCard[]; couriers: CourierView[]; leave?: boolean; onClose: (done?: boolean) => void }) {
  const { t } = useTranslation('delivery');
  const state = useCourierState();
  const [go, setGo] = useStored('qa-courier-leave', true);
  const [print, setPrint] = useStored('qa-courier-print', false);
  const [adding, setAdding] = useState(false);
  const leaves = leave || go;
  const run = useCommand((courierId: string | null) => api.post('/deliveries/assign', { orderIds: cards.map((c) => c.id), courierId, leave: leaves, print }), {
    refresh,
    onDone: (_, courierId) => {
      const name = couriers.find((c) => c.id === courierId)?.name;
      const undo = async () => {
        for (const c of cards) {
          if (leaves && c.status !== 'on_way') await api.post(`/deliveries/${c.id}/move`, { status: c.status });
          if (c.courierId !== courierId) await api.post('/deliveries/assign', { orderIds: [c.id], courierId: c.courierId });
        }
      };
      toast(name ? t(leaves ? 'assign.left' : 'assign.given', { count: cards.length, name }) : t(leaves ? 'assign.leftAlone' : 'assign.removed', { count: cards.length }), { action: { label: t('common:undo'), run: () => void undo().catch(showError) } });
      onClose(true);
    },
  });
  const active = couriers.filter((c) => c.active);
  if (adding) return <CourierForm courier={null} onClose={() => setAdding(false)} />;
  const row = 'flex min-h-16 w-full items-center gap-3.5 rounded-ctl border border-line-strong px-4 py-2.5 text-left hover:bg-sunk disabled:opacity-50';
  return (
    <Modal open size="sm" onClose={() => onClose()} title={t('assign.title')} subtitle={cards.map((c) => `#${c.number}`).join(', ')}>
      <div className="grid gap-2">
        {active.map((c) => <button key={c.id} type="button" disabled={run.isPending} onClick={() => run.mutate(c.id)} className={row}><Bike aria-hidden className="size-6 shrink-0 text-muted" /><span className="min-w-0 flex-1"><span className="block truncate text-[17px] font-bold">{c.name}</span><span className="num block text-[15px] text-muted">{state(c)}</span></span></button>)}
        {active.length ? null : <Button size="lg" tone="primary" icon={Plus} onClick={() => setAdding(true)}>{t('couriers.add')}</Button>}
        {leaves || cards.some((c) => c.courierId) ? <button type="button" disabled={run.isPending} onClick={() => run.mutate(null)} className={row}><UserRoundX aria-hidden className="size-6 shrink-0 text-muted" /><span className="min-w-0"><span className="block font-semibold">{t(leaves ? 'assign.noCourier' : 'assign.remove')}</span>{leaves ? <span className="block text-[15px] text-muted">{t('assign.noCourierHint')}</span> : null}</span></button> : null}
      </div>
      <div className="mt-4">
        {leave ? null : <Switch label={t('assign.leave')} checked={go} onChange={setGo} />}
        <Switch label={t('assign.print')} checked={print} onChange={setPrint} />
      </div>
    </Modal>
  );
}

function CourierForm({ courier, onClose }: { courier: CourierView | null; onClose: () => void }) {
  const { t } = useTranslation('delivery');
  const users = useBootstrap().data?.users ?? [];
  const [id] = useState(() => courier?.id ?? newId());
  const [v, set] = useState({ name: courier?.name ?? '', phone: courier?.phone ?? '', userId: courier?.userId ?? '', active: courier?.active ?? true });
  const save = useCommand(() => api.put(`/couriers/${id}`, { ...v, name: v.name.trim(), userId: v.userId || null }), { refresh, onDone: onClose });
  return (
    <Modal open size="sm" onClose={onClose} title={courier ? courier.name : t('couriers.add')} footer={<Button tone="primary" size="lg" block disabled={!v.name.trim()} busy={save.isPending} onClick={() => save.mutate()}>{t('common:save')}</Button>}>
      <div className="space-y-4">
        <Field label={t('common:name')}><Input autoFocus={!courier} value={v.name} maxLength={80} onChange={(e) => set({ ...v, name: e.target.value })} /></Field>
        <Field label={t('phone')}><Input type="tel" inputMode="tel" value={v.phone} maxLength={30} onChange={(e) => set({ ...v, phone: e.target.value })} /></Field>
        <Field label={t('couriers.user')} hint={t('couriers.userHint')}><Select value={v.userId} onChange={(userId) => set({ ...v, userId, ...(v.name ? {} : { name: users.find((u) => u.id === userId)?.name ?? '' }) })} options={[{ value: '', label: t('couriers.noUser') }, ...users.map((u) => ({ value: u.id, label: `${u.name} (${u.roleName})` }))]} /></Field>
        {courier ? <Switch label={t('couriers.active')} checked={v.active} onChange={(active) => set({ ...v, active })} /> : null}
      </div>
    </Modal>
  );
}

export function CouriersDialog({ couriers, onClose, onSettle }: { couriers: CourierView[]; onClose: () => void; onSettle: (id: string) => void }) {
  const { t } = useTranslation('delivery');
  const state = useCourierState();
  const canSettle = useCan('cash.session');
  const [form, setForm] = useState<{ courier: CourierView | null } | null>(null);
  if (form) return <CourierForm courier={form.courier} onClose={() => setForm(null)} />;
  return (
    <Modal open size="md" onClose={onClose} title={t('couriers.title')} footer={couriers.length ? <Button icon={Plus} block size="lg" onClick={() => setForm({ courier: null })}>{t('couriers.add')}</Button> : undefined}>
      {couriers.length ? (
        <ul className="-my-2 divide-y divide-line">{couriers.map((c) => (
          <li key={c.id} className="flex min-h-16 items-center gap-2 py-2">
            <span className={clsx('min-w-0 flex-1', !c.active && 'opacity-55')}><span className="block truncate text-[17px] font-bold">{c.name}</span><span className="num block truncate text-[15px] text-muted">{c.active ? state(c) : t('couriers.passive')}</span></span>
            {canSettle && (c.unsettled || c.cash) ? <Button icon={HandCoins} onClick={() => onSettle(c.id)}>{t('settle.action')}</Button> : null}
            <IconButton icon={Pencil} label={t('couriers.edit', { name: c.name })} onClick={() => setForm({ courier: c })} />
          </li>
        ))}</ul>
      ) : <Empty icon={Bike} title={t('couriers.none')} body={t('couriers.noneBody')} action={<Button tone="primary" icon={Plus} onClick={() => setForm({ courier: null })}>{t('couriers.add')}</Button>} />}
    </Modal>
  );
}

/** Kurye hesabı: beklenen nakit, sayılan ve fark. Teslimatlar bir kez kapanır. */
export function SettleDialog({ id, phone, onClose }: { id: string; phone: string; onClose: () => void }) {
  const { t } = useTranslation('delivery');
  const f = useFormat();
  const { data, error, refetch } = useQuery({ queryKey: ['delivery', 'account', id], queryFn: () => api.get<CourierAccount>(`/couriers/${id}/account`) });
  const [key] = useState(newId);
  const [typed, setTyped] = useState<number | null>(null);
  const [note, setNote] = useState('');
  const received = typed ?? data?.expected ?? 0;
  const difference = received - (data?.expected ?? 0);
  const save = useCommand(() => api.post<{ difference: number }>(`/couriers/${id}/settle`, { id: key, received, expected: data?.expected ?? 0, note: note.trim() }), {
    refresh: [...refresh, ['cash']],
    onDone: (r) => {
      toast(r.difference ? t(r.difference < 0 ? 'settle.doneShort' : 'settle.doneOver', { amount: f.money(Math.abs(r.difference)) }) : t('settle.done'));
      onClose();
    },
  });
  if (error) return <Modal open onClose={onClose} title={t('settle.title')}><Failed error={error} onRetry={() => void refetch()} /></Modal>;
  if (!data) return <Modal open onClose={onClose} title={t('settle.title')}><Loading /></Modal>;
  const blocked = !data.sessionOpen && data.expected > 0;
  return (
    <Modal open side onClose={onClose} title={data.courier.name} subtitle={phone ? <a href={tel(phone)} className="num">{phone}</a> : t('settle.title')} footer={data.items.length ? <Button tone="primary" size="lg" block icon={HandCoins} disabled={blocked} busy={save.isPending} onClick={() => save.mutate()}>{data.expected ? t('settle.take', { amount: f.money(received) }) : t('settle.closeEmpty')}</Button> : undefined}>
      {blocked ? <div className="mb-5"><Notice hue="amber" title={t('settle.noSession')}><Link to="/cash" className="inline-flex min-h-11 items-center font-semibold text-primary-text underline underline-offset-2">{t('settle.openSession')}</Link></Notice></div> : null}
      {data.items.length ? (
        <>
          <p className="text-muted">{t('settle.expected')}</p>
          <p className="num text-[44px] leading-tight font-bold">{f.money(data.expected)}</p>
          {data.expected ? (
            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              <Field label={t('settle.received')}><MoneyInput value={received} onChange={(v) => setTyped(v ?? 0)} /></Field>
              <div><p className="mb-1.5 text-sm font-semibold">{t('settle.difference')}</p><p className={clsx('num flex h-11 items-center text-xl font-bold', difference < 0 ? 'text-coral-text' : difference > 0 ? 'text-amber-text' : 'text-green-text')}>{difference ? f.money(difference) : t('settle.even')}</p></div>
              {difference ? <Field label={t('common:note')} className="sm:col-span-2"><Input value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} /></Field> : null}
            </div>
          ) : null}
          <h3 className="mt-6 mb-1 font-bold">{t('settle.items')}</h3>
          <ul className="divide-y divide-line">{data.items.map((i) => <li key={i.orderId} className="flex min-h-12 items-center gap-3 py-2"><span className="num font-bold">#{i.number}</span><span className="min-w-0 flex-1 truncate">{i.name || '—'}</span>{i.method ? <Badge hue={i.cash ? 'amber' : 'gray'}>{i.method}</Badge> : null}<span className={clsx('num font-semibold', !i.cash && 'text-muted')}>{f.money(i.amount)}</span></li>)}</ul>
        </>
      ) : <Empty icon={HandCoins} title={t('settle.nothing')} />}
      {data.history.length ? (
        <>
          <h3 className="mt-6 mb-1 font-bold">{t('settle.history')}</h3>
          <ul className="divide-y divide-line">{data.history.map((h) => <li key={h.id} className="flex items-center gap-3 py-2.5"><span className="min-w-0 flex-1"><span className="num block font-semibold">{f.dateTime(h.at)}</span><span className="block truncate text-sm text-muted">{[h.userName, h.note].filter(Boolean).join(', ')}</span></span><span className="text-right"><span className="num block font-semibold">{f.money(h.received)}</span>{h.received === h.expected ? null : <span className="num block text-sm font-medium text-coral-text">{f.money(h.received - h.expected)}</span>}</span></li>)}</ul>
        </>
      ) : null}
    </Modal>
  );
}
