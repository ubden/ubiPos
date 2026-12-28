import type { DeliveryCard } from '@ubipos/contracts';
import { useNavigate } from '@tanstack/react-router';
import { Bike, CircleX, ClipboardList, Pencil, Phone, Printer, RotateCcw, Undo2, Wallet } from 'lucide-react';
import { type ReactNode, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { api } from '../../lib/api.ts';
import { useFormat } from '../../lib/format.ts';
import { useCommand } from '../../lib/hooks.ts';
import { useCan } from '../../lib/session.ts';
import { toast } from '../../lib/toast.ts';
import { Button, Field, Input, Modal, ReasonModal } from '../../ui/index.ts';
import { SheetRow } from '../floor/table-sheet.tsx';
import { assignable, isFinal, refresh, tel, useMove } from './data.ts';
import { Address, PayState, type Primary } from './order-card.tsx';
import { AddressFields, PayFields, PlatformFields, targetOf } from './target-fields.tsx';

/** Teslim edilemeyen paketin nedeni; kurye de kasiyer de aynı pencereyi kullanır. */
export function ReturnDialog({ card, onClose, onDone }: { card: DeliveryCard; onClose: () => void; onDone?: () => void }) {
  const { t } = useTranslation('delivery');
  const run = useCommand((reason: string) => api.post(`/deliveries/${card.id}/return`, { reason }), { refresh, onDone: () => { toast(t('moved.returned', { n: card.number })); onClose(); onDone?.(); } });
  return <ReasonModal open title={t('return.title', { n: card.number })} yes={t('return.yes')} reasons={[t('return.why.away'), t('return.why.address'), t('return.why.refused'), t('return.why.phone')]} onClose={onClose} onPick={(r) => run.mutate(r)} />;
}

function EditDialog({ card, feeAllowed, onClose }: { card: DeliveryCard; feeAllowed: boolean; onClose: () => void }) {
  const { t } = useTranslation('delivery');
  const [v, set] = useState(() => targetOf(card));
  const patch = (p: Partial<typeof v>) => set((o) => ({ ...o, ...p }));
  const save = useCommand(() => api.patch(`/deliveries/${card.id}`, v), { refresh: [...refresh, ['orders']], onDone: () => { toast(t('common:saved')); onClose(); } });
  const delivery = card.type === 'delivery';
  return (
    <Modal open side onClose={onClose} title={t('edit', { n: card.number })} footer={<Button tone="primary" size="lg" block disabled={delivery && !v.address.trim() && !v.platform.trim()} busy={save.isPending} onClick={() => save.mutate()}>{t('common:save')}</Button>}>
      <div className="space-y-5">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t('customerName')}><Input value={v.customerName} maxLength={120} onChange={(e) => patch({ customerName: e.target.value })} /></Field>
          <Field label={t('phone')}><Input type="tel" inputMode="tel" value={v.phone} maxLength={30} onChange={(e) => patch({ phone: e.target.value })} /></Field>
        </div>
        {delivery ? <AddressFields v={v} patch={patch} /> : null}
        {card.platform ? <PlatformFields v={v} patch={patch} recent={[]} /> : null}
        {card.paid ? null : <PayFields v={v} patch={patch} delivery={delivery} feeAllowed={feeAllowed} />}
      </div>
    </Modal>
  );
}

const Fact = ({ label, children }: { label: string; children: ReactNode }) => <div className="flex items-baseline justify-between gap-4 py-2"><dt className="text-muted">{label}</dt><dd className="text-right font-semibold">{children}</dd></div>;

export function Detail({ card: c, primary, feeAllowed, onAssign, onClose }: { card: DeliveryCard; primary: Primary | null; feeAllowed: boolean; onAssign: () => void; onClose: () => void }) {
  const { t } = useTranslation('delivery');
  const f = useFormat();
  const go = useNavigate();
  const canPay = useCan('billing.pay');
  const move = useMove();
  const [dialog, setDialog] = useState<'edit' | 'return' | null>(null);
  const print = useCommand(() => api.post<{ printed: boolean }>(`/deliveries/${c.id}/print`), { onDone: (r) => toast(t(r.printed ? 'printed' : 'floor:noPrinter'), { tone: r.printed ? 'ok' : 'warn' }) });
  if (dialog === 'edit') return <EditDialog card={c} feeAllowed={feeAllowed} onClose={() => setDialog(null)} />;
  if (dialog === 'return') return <ReturnDialog card={c} onClose={() => setDialog(null)} onDone={onClose} />;
  const open = (pay?: boolean) => void go({ to: '/order/$id', params: { id: c.id }, search: { from: 'delivery', ...(pay ? { pay: 1 } : {}) } as never });
  // Bir önceki adım; yanlış ilerletilen paket sonradan da geri alınabilir.
  const back = c.locked ? null : c.status === 'delivered' ? (c.type === 'delivery' ? 'on_way' : 'ready') : c.status === 'on_way' ? 'ready' : c.status === 'ready' ? 'preparing' : null;
  return (
    <Modal open side onClose={onClose} title={`#${c.number} ${c.customerName || t(`common:type.${c.type}`)}`} subtitle={[t(`status.${c.status}`), c.platform, c.platformRef].filter(Boolean).join(', ')} footer={primary ? <Button tone="primary" size="lg" block icon={primary.icon} busy={!!primary.busy} onClick={primary.run}>{primary.label}</Button> : undefined}>
      <div className="space-y-3">
        {c.phone ? <a href={tel(c.phone)} className="num inline-flex min-h-11 items-center gap-3 text-lg font-semibold"><Phone aria-hidden className="size-5 text-muted" />{c.phone}</a> : null}
        <Address c={c} />
        {c.note ? <p className="font-medium text-amber-text">{c.note}</p> : null}
        {c.status === 'returned' ? <p className="font-semibold text-coral-text">{t('returnedWhy', { reason: c.returnReason })}</p> : null}
      </div>
      <ul className="mt-4 divide-y divide-line border-y border-line">{c.items.map((i) => <li key={i.name} className="flex gap-3 py-2"><span className="num w-8 shrink-0 font-bold">{f.qty(i.qty)}</span><span className="min-w-0">{i.name}</span></li>)}{c.items.length ? null : <li className="py-3 text-muted">{t('noItems')}</li>}</ul>
      <dl className="divide-y divide-line">
        {c.fee ? <Fact label={t('fee')}><span className="num">{f.money(c.fee)}</span></Fact> : null}
        <Fact label={t('total')}><span className="num text-xl">{f.money(c.total)}</span></Fact>
        <Fact label={t('expected')}>{c.expectedMethod || c.paid || c.status === 'delivered' ? <PayState c={c} /> : t('pay.unknown')}</Fact>
        {c.courierName ? <Fact label={t('courier')}>{c.courierName}</Fact> : null}
        <Fact label={t('openedAt')}><span className="num">{f.time(c.openedAt)}</span></Fact>
        {c.promisedAt ? <Fact label={t('promised')}><span className="num">{f.time(c.promisedAt)}</span></Fact> : null}
        {c.leftAt ? <Fact label={t('leftAt')}><span className="num">{f.time(c.leftAt)}</span></Fact> : null}
        {c.status === 'delivered' && c.deliveredAt ? <Fact label={t('deliveredAt')}><span className="num">{f.time(c.deliveredAt)}</span></Fact> : null}
      </dl>
      <div className="-mx-2 mt-3 border-t border-line pt-2">
        {c.paid ? null : <SheetRow icon={ClipboardList} label={t('openOrder')} onClick={() => open()} />}
        {!c.paid && canPay && c.items.length ? <SheetRow icon={Wallet} label={t('takePayment')} onClick={() => open(true)} /> : null}
        {assignable(c) ? <SheetRow icon={Bike} label={t(c.courierId ? 'changeCourier' : 'assign.title')} onClick={onAssign} /> : null}
        <SheetRow icon={Pencil} label={t('editInfo')} onClick={() => setDialog('edit')} />
        <SheetRow icon={Printer} label={t('printSlip')} disabled={print.isPending} onClick={() => print.mutate()} />
        {back ? <SheetRow icon={Undo2} label={t(`back.${back}`)} disabled={move.isPending} onClick={() => move.mutate({ card: c, to: back })} /> : null}
        {isFinal(c) || !c.items.length ? null : <SheetRow icon={RotateCcw} label={t('return.yes')} onClick={() => setDialog('return')} />}
        {c.paid ? null : <CancelRow card={c} onDone={onClose} />}
      </div>
    </Modal>
  );
}
function CancelRow({ card, onDone }: { card: DeliveryCard; onDone: () => void }) {
  const { t } = useTranslation('delivery');
  const [asking, setAsking] = useState(false);
  const run = useCommand((reason: string) => api.post(`/orders/${card.id}/cancel`, { reason }), { refresh, onDone: () => { toast(t('cancelled', { n: card.number })); onDone(); } });
  return (
    <>
      <SheetRow icon={CircleX} label={t('cancel')} onClick={() => setAsking(true)} />
      {asking ? <ReasonModal open title={t('cancelTitle', { n: card.number })} yes={t('cancel')} reasons={[card.returnReason, t('return.why.customer'), t('return.why.stock')].filter(Boolean)} onClose={() => setAsking(false)} onPick={(r) => { setAsking(false); run.mutate(r); }} /> : null}
    </>
  );
}
