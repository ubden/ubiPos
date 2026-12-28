import type { ServerEvent } from '@ubipos/contracts';
import { useNavigate } from '@tanstack/react-router';
import { lazy, Suspense, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { onEvent } from '../lib/live.ts';
import { CallCards } from '../features/delivery/calls.tsx';
import { useNewDelivery } from '../features/delivery/data.ts';
import { GuestOrdersHost, openGuestOrders } from '../features/qrmenu/guest-orders.tsx';
import { useSession } from '../lib/session.ts';
import { buzz, play } from '../lib/sound.ts';
import { toast } from '../lib/toast.ts';

/** Yeni paket penceresi ilk açılışta yüklenir. */
const NewDeliveryHost = lazy(() => import('../features/delivery/new-order.tsx').then((m) => ({ default: m.NewDeliveryHost })));

/** Anında haber verilmesi gereken olaylar: hazır sipariş, garson çağrısı, takılan fiş. */
export function LiveAlerts() {
  const { t } = useTranslation();
  const { user, device, can } = useSession();
  const go = useNavigate();
  const takes = can('orders.take');
  const cooks = can('kitchen.view');
  const handles = can('settings.manage') || can('billing.pay');
  const uid = user?.id;
  useEffect(() => onEvent((e: ServerEvent) => {
    const d = (e.data ?? {}) as Record<string, string | null | undefined>;
    if (e.type === 'ticket_new' && cooks && device.mode === 'kitchen') play('order');
    else if (e.type === 'ticket_ready' && takes && (!d.waiterId || d.waiterId === uid || device.mode === 'register')) {
      play('ready');
      buzz([120, 80, 120]);
      toast(t('alerts.ready', { what: d.title ?? '' }), { tone: 'ok', ms: 7000, ...(d.orderId ? { action: { label: t('alerts.open'), run: () => void go({ to: '/order/$id', params: { id: d.orderId as string } }) } } : {}) });
    } else if (e.type === 'print_problem' && (handles || takes)) {
      play('error');
      toast(t('alerts.print', { printer: d.printer ?? '' }), { tone: 'error', ms: 9000, ...(handles ? { action: { label: t('alerts.look'), run: () => void go({ to: '/settings/printers' as never }) } } : {}) });
    } else if (e.type === 'delivery_returned') {
      play('error');
      toast(t('delivery:returnedAlert', { n: d.number ?? '', reason: d.reason ?? '' }), { tone: 'warn', ms: 12_000, action: { label: t('alerts.look'), run: () => void go({ to: '/delivery' }) } });
    } else if (e.type === 'rule_alert') {
      play('ready');
      buzz([120, 80, 120]);
      toast(`${d.title}: ${d.body}`, { tone: 'info', ms: 12_000 });
    } else if (e.type === 'guest_call' && takes) {
      play('ready');
      buzz([200, 100, 200]);
      toast(t(d.kind === 'bill' ? 'alerts.guestBill' : 'alerts.guestCall', { table: t('floor:table', { name: d.table ?? '' }) }), { tone: 'warn', ms: 12_000 });
    } else if (e.type === 'guest_order' && can('guest.manage')) {
      play('order');
      buzz();
      toast(t('alerts.guestOrder', { table: t('floor:table', { name: d.table ?? '' }) }), { tone: 'info', ms: 12_000, ...(d.auto ? {} : { action: { label: t('alerts.look'), run: openGuestOrders } }) });
    }
  }), [t, go, uid, takes, cooks, handles, can, device.mode]);
  const ordering = useNewDelivery((s) => !!s.seed);
  return <><GuestOrdersHost /><CallCards />{ordering ? <Suspense fallback={null}><NewDeliveryHost /></Suspense> : null}</>;
}
