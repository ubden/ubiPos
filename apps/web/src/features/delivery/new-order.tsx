import type { DeliveryLookup, DeliveryTarget, NewDeliveryResult } from '@ubipos/contracts';
import { PAID_ON_PLATFORM } from '@ubipos/contracts';
import { COUNTRIES, newId } from '@ubipos/core';
import { useQuery } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import clsx from 'clsx';
import { Check, Plus, Repeat2, Search, X } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { api } from '../../lib/api.ts';
import { useFormat } from '../../lib/format.ts';
import { useCommand, useDebounced } from '../../lib/hooks.ts';
import { useCan, useSession } from '../../lib/session.ts';
import { toast } from '../../lib/toast.ts';
import { Button, Field, IconButton, Input, Modal, Notice, Segmented } from '../../ui/index.ts';
import { CustomerPicker } from '../customers/picker.tsx';
import { refresh, type Seed, useNewDelivery } from './data.ts';
import { AddressFields, EMPTY, PayFields, PlatformFields } from './target-fields.tsx';

type Kind = 'delivery' | 'takeaway' | 'platform';
const digits = (s: string) => s.replace(/\D/g, '');
const NEW = 'new';

export function NewDeliveryHost() {
  const seed = useNewDelivery((s) => s.seed);
  const can = useCan('orders.take');
  return seed && can ? <NewDelivery key={seed.callId ?? seed.phone ?? ''} seed={seed} onClose={() => useNewDelivery.setState({ seed: null })} /> : null;
}

/** Telefon yazılınca müşteri, adresleri ve son siparişleri gelir; kayıtlı değilse aynı pencerede eklenir. */
export default function NewDelivery({ seed, onClose }: { seed: Seed; onClose: () => void }) {
  const { t } = useTranslation('delivery');
  const f = useFormat();
  const go = useNavigate();
  const { venue } = useSession();
  const canSearch = useCan('customers.view');
  const [ids] = useState(() => ({ order: newId(), customer: newId(), address: newId() }));
  const [kind, setKind] = useState<Kind>('delivery');
  const [v, set] = useState<DeliveryTarget>({ ...EMPTY, phone: seed.phone ?? '' });
  const [fee, setFee] = useState<number | null>(null);
  const [note, setNote] = useState('');
  const [customerId, setCustomerId] = useState(seed.customerId ?? '');
  const [addressId, setAddressId] = useState<string | null>(null);
  const [repeatOf, setRepeat] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);
  const patch = ({ fee: x, ...p }: Partial<DeliveryTarget>) => {
    if (x !== undefined) setFee(x);
    set((o) => ({ ...o, ...p }));
  };
  const typed = useDebounced(v.phone, 250);
  const platform = kind === 'platform';
  // Platformların verdiği aracı numaralar müşteri defterinde aranmaz.
  const query = customerId ? `customer=${customerId}` : !platform && digits(typed).length >= 7 ? `phone=${encodeURIComponent(typed)}` : '';
  const { data, isFetching } = useQuery({ queryKey: ['delivery', 'lookup', query], queryFn: () => api.get<DeliveryLookup>(`/deliveries/lookup?${query}`), placeholderData: (old) => (query ? undefined : old) });
  const found = query ? (data?.customer ?? null) : null;
  const addresses = found?.addresses ?? [];
  const address = addressId === NEW ? undefined : (addresses.find((a) => a.id === addressId) ?? addresses[0]);
  const feeAllowed = COUNTRIES[venue.country].deliveryFeeAllowed;
  const feeValue = kind === 'delivery' && feeAllowed ? (fee ?? data?.lastFee ?? 0) : 0;
  const forget = () => {
    setCustomerId('');
    setAddressId(null);
    setRepeat(null);
    if (customerId) set((o) => ({ ...o, phone: '' }));
  };

  const create = useCommand(() => {
    const where = kind === 'takeaway' ? { address: '', district: '', directions: '' } : address ? { address: address.text, district: address.district, directions: address.directions } : { address: v.address.trim(), district: v.district.trim(), directions: v.directions.trim() };
    return api.put<NewDeliveryResult>(`/deliveries/${ids.order}`, {
      ...v, ...where, type: kind === 'takeaway' ? 'takeaway' : 'delivery', fee: feeValue, note: note.trim(), customerName: found?.name ?? v.customerName.trim(), phone: found && customerId ? ((customerId === seed.customerId && seed.phone) || data?.phone) : v.phone.trim(),
      ...(platform ? {} : { platform: '', platformRef: '', ...(v.expectedMethodId === PAID_ON_PLATFORM ? { expectedMethodId: null } : {}) }),
      customerId: platform ? null : (found?.id ?? null), newCustomerId: ids.customer, ...(address ? {} : { newAddressId: ids.address }), ...(repeatOf ? { repeatOf } : {}), ...(seed.callId ? { callId: seed.callId } : {}),
    });
  }, {
    refresh: [...refresh, ['calls']],
    onDone: (r) => {
      if (r.skipped.length) toast(t('new.skipped', { list: r.skipped.map((s) => `${s.name} (${t(`new.why.${s.reason}`)})`).join(', ') }), { tone: 'warn', ms: 12_000 });
      onClose();
      void go({ to: '/order/$id', params: { id: r.id }, search: { from: 'delivery' } as never });
    },
  });
  if (picking) return <CustomerPicker title={t('new.findCustomer')} onClose={() => setPicking(false)} onPick={(c) => { forget(); setCustomerId(c.id); setPicking(false); }} />;

  const needsAddress = kind === 'delivery' && !address && !v.address.trim();
  const ready = kind === 'platform' ? !!v.platform.trim() : !needsAddress;
  const unknown = !platform && !found && digits(v.phone).length >= 7 && typed === v.phone && !isFetching;
  const option = 'flex w-full items-start gap-3 rounded-ctl border px-3.5 py-2.5 text-left min-h-12';
  return (
    <Modal open side onClose={onClose} title={t('new.title')} footer={<Button tone="primary" size="lg" block disabled={!ready} busy={create.isPending} onClick={() => create.mutate()}>{t(repeatOf ? 'new.openRepeat' : 'new.open')}</Button>}>
      <form className="space-y-5" onSubmit={(e) => { e.preventDefault(); if (ready && !create.isPending) create.mutate(); }}>
        <Segmented label={t('new.kind')} value={kind} onChange={(k) => { setKind(k); patch({ expectedMethodId: k === 'platform' ? PAID_ON_PLATFORM : v.expectedMethodId === PAID_ON_PLATFORM ? null : v.expectedMethodId }); if (k === 'platform') forget(); }} options={[{ value: 'delivery', label: t('common:type.delivery') }, { value: 'takeaway', label: t('common:type.takeaway') }, { value: 'platform', label: t('platform') }]} />
        {platform ? <PlatformFields v={v} patch={patch} recent={data?.platforms ?? []} /> : null}
        {customerId && found ? null : (
          <div className="flex items-end gap-2">
            <Field label={platform ? t('phoneOptional') : t('phone')} className="min-w-0 flex-1"><Input type="tel" inputMode="tel" autoComplete="off" autoFocus={!seed.phone && !platform} value={v.phone} maxLength={30} onChange={(e) => { patch({ phone: e.target.value }); setAddressId(null); setRepeat(null); }} /></Field>
            {canSearch && !platform ? <Button icon={Search} onClick={() => setPicking(true)}>{t('new.byName')}</Button> : null}
          </div>
        )}
        {found ? (
          <div className="flex items-center gap-2 rounded-card bg-sunk py-2 pr-2 pl-4"><div className="min-w-0 flex-1"><p className="truncate text-lg font-bold">{found.name}</p><p className="num text-[15px] text-muted">{(customerId && customerId === seed.customerId && seed.phone) || data?.phone}</p></div>{customerId ? <IconButton icon={X} label={t('new.otherCustomer')} onClick={forget} /> : null}</div>
        ) : <Field label={t('customerName')} {...(unknown ? { hint: t('new.willSave') } : {})}><Input value={v.customerName} maxLength={120} autoComplete="off" onChange={(e) => patch({ customerName: e.target.value })} /></Field>}
        {found?.blocked ? <Notice hue="coral">{t('new.blocked')}</Notice> : null}
        {found?.note ? <Notice hue="amber">{found.note}</Notice> : null}

        {kind === 'takeaway' ? null : addresses.length ? (
          <div role="radiogroup" aria-label={t('address')} className="space-y-2">
            <p className="text-sm font-semibold">{t('address')}</p>
            {addresses.map((a) => <button key={a.id} type="button" role="radio" aria-checked={a.id === address?.id} onClick={() => setAddressId(a.id)} className={clsx(option, a.id === address?.id ? 'border-primary bg-primary-soft' : 'border-line-strong hover:bg-sunk')}><span className="min-w-0">{a.label ? <span className="block text-sm font-semibold text-muted">{a.label}</span> : null}<span className="block font-medium">{[a.text, a.district].filter(Boolean).join(', ')}</span>{a.directions ? <span className="block text-sm text-muted">{a.directions}</span> : null}</span></button>)}
            <button type="button" role="radio" aria-checked={addressId === NEW} onClick={() => setAddressId(NEW)} className={clsx(option, 'items-center font-semibold', addressId === NEW ? 'border-primary bg-primary-soft' : 'border-line-strong hover:bg-sunk')}><Plus aria-hidden className="size-5" />{t('new.otherAddress')}</button>
          </div>
        ) : null}
        {kind !== 'takeaway' && !address ? <AddressFields v={v} patch={patch} /> : null}

        {found && data?.orders.length ? (
          <div>
            <p className="mb-1.5 text-sm font-semibold">{t('new.lastOrders')}</p>
            <ul className="space-y-2">{data.orders.map((o) => {
              const on = repeatOf === o.id;
              return <li key={o.id}><button type="button" aria-pressed={on} onClick={() => setRepeat(on ? null : o.id)} className={clsx(option, 'items-center', on ? 'border-primary bg-primary-soft' : 'border-line-strong hover:bg-sunk')}><span className="min-w-0 flex-1"><span className="line-clamp-2 block font-medium">{o.items}</span><span className="num block text-sm text-muted">{f.dateTime(o.openedAt)}, {f.money(o.total)}</span></span><span className="inline-flex shrink-0 items-center gap-1.5 font-semibold text-primary-text">{on ? <Check aria-hidden className="size-5" /> : <Repeat2 aria-hidden className="size-5" />}{t(on ? 'new.repeating' : 'new.repeat')}</span></button></li>;
            })}</ul>
            {repeatOf ? <p className="mt-1.5 text-sm text-muted">{t('new.repeatHint')}</p> : null}
          </div>
        ) : null}

        <PayFields v={{ ...v, fee: feeValue }} patch={patch} delivery={kind === 'delivery'} feeAllowed={feeAllowed} />
        <Field label={t('common:note')}><Input value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} /></Field>
        <button type="submit" hidden aria-hidden tabIndex={-1} />
      </form>
    </Modal>
  );
}
