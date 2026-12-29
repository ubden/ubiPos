import type { DeliveryCard } from '@ubipos/contracts';
import { newId } from '@ubipos/core';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { api } from '../../lib/api.ts';
import { useFormat } from '../../lib/format.ts';
import { useCommand, useStored } from '../../lib/hooks.ts';
import { useSession } from '../../lib/session.ts';
import { showError, toast } from '../../lib/toast.ts';
import { Button, Modal, Switch } from '../../ui/index.ts';
import { METHOD_ICON, useMethods } from '../pos/pay.tsx';
import { refresh } from './data.ts';

/** Teslimde alınan ödeme. Tek dokunuş hem hesabı kapatır hem paketi teslim edilmiş yapar. */
export function DeliverDialog({ card, courier, onClose }: { card: DeliveryCard; courier?: boolean; onClose: () => void }) {
  const { t } = useTranslation('delivery');
  const f = useFormat();
  const { receiptRequired } = useSession().venue;
  // Yeniden denemede ikinci ödeme açılmasın diye kimlikler pencere boyunca aynıdır.
  const [ids] = useState(() => ({ id: newId(), billId: newId() }));
  const [counterPrint, setCounterPrint] = useStored('qa-print-receipt', true);
  const [doorPrint, setDoorPrint] = useStored('qa-delivery-receipt', false);
  const [print, setPrint] = card.type === 'takeaway' ? [counterPrint, setCounterPrint] : [doorPrint, setDoorPrint];
  const methods = useMethods().filter((m) => (m.kind === 'account' ? !courier && !!card.customerId : m.kind === 'platform' ? m.id === card.expectedMethodId : true)).sort((a, b) => Number(b.id === card.expectedMethodId) - Number(a.id === card.expectedMethodId));
  const run = useCommand((methodId: string | null) => api.post(`/deliveries/${card.id}/deliver`, { receipt: !courier && print, ...(methodId ? { payment: { ...ids, methodId, amount: card.remaining } } : {}) }), {
    refresh: [...refresh, ['cash'], ['bills']],
    onDone: (_, methodId) => {
      const undo = methodId ? {} : { action: { label: t('common:undo'), run: () => void api.post(`/deliveries/${card.id}/move`, { status: card.status }).catch(showError) } };
      toast(t('moved.delivered', { n: card.number }), undo);
      onClose();
    },
  });
  return (
    <Modal open size="sm" onClose={onClose} title={t('deliver.title', { n: card.number })} subtitle={card.customerName || card.phone || undefined}>
      <p className="text-muted">{t('deliver.collect')}</p>
      <p className="num mb-5 text-[44px] leading-tight font-bold">{f.money(card.remaining)}</p>
      <div className="grid grid-cols-2 gap-2">
        {methods.map((m, i) => <Button key={m.id} size="lg" tone={i ? 'plain' : 'primary'} icon={METHOD_ICON[m.kind]} disabled={run.isPending} busy={run.isPending && run.variables === m.id} className="min-w-0 px-3!" onClick={() => run.mutate(m.id)}><span className="min-w-0 text-left leading-tight text-balance whitespace-normal">{m.name}</span></Button>)}
      </div>
      {receiptRequired ? <p className="mt-4 text-pretty text-muted">{t(courier ? 'deliver.receiptAtCounter' : 'pos:receiptAlways')}</p> : courier ? null : <div className="mt-4"><Switch label={t('deliver.receipt')} checked={print} onChange={setPrint} /></div>}
      <Button tone="ghost" block className="mt-3" disabled={run.isPending} onClick={() => run.mutate(null)}>{t('deliver.unpaid')}</Button>
    </Modal>
  );
}
