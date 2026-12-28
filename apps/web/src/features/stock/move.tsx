import type { IngredientView, StockDocumentView, StockView } from '@ubipos/contracts';
import { newId } from '@ubipos/core';
import { ArrowRight, X } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { api } from '../../lib/api.ts';
import { useCommand } from '../../lib/hooks.ts';
import { toast } from '../../lib/toast.ts';
import { Button, Chip, Field, IconButton, Input, Modal, Select } from '../../ui/index.ts';
import { useLeave } from '../catalog/parts.tsx';
import { refresh } from './data.ts';
import { IngredientPicker, useKnown } from './ingredient-form.tsx';
import { QtyInput, useMeasure } from './measure.tsx';

const REASONS = ['spoiled', 'expired', 'spilled', 'burnt', 'staff'] as const;

/** Fire ve depolar arası taşıma: malzeme, miktar, kaydet. */
export function MoveDialog({ kind, stock, start, onClose }: { kind: 'waste' | 'transfer'; stock: StockView; start?: IngredientView | undefined; onClose: () => void }) {
  const { t } = useTranslation('stock');
  const m = useMeasure();
  const depots = stock.warehouses.filter((w) => !w.archived);
  const [id] = useState(newId);
  const [from, setFrom] = useState(depots[0]?.id ?? '');
  const [to, setTo] = useState(depots[1]?.id ?? '');
  const [reason, setReason] = useState('');
  const [lines, setLines] = useState<{ ingredientId: string; qty: number | null }[]>(() => (start ? [{ ingredientId: start.id, qty: null }] : []));
  const [tried, setTried] = useState(false);
  const known = useKnown(stock);
  const close = useLeave(lines.some((l) => l.qty), onClose);
  const ready = lines.length > 0 && lines.every((l) => l.qty) && (kind === 'waste' || from !== to);
  const save = useCommand(() => api.post<StockDocumentView>(kind === 'waste' ? '/stock/wastes' : '/stock/transfers', { id, warehouseId: from, ...(kind === 'transfer' ? { targetWarehouseId: to } : {}), reason: reason.trim(), lines }), {
    refresh, onDone: (d) => {
      toast(t(kind === 'waste' ? 'waste.saved' : 'transfer.saved', { n: d.number }), { action: { label: t('common:undo'), run: () => undo.mutate(d.id) } });
      onClose();
    },
  });
  const undo = useCommand((doc: string) => api.post(`/stock/documents/${doc}/reverse`, { id: newId() }), { refresh });
  const options = depots.map((w) => ({ value: w.id, label: w.name }));
  const presets = REASONS.map((r) => t(`waste.reason.${r}`));
  const enter = () => (ready ? save.mutate() : setTried(true));
  return (
    <Modal open size="md" title={t(kind === 'waste' ? 'waste.title' : 'transfer.title')} onClose={close} footer={<Button tone="primary" block size="lg" busy={save.isPending} disabled={!lines.length} onClick={enter}>{t(kind === 'waste' ? 'waste.save' : 'transfer.save')}</Button>}>
      <div className="space-y-5">
        {kind === 'transfer' ? (
          <div className="flex items-end gap-2">
            <Field label={t('transfer.from')} className="min-w-0 flex-1"><Select value={from} onChange={(x) => { if (x === to) setTo(from); setFrom(x); }} options={options} /></Field>
            <ArrowRight aria-hidden className="mb-3 size-5 shrink-0 text-muted rtl:rotate-180" />
            <Field label={t('transfer.to')} className="min-w-0 flex-1"><Select value={to} onChange={(x) => { if (x === from) setFrom(to); setTo(x); }} options={options} /></Field>
          </div>
        ) : depots.length > 1 ? <Field label={t('warehouse')}><Select value={from} onChange={setFrom} options={options} /></Field> : null}
        <div>
          {lines.length ? (
            <ul className="mb-3 divide-y divide-line border-y border-line">
              {lines.map((l) => {
                const i = known.get(l.ingredientId);
                return i ? (
                  <li key={l.ingredientId} className="flex items-center gap-2 py-2">
                    <span className="min-w-0 flex-1 font-semibold break-words">{i.name}<span className="num block text-sm font-normal text-muted">{t('has', { qty: m.show(i.levels[from] ?? 0, i.unit) })}</span></span>
                    <QtyInput autoFocus={!l.qty} prefer="small" label={t('qtyOf', { name: i.name })} item={i} value={l.qty} invalid={tried && !l.qty} onEnter={enter} onChange={(qty) => setLines((x) => x.map((y) => (y.ingredientId === l.ingredientId ? { ...y, qty } : y)))} className="w-40 shrink-0 sm:w-48" />
                    <IconButton icon={X} className="-mr-2" label={t('removeNamed', { name: i.name })} onClick={() => setLines((x) => x.filter((y) => y.ingredientId !== l.ingredientId))} />
                  </li>
                ) : null;
              })}
            </ul>
          ) : null}
          <IngredientPicker stock={stock} autoFocus={!start} exclude={new Set(lines.map((l) => l.ingredientId))} onPick={(i) => { known.remember(i); setLines((x) => [...x, { ingredientId: i.id, qty: null }]); }} />
        </div>
        {kind === 'waste' ? (
          <div>
            <p className="mb-2 text-sm font-semibold">{t('common:reason')}</p>
            <div className="mb-2 flex flex-wrap gap-2">{presets.map((text) => <Chip key={text} className="!min-h-11" on={reason === text} onClick={() => setReason(reason === text ? '' : text)}>{text}</Chip>)}</div>
            <Input aria-label={t('common:otherReason')} placeholder={t('common:otherReason')} value={presets.includes(reason) ? '' : reason} maxLength={200} onChange={(e) => setReason(e.target.value)} />
          </div>
        ) : null}
      </div>
    </Modal>
  );
}
