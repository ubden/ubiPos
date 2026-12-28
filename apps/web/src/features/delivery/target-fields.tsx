import type { DeliveryCard, DeliveryTarget } from '@ubipos/contracts';
import { PAID_ON_PLATFORM } from '@ubipos/contracts';
import { COUNTRIES } from '@ubipos/core';
import { useTranslation } from 'react-i18next';
import { useSession } from '../../lib/session.ts';
import { Button, Chip, Field, Input, MoneyInput, Textarea } from '../../ui/index.ts';
import { useMethods } from '../pos/pay.tsx';

export const EMPTY: DeliveryTarget = { customerName: '', phone: '', address: '', district: '', directions: '', platform: '', platformRef: '', expectedMethodId: null, fee: 0, promisedAt: null };
export const targetOf = (c: DeliveryCard): DeliveryTarget => ({ customerName: c.customerName, phone: c.phone, address: c.address, district: c.district, directions: c.directions, platform: c.platform, platformRef: c.platformRef, expectedMethodId: c.expectedMethodId, fee: c.fee, promisedAt: c.promisedAt });
type Patch = (p: Partial<DeliveryTarget>) => void;

export function AddressFields({ v, patch }: { v: DeliveryTarget; patch: Patch }) {
  const { t } = useTranslation('delivery');
  return (
    <>
      <Field label={t('address')}><Textarea rows={2} value={v.address} maxLength={400} onChange={(e) => patch({ address: e.target.value })} /></Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={t('district')}><Input value={v.district} maxLength={80} onChange={(e) => patch({ district: e.target.value })} /></Field>
        <Field label={t('directions')}><Input value={v.directions} maxLength={300} placeholder={t('directionsHint')} onChange={(e) => patch({ directions: e.target.value })} /></Field>
      </div>
    </>
  );
}
/** Platform adı serbesttir; ülkede yaygın olanlar ve daha önce yazılanlar tek dokunuştur. */
export function PlatformFields({ v, patch, recent }: { v: DeliveryTarget; patch: Patch; recent: string[] }) {
  const { t } = useTranslation('delivery');
  const { venue } = useSession();
  const names = [...new Map([...recent, ...COUNTRIES[venue.country].deliveryPlatforms].map((n) => [n.toLocaleLowerCase('tr'), n])).values()].slice(0, 8);
  return (
    <>
      <div className="flex flex-wrap gap-2">{names.map((n) => <Chip key={n} on={v.platform === n} className="min-h-11" onClick={() => patch({ platform: n })}>{n}</Chip>)}</div>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={t('platform')}><Input value={v.platform} maxLength={40} onChange={(e) => patch({ platform: e.target.value })} /></Field>
        <Field label={t('platformRef')}><Input value={v.platformRef} maxLength={40} autoComplete="off" onChange={(e) => patch({ platformRef: e.target.value })} /></Field>
      </div>
    </>
  );
}
const pad = (n: number) => String(n).padStart(2, '0');
const clock = (at: number) => `${pad(new Date(at).getHours())}:${pad(new Date(at).getMinutes())}`;
/** Yazılan saat geçtiyse ertesi gündür (gece yarısını aşan sipariş). */
const nextAt = (hhmm: string): number | null => {
  const [h, m] = hhmm.split(':').map(Number);
  if (h === undefined || m === undefined || Number.isNaN(h) || Number.isNaN(m)) return null;
  const d = new Date();
  d.setHours(h, m, 0, 0);
  return d.getTime() < Date.now() - 60_000 ? d.getTime() + 86_400_000 : d.getTime();
};
export function PayFields({ v, patch, delivery, feeAllowed }: { v: DeliveryTarget; patch: Patch; delivery: boolean; feeAllowed: boolean }) {
  const { t } = useTranslation('delivery');
  const methods = useMethods().filter((m) => m.kind !== 'account' && (m.kind !== 'platform' || m.id === v.expectedMethodId));
  return (
    <>
      <div>
        <p className="mb-1.5 text-sm font-semibold">{t('expected')}</p>
        <div className="flex flex-wrap gap-2">
          {v.platform && !methods.some((m) => m.kind === 'platform') ? <Chip on={v.expectedMethodId === PAID_ON_PLATFORM} className="min-h-11" onClick={() => patch({ expectedMethodId: v.expectedMethodId === PAID_ON_PLATFORM ? null : PAID_ON_PLATFORM })}>{t('paidOnline')}</Chip> : null}
          {methods.map((m) => <Chip key={m.id} on={v.expectedMethodId === m.id} className="min-h-11" onClick={() => patch({ expectedMethodId: v.expectedMethodId === m.id ? null : m.id })}>{m.name}</Chip>)}
        </div>
      </div>
      <div className="grid items-start gap-4 sm:grid-cols-2">
        {delivery && feeAllowed ? <Field label={t('fee')}><MoneyInput value={v.fee} onChange={(fee) => patch({ fee: fee ?? 0 })} /></Field> : null}
        <div>
          <Field label={t('promised')}><Input type="time" value={v.promisedAt ? clock(v.promisedAt) : ''} onChange={(e) => patch({ promisedAt: nextAt(e.target.value) })} /></Field>
          <div className="mt-2 flex gap-2">{[30, 45, 60].map((m) => <Button key={m} className="min-w-0 flex-1 px-1!" onClick={() => patch({ promisedAt: Math.ceil((Date.now() + m * 60_000) / 300_000) * 300_000 })}>{t('common:unit.min', { n: m })}</Button>)}</div>
        </div>
      </div>
    </>
  );
}
