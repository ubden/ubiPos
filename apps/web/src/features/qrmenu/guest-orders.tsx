import type { GuestOrderView } from '@ubipos/contracts';
import { useQuery } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import clsx from 'clsx';
import { Check, Smartphone, Undo2, X } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { create } from 'zustand';
import { api } from '../../lib/api.ts';
import { useFormat } from '../../lib/format.ts';
import { useCommand, useNow } from '../../lib/hooks.ts';
import { useCan } from '../../lib/session.ts';
import { showError, toast } from '../../lib/toast.ts';
import { Badge, Button, Card, Empty, IconButton, Loading, Modal, Notice, ReasonModal } from '../../ui/index.ts';

const useOpen = create<{ open: boolean }>(() => ({ open: false }));
/** QR siparişleri hangi ekranda olunursa olunsun aynı pencerede onaylanır. */
export const openGuestOrders = () => useOpen.setState({ open: true });

/** Masa ekranının üstündeki rozet; bekleyen yokken yer kaplamaz. */
export function GuestOrdersButton({ count }: { count: number }) {
  const { t } = useTranslation('qrmenu');
  const can = useCan('guest.manage');
  return count && can ? <Button tone="coral" icon={Smartphone} className="max-sm:order-last max-sm:w-full" onClick={openGuestOrders}>{t('orders.badge', { count })}</Button> : null;
}
export function GuestOrdersHost() {
  const open = useOpen((s) => s.open);
  const can = useCan('guest.manage');
  return open && can ? <GuestOrders onClose={() => useOpen.setState({ open: false })} /> : null;
}

function GuestOrders({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation('qrmenu');
  const { data } = useQuery({ queryKey: ['guest', 'orders'], queryFn: () => api.get<GuestOrderView[]>('/guest/orders'), staleTime: 0 });
  return (
    <Modal open side onClose={onClose} title={t('orders.title')}>
      {!data ? <Loading /> : data.length ? <div className="grid gap-4">{data.map((o) => <Order key={o.id} o={o} />)}</div> : <Empty icon={Check} title={t('orders.none')} />}
    </Modal>
  );
}

function Order({ o }: { o: GuestOrderView }) {
  const { t } = useTranslation('qrmenu');
  const f = useFormat();
  const now = useNow();
  const go = useNavigate();
  const [out, setOut] = useState<string[]>([]);
  const [rejecting, setRejecting] = useState(false);
  const keep = o.lines.filter((l) => !out.includes(l.id));
  const stuck = keep.some((l) => l.problem);
  const refresh = [['guest'], ['floor']];
  const accept = useCommand(() => api.post<{ orderId: string }>(`/guest/orders/${o.id}/accept`, { exclude: out }), {
    refresh,
    onDone: (r) => toast(t('orders.accepted', { table: o.table.name }), { action: { label: t('orders.openBill'), run: () => { useOpen.setState({ open: false }); void go({ to: '/order/$id', params: { id: r.orderId } }); } } }),
    onError: showError,
  });
  const reject = useCommand((reason: string) => api.post(`/guest/orders/${o.id}/reject`, { reason }), { refresh, onDone: () => toast(t('orders.rejected', { table: o.table.name })) });
  return (
    <Card>
      <header className="flex items-baseline justify-between gap-3 px-4 pt-3.5"><h3 className="text-lg font-bold">{t('orders.table', { name: o.table.name })}</h3><span className="text-sm text-muted">{now - o.createdAt < 60_000 ? t('orders.justNow') : t('orders.waiting', { time: f.elapsed(now - o.createdAt) })}</span></header>
      {o.note ? <div className="px-4 pt-2"><Notice hue="amber">{o.note}</Notice></div> : null}
      <ul className="px-4 py-2">
        {o.lines.map((l) => {
          const gone = out.includes(l.id);
          return (
            <li key={l.id} className="flex items-start gap-3 border-b border-line py-2 last:border-0">
              <span className="num mt-2 min-w-7 text-[17px] font-bold">{l.qty}×</span>
              <div className={clsx('min-w-0 flex-1 py-1.5', gone && 'text-muted line-through')}>
                <p className="font-semibold">{l.name}{l.portionName ? `, ${l.portionName}` : ''}</p>
                {l.modifiers.length ? <p className="text-sm text-muted">{l.modifiers.join(', ')}</p> : null}
                {l.note ? <p className="text-sm font-medium text-amber-text">{l.note}</p> : null}
                {l.problem && !gone ? <Badge hue="coral" className="mt-1">{t(`orders.problem.${l.problem}`)}</Badge> : null}
                {l.was !== null && !gone ? <p className="text-sm text-amber-text">{t('orders.priceChanged', { was: f.money(l.was) })}</p> : null}
              </div>
              <span className={clsx('num mt-2 font-semibold', gone && 'text-muted line-through')}>{f.money(l.total)}</span>
              <IconButton size="md" icon={gone ? Undo2 : X} label={gone ? t('orders.putBack', { product: l.name }) : t('orders.takeOut', { product: l.name })} onClick={() => setOut(gone ? out.filter((x) => x !== l.id) : [...out, l.id])} />
            </li>
          );
        })}
      </ul>
      <footer className="flex flex-wrap items-center gap-2 border-t border-line px-4 py-3">
        <span className="num mr-auto text-lg font-bold">{f.money(keep.reduce((a, l) => a + l.total, 0))}</span>
        <Button disabled={accept.isPending} busy={reject.isPending} onClick={() => setRejecting(true)}>{t('orders.reject')}</Button>
        <Button tone="green" icon={Check} disabled={!keep.length || stuck || reject.isPending} busy={accept.isPending} onClick={() => accept.mutate()}>{t('orders.accept')}</Button>
        {stuck ? <p className="w-full text-sm text-coral-text">{t('orders.stuck')}</p> : null}
      </footer>
      <ReasonModal open={rejecting} title={t('orders.rejectTitle', { table: o.table.name })} yes={t('orders.reject')} reasons={[t('orders.why.soldOut'), t('orders.why.closed'), t('orders.why.nobody')]} onClose={() => setRejecting(false)} onPick={(reason) => { setRejecting(false); reject.mutate(reason); }}>
        <p className="mb-3 text-sm text-muted">{t('orders.rejectBody')}</p>
      </ReasonModal>
    </Card>
  );
}
