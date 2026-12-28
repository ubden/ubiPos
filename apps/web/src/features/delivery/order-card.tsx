import type { DeliveryCard } from '@ubipos/contracts';
import clsx from 'clsx';
import { Bike, Check, Clock, type LucideIcon, MapPin, ShoppingBag } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useFormat } from '../../lib/format.ts';
import { Badge, Button } from '../../ui/index.ts';
import { late, place } from './data.ts';

export interface Primary { label: string; icon: LucideIcon; run: () => void; busy?: boolean }

/** Ödeme durumu: ne tahsil edilecek veya nasıl ödendi. */
export function PayState({ c }: { c: DeliveryCard }) {
  const { t } = useTranslation('delivery');
  if (c.paid) return <Badge hue="green">{c.paidWith.length ? t('pay.paidWith', { method: c.paidWith.join(', ') }) : t('pay.paid')}</Badge>;
  if (c.status === 'delivered') return <Badge hue="coral">{t('pay.unpaid')}</Badge>;
  if (!c.expectedMethod) return null;
  return <Badge>{t(c.expectedKind === 'platform' ? 'pay.online' : c.type === 'takeaway' ? 'pay.counter' : 'pay.door', { method: c.expectedMethod })}</Badge>;
}

export function When({ c, now }: { c: DeliveryCard; now: number }) {
  const { t } = useTranslation('delivery');
  const f = useFormat();
  const text = c.status === 'delivered' && c.deliveredAt ? f.time(c.deliveredAt) : c.status === 'on_way' && c.leftAt && !c.promisedAt ? f.elapsed(now - c.leftAt) : c.promisedAt ? t('promisedAt', { at: f.time(c.promisedAt) }) : f.elapsed(now - c.openedAt);
  return <span className={clsx('num inline-flex shrink-0 items-center gap-1 text-[15px] font-semibold', late(c, now) ? 'text-coral-text' : 'text-muted')}><Clock aria-hidden className="size-4" />{text}</span>;
}

/** Paket kartı. Gövdesi ayrıntıyı açar, alttaki düğme siparişi bir adım ilerletir. */
export function OrderCard({ c, now, primary, selected, onSelect, onOpen }: { c: DeliveryCard; now: number; primary: Primary | null; selected?: boolean; onSelect?: (() => void) | undefined; onOpen: () => void }) {
  const { t } = useTranslation('delivery');
  const f = useFormat();
  const items = c.items.map((i) => `${f.qty(i.qty)} ${i.name}`).join(', ');
  const name = c.customerName || c.phone;
  return (
    <article className={clsx('rounded-card border bg-card', selected ? 'border-primary bg-primary-soft' : 'border-line')}>
      <div className="flex items-start">
        <button type="button" onClick={onOpen} className="min-w-0 flex-1 rounded-t-card px-3.5 pt-3 pb-2.5 text-left hover:bg-ink/4">
          <span className="flex items-center gap-2"><span className="num text-lg font-bold">#{c.number}</span>{c.platform ? <Badge hue="teal">{[c.platform, c.platformRef].filter(Boolean).join(' ')}</Badge> : c.type === 'takeaway' ? <Badge icon={ShoppingBag}>{t('common:type.takeaway')}</Badge> : null}<span className="ml-auto"><When c={c} now={now} /></span></span>
          {name ? <span className="mt-1 block truncate text-[17px] font-bold">{name}</span> : null}
          {c.address || c.district ? <span className="mt-0.5 flex items-start gap-1.5 text-[15px] text-muted"><MapPin aria-hidden className="mt-0.5 size-4 shrink-0" /><span className="line-clamp-2 min-w-0">{c.district ? <b className="font-semibold text-ink">{c.district}</b> : null}{c.district && c.address ? ', ' : ''}{c.address}</span></span> : null}
          <span className="mt-1 line-clamp-2 block text-[15px]">{items || t('noItems')}</span>
          {c.note ? <span className="mt-0.5 line-clamp-2 block text-sm font-medium text-amber-text">{c.note}</span> : null}
          {c.status === 'returned' ? <span className="mt-1.5 block"><Badge hue="coral">{t('returnedWhy', { reason: c.returnReason })}</Badge></span> : c.status === 'ready' ? <span className="mt-1.5 block"><Badge hue="green">{t('status.ready')}</Badge></span> : null}
        </button>
        {onSelect ? (
          <button type="button" role="checkbox" aria-checked={!!selected} aria-label={t('select', { n: c.number })} onClick={onSelect} className="-ml-1 grid size-12 shrink-0 place-items-center">
            <span aria-hidden className={clsx('grid size-6 place-items-center rounded-md border-2', selected ? 'border-primary bg-primary text-white' : 'border-line-strong')}>{selected ? <Check className="size-4" strokeWidth={3.5} /> : null}</span>
          </button>
        ) : null}
      </div>
      <div className="border-t border-line px-3.5 py-2.5">
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1"><span className="num text-lg font-bold">{f.money(c.total)}</span><PayState c={c} />{c.courierName ? <span className="ml-auto inline-flex min-w-0 items-center gap-1 text-[15px] font-semibold"><Bike aria-hidden className="size-4 shrink-0 text-muted" /><span className="truncate">{c.courierName}</span></span> : null}</p>
        {primary ? <Button icon={primary.icon} busy={!!primary.busy} block className="mt-2.5" onClick={primary.run}>{primary.label}</Button> : null}
      </div>
    </article>
  );
}

/** Adres satırı; ayrıntıda ve kurye ekranında aynı görünür. */
export const Address = ({ c }: { c: DeliveryCard }) => (place(c) ? <p className="flex items-start gap-3"><MapPin aria-hidden className="mt-0.5 size-5 shrink-0 text-muted" /><span className="min-w-0"><span className="font-semibold">{place(c)}</span>{c.directions ? <span className="block text-[15px] text-muted">{c.directions}</span> : null}</span></p> : null);
