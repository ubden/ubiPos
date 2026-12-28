import type { OrderView } from '@ubipos/contracts';
import { percentOf } from '@ubipos/core';
import clsx from 'clsx';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { api } from '../../lib/api.ts';
import { useFormat } from '../../lib/format.ts';
import { useCommand } from '../../lib/hooks.ts';
import { putOrder } from '../../lib/order-queue.ts';
import { Button, Field, Input, Modal, MoneyInput, NumberInput, Segmented } from '../../ui/index.ts';

export function DiscountDialog({ order, onClose }: { order: OrderView; onClose: () => void }) {
  const { t } = useTranslation('pos');
  const f = useFormat();
  const d = order.discount;
  const [kind, setKind] = useState<'percent' | 'amount'>(d?.kind ?? 'percent');
  const [bp, setBp] = useState(d?.kind === 'percent' ? d.bp : 1000);
  const [amount, setAmount] = useState(d?.kind === 'amount' ? d.amount : 0);
  const [reason, setReason] = useState(order.discountReason ?? '');
  const base = order.due.total + order.due.billDiscount;
  const value = kind === 'percent' ? percentOf(base, bp) : Math.min(amount, base);
  const save = useCommand((discount: OrderView['discount']) => api.post<OrderView>(`/orders/${order.id}/discount`, { discount, reason }), { onDone: (o) => { putOrder(o); onClose(); } });
  return (
    <Modal open onClose={onClose} size="sm" title={t('discount')} footer={<>{d ? <Button size="lg" onClick={() => save.mutate(null)}>{t('removeDiscount')}</Button> : null}<Button tone="primary" size="lg" className="flex-1" disabled={value <= 0} busy={save.isPending} onClick={() => save.mutate(kind === 'percent' ? { kind, bp } : { kind, amount })}>{t('apply')}<span className="num">−{f.money(value)}</span></Button></>}>
      <Segmented label={t('discount')} value={kind} onChange={setKind} options={[{ value: 'percent', label: t('percent') }, { value: 'amount', label: t('amount') }]} className="mb-4" />
      {kind === 'percent' ? (
        <div className="mb-4 grid grid-cols-4 gap-2">
          {[500, 1000, 1500, 2000, 2500, 3000, 5000].map((x) => <button key={x} type="button" aria-pressed={x === bp} onClick={() => setBp(x)} className={clsx('num h-14 rounded-ctl text-xl font-bold', x === bp ? 'bg-primary text-white' : 'bg-sunk hover:bg-line')}>{f.percent(x)}</button>)}
          <NumberInput aria-label={t('percent')} value={bp / 100} min={1} max={100} onChange={(v) => setBp(v * 100)} className="!h-14 text-center text-xl" />
        </div>
      ) : <MoneyInput autoFocus value={amount} onChange={(v) => setAmount(v ?? 0)} className="mb-4" />}
      <Field label={t('common:reason')} hint={t('common:optional')}><Input value={reason} maxLength={200} onChange={(e) => setReason(e.target.value)} /></Field>
    </Modal>
  );
}
