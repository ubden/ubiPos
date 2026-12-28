import type { OrderLineView, OrderView } from '@ubipos/contracts';
import { openQty, unitWithModifiers } from '@ubipos/core';
import { ArrowRightLeft, CircleX, Gift, Percent, Undo2 } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { api } from '../../lib/api.ts';
import { useFormat } from '../../lib/format.ts';
import { useCommand } from '../../lib/hooks.ts';
import { putOrder } from '../../lib/order-queue.ts';
import { useSettings } from '../../lib/session.ts';
import { Button, Modal, MoneyInput, ReasonModal } from '../../ui/index.ts';
import { useMoveTable } from '../floor/move.tsx';
import { TablePicker } from '../floor/pickers.tsx';
import { SheetRow } from '../floor/table-sheet.tsx';
import { Stepper } from './line-dialog.tsx';

/** Mutfağa gitmiş satır değişmez; iptal, ikram ve indirim nedeniyle kaydedilir. */
export function SentDialog({ order, line, onClose }: { order: OrderView; line: OrderLineView; onClose: () => void }) {
  const { t } = useTranslation('pos');
  const f = useFormat();
  const s = useSettings().orders;
  const max = openQty(line);
  const [qty, setQty] = useState(max);
  const [mode, setMode] = useState<'menu' | 'void' | 'comp' | 'discount' | 'move'>('menu');
  const [amount, setAmount] = useState(line.discount);
  const base = `/orders/${order.id}/lines/${line.id}`;
  const done = (o: OrderView) => {
    putOrder(o);
    onClose();
  };
  const voidLine = useCommand((reason: string) => api.post<OrderView>(`${base}/void`, { qty, reason }), { onDone: done });
  const comp = useCommand((reason: string) => api.post<OrderView>(`${base}/comp`, { qty, reason }), { onDone: done });
  const uncomp = useCommand(() => api.del<OrderView>(`${base}/comp`), { onDone: done });
  const discount = useCommand(() => api.post<OrderView>(`${base}/discount`, { amount, reason: '' }), { onDone: done });
  const move = useMoveTable(onClose);
  const pickQty = max > 1000 ? <div className="mb-5 flex items-center justify-between gap-4"><span className="font-semibold">{t('howMany')}</span><Stepper value={qty} onChange={(v) => setQty(Math.min(max, v))} /></div> : null;
  if (mode === 'void') return <ReasonModal open title={t('void.title', { name: line.name })} reasons={s.voidReasons} yes={t('void.yes')} onClose={onClose} onPick={(r) => voidLine.mutate(r)}>{pickQty}</ReasonModal>;
  if (mode === 'comp') return <ReasonModal open title={t('comp.title', { name: line.name })} reasons={s.compReasons} yes={t('comp.yes')} onClose={onClose} onPick={(r) => comp.mutate(r)}>{pickQty}</ReasonModal>;
  if (mode === 'move') return <TablePicker title={t('moveLine', { name: `${f.qty(qty)} ${line.name}` })} exclude={order.tableId ? [order.tableId] : []} onClose={onClose} onPick={([x]) => x && move(order.id, x, [{ id: line.id, qty }])} />;
  if (mode === 'discount') return <Modal open size="sm" onClose={onClose} title={t('lineDiscount')} subtitle={line.name} footer={<Button tone="primary" size="lg" block busy={discount.isPending} onClick={() => discount.mutate()}>{t('common:save')}</Button>}><MoneyInput autoFocus value={amount} onChange={(v) => setAmount(Math.min(v ?? 0, Math.round((unitWithModifiers(line) * max) / 1000)))} /></Modal>;
  return (
    <Modal open onClose={onClose} size="sm" title={`${f.qty(max)}× ${line.name}`} subtitle={[line.portionName, ...line.modifiers.map((m) => m.name), line.note].filter(Boolean).join(', ') || f.money(unitWithModifiers(line))}>
      <div className="-mx-2">
        {max > 1000 ? <div className="px-3">{pickQty}</div> : null}
        <SheetRow icon={CircleX} label={t('void.row')} onClick={() => setMode('void')} />
        {line.comped ? <SheetRow icon={Undo2} label={t('comp.undo')} onClick={() => uncomp.mutate()} /> : <SheetRow icon={Gift} label={t('comp.row')} onClick={() => setMode('comp')} />}
        {line.comped ? null : <SheetRow icon={Percent} label={t('lineDiscount')} onClick={() => setMode('discount')} />}
        <SheetRow icon={ArrowRightLeft} label={t('moveToTable')} onClick={() => setMode('move')} />
      </div>
    </Modal>
  );
}
