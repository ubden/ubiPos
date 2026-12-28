import type { DeliveryBoard, DeliveryCard } from '@ubipos/contracts';
import type { DeliveryStatus } from '@ubipos/core';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { create } from 'zustand';
import { api } from '../../lib/api.ts';
import { useCommand } from '../../lib/hooks.ts';
import { showError, toast } from '../../lib/toast.ts';

export const useBoard = (enabled = true) => useQuery({ queryKey: ['delivery'], queryFn: () => api.get<DeliveryBoard>('/deliveries'), enabled });
export const refresh = [['delivery']];
export const tel = (phone: string) => `tel:${phone.replace(/[^\d+]/g, '')}`;
export const place = (c: Pick<DeliveryCard, 'address' | 'district'>) => [c.address, c.district].filter(Boolean).join(', ');
/** Kuryenin telefonunda yüklü harita uygulaması açılır. */
export const mapUrl = (c: Pick<DeliveryCard, 'address' | 'district'>) => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(place(c))}`;

export const COLUMNS = ['new', 'kitchen', 'road', 'done'] as const;
export type Column = (typeof COLUMNS)[number];
/** Dönen paket yeniden dükkândadır; hazır olanların yanında durur. */
const COLUMN: Record<DeliveryStatus, Column> = { new: 'new', preparing: 'kitchen', ready: 'kitchen', returned: 'kitchen', on_way: 'road', delivered: 'done' };
export const columnOf = (c: DeliveryCard): Column => COLUMN[c.status];
export const isFinal = (c: DeliveryCard) => c.status === 'delivered' || c.status === 'returned';
/** Birlikte kuryeye verilebilen paketler. */
export const assignable = (c: DeliveryCard) => c.type === 'delivery' && !isFinal(c) && c.items.length > 0;
export const late = (c: DeliveryCard, now: number) => !isFinal(c) && c.promisedAt !== null && c.promisedAt < now;

export interface Seed { phone?: string; customerId?: string; callId?: string }
export const useNewDelivery = create<{ seed: Seed | null }>(() => ({ seed: null }));
/** Yeni paket penceresi hangi ekranda olunursa olunsun açılır; çalan telefon beklemez. */
export const openNewDelivery = (seed: Seed = {}) => useNewDelivery.setState({ seed });

/** Durum değiştirir ve yanlış dokunuş için geri alma sunar. */
export function useMove() {
  const { t } = useTranslation('delivery');
  return useCommand(({ card, to }: { card: DeliveryCard; to: DeliveryStatus; quiet?: boolean }) => api.post(`/deliveries/${card.id}/move`, { status: to }), {
    refresh,
    onDone: (_, { card, to, quiet }) => {
      if (!quiet) toast(t(`moved.${to}`, { n: card.number }), { action: { label: t('common:undo'), run: () => void api.post(`/deliveries/${card.id}/move`, { status: card.status }).catch(showError) } });
    },
  });
}
