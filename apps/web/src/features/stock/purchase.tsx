import type { IngredientView, StockDocumentView, StockView } from '@ubipos/contracts';
import { costPerThousandOf, mulDiv, newId, sum } from '@ubipos/core';
import clsx from 'clsx';
import { X } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { api } from '../../lib/api.ts';
import { useFormat } from '../../lib/format.ts';
import { useCommand } from '../../lib/hooks.ts';
import { toast } from '../../lib/toast.ts';
import { Button, Field, IconButton, Input, Loading, Modal, MoneyInput, Select } from '../../ui/index.ts';
import { useLeave } from '../catalog/parts.tsx';
import { refresh, useSuppliers } from './data.ts';
import { IngredientPicker, useKnown } from './ingredient-form.tsx';
import { QtyInput, useMeasure } from './measure.tsx';

interface Line { id: string; ingredientId: string; qty: number | null; cost: number }
const NEW = '+';

export function PurchaseDialog({ stock, start, onClose }: { stock: StockView; start?: IngredientView | undefined; onClose: () => void }) {
  const { t } = useTranslation('stock');
  const f = useFormat();
  const m = useMeasure();
  const suppliers = useSuppliers().data;
  const depots = stock.warehouses.filter((w) => !w.archived);
  const [id] = useState(newId);
  const [warehouseId, setWarehouse] = useState(depots[0]?.id ?? '');
  const [supplierId, setSupplier] = useState('');
  const [newSupplier, setNewSupplier] = useState('');
  const [invoiceNo, setInvoice] = useState('');
  const line = (ingredientId: string): Line => ({ id: newId(), ingredientId, qty: null, cost: 0 });
  const [lines, setLines] = useState<Line[]>(() => (start ? [line(start.id)] : []));
  const [tried, setTried] = useState(false);
  const known = useKnown(stock);
  const set = (lid: string, p: Partial<Line>) => setLines((x) => x.map((l) => (l.id === lid ? { ...l, ...p } : l)));
  const close = useLeave(lines.some((l) => l.qty || l.cost), onClose);
  const total = sum(lines.map((l) => l.cost));
  const ready = lines.length > 0 && lines.every((l) => l.qty) && (supplierId !== NEW || !!newSupplier.trim());
  const save = useCommand(async () => {
    let supplier = supplierId || null;
    if (supplier === NEW) {
      supplier = newId();
      await api.put(`/stock/suppliers/${supplier}`, { name: newSupplier.trim() });
      setSupplier(supplier);
    }
    return api.post<StockDocumentView>('/stock/purchases', { id, supplierId: supplier, warehouseId, invoiceNo: invoiceNo.trim(), lines: lines.map(({ ingredientId, qty, cost }) => ({ ingredientId, qty, cost })) });
  }, { refresh, onDone: (d) => { toast(t('purchase.saved', { n: d.number })); onClose(); } });
  if (!suppliers) return <Modal open size="xl" title={t('purchase.title')} onClose={onClose}><Loading /></Modal>;
  return (
    <Modal open size="xl" title={t('purchase.title')} onClose={close}
      footer={<><span className="mr-auto text-muted">{t('total')} <b className="num ml-1 text-xl text-ink">{f.money(total)}</b></span><Button tone="primary" className="min-w-32" busy={save.isPending} disabled={!lines.length} onClick={() => (ready ? save.mutate() : setTried(true))}>{t('common:save')}</Button></>}>
      <div className={clsx('mb-5 grid grid-cols-2 gap-3', (depots.length > 1) !== (supplierId === NEW) && 'sm:grid-cols-3')}>
        <Field label={t('supplier')} className="col-span-2 sm:col-span-1"><Select value={supplierId} onChange={setSupplier} options={[{ value: '', label: t('purchase.noSupplier') }, ...suppliers.map((s) => ({ value: s.id, label: s.name })), ...(newSupplier && supplierId !== NEW && supplierId && !suppliers.some((s) => s.id === supplierId) ? [{ value: supplierId, label: newSupplier }] : []), { value: NEW, label: t('purchase.newSupplier') }]} /></Field>
        {supplierId === NEW ? <Field label={t('purchase.supplierName')} className="col-span-2 sm:col-span-1" error={tried && !newSupplier.trim() ? t('purchase.supplierNeeded') : undefined}><Input autoFocus value={newSupplier} maxLength={120} onChange={(e) => setNewSupplier(e.target.value)} /></Field> : null}
        <Field label={t('purchase.invoiceNo')} className={depots.length > 1 ? '' : 'max-sm:col-span-2'}><Input value={invoiceNo} maxLength={60} onChange={(e) => setInvoice(e.target.value)} /></Field>
        {depots.length > 1 ? <Field label={t('purchase.into')}><Select value={warehouseId} onChange={setWarehouse} options={depots.map((w) => ({ value: w.id, label: w.name }))} /></Field> : null}
      </div>
      {lines.length ? (
        <div className="mb-3">
          <div aria-hidden className="hidden gap-3 pb-1.5 text-sm font-semibold text-muted sm:grid sm:grid-cols-[minmax(0,1fr)_210px_150px_150px_44px]"><span>{t('ingredient')}</span><span>{t('qty')}</span><span>{t('amount')}</span><span className="text-right">{t('unitCost')}</span></div>
          <ul className="divide-y divide-line border-y border-line">
            {lines.map((l) => {
              const i = known.get(l.ingredientId);
              if (!i) return null;
              const cost = l.qty && l.cost ? costPerThousandOf(l.cost, l.qty) : null;
              const rise = cost && i.costPerThousand ? mulDiv(cost - i.costPerThousand, 10_000, i.costPerThousand) : 0;
              return (
                <li key={l.id} className="grid grid-cols-[minmax(0,1fr)_minmax(0,130px)_44px] items-center gap-x-3 gap-y-2 py-3 sm:grid-cols-[minmax(0,1fr)_210px_150px_150px_44px] sm:py-2">
                  <span className="min-w-0 font-semibold break-words max-sm:col-span-2">{i.name}{i.packSize ? <span className="block text-sm font-normal text-muted">{m.pack(i)}</span> : null}</span>
                  <IconButton icon={X} label={t('removeNamed', { name: i.name })} onClick={() => setLines((x) => x.filter((y) => y.id !== l.id))} className="sm:order-last" />
                  <QtyInput autoFocus={!l.qty} prefer="pack" label={t('qtyOf', { name: i.name })} item={i} value={l.qty} invalid={tried && !l.qty} onChange={(qty) => set(l.id, { qty })} />
                  <MoneyInput aria-label={t('amountOf', { name: i.name })} value={l.cost} onChange={(c) => set(l.id, { cost: c ?? 0 })} className="max-sm:col-span-2" />
                  <span className="num text-right text-[15px] max-sm:col-span-3 max-sm:flex max-sm:items-baseline max-sm:justify-between max-sm:text-left">
                    <span className={cost ? 'font-semibold' : 'text-muted'}>{cost ? m.price(cost, i.unit) : l.qty ? t('purchase.free') : ''}</span>
                    {cost && Math.abs(rise) >= 100 ? <span className={clsx('block text-sm', rise > 0 ? 'text-coral-text' : 'text-green-text')}>{t(rise > 0 ? 'purchase.up' : 'purchase.down', { rate: f.percent(Math.abs(rise)) })}</span> : null}
                  </span>
                </li>
              );
            })}
          </ul>
        </div>
      ) : null}
      <IngredientPicker stock={stock} cost autoFocus={!start} exclude={new Set(lines.map((l) => l.ingredientId))} onPick={(i) => { known.remember(i); setLines((x) => [...x, line(i.id)]); }} />
      <p className="mt-3 text-sm text-pretty text-muted">{t('purchase.hint')}</p>
    </Modal>
  );
}
