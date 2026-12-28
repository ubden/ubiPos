import type { ProductView } from '@ubipos/contracts';
import { adjustPrice, currencyDigits } from '@ubipos/core';
import clsx from 'clsx';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { api } from '../../lib/api.ts';
import { useFormat } from '../../lib/format.ts';
import { useCommand, useStored } from '../../lib/hooks.ts';
import { toast } from '../../lib/toast.ts';
import { Button, Field, Input, Modal, Segmented, Select } from '../../ui/index.ts';
import { refresh, useCatalogPatch } from './parts.tsx';

export interface PriceItem { id: string; price: number; takeawayPrice?: number | null; deliveryPrice?: number | null }
interface Change { items: PriceItem[]; text?: string; before?: PriceItem[] }
/** Porsiyon fiyatlarını yazar; "Geri al" eski fiyatları aynen döndürür. Pencere kapansa da bildirim çıkar. */
export function usePrices() {
  const { t } = useTranslation('catalog');
  const { patch, onError } = useCatalogPatch();
  const put = useCommand(({ items }: Change) => api.put('/portions/prices', { items }), { refresh, onError, onDone: (_, { text, before }) => {
    if (text && before) toast(text, { action: { label: t('common:undo'), run: () => write({ items: before }) } });
  } });
  const write = (change: Change) => {
    const by = new Map(change.items.map((i) => [i.id, i]));
    patch((c) => ({ ...c, products: c.products.map((p) => (p.portions.some((x) => by.has(x.id)) ? { ...p, portions: p.portions.map((x) => ({ ...x, ...by.get(x.id) })) } : p)) }));
    put.mutate(change);
  };
  return { save: (items: PriceItem[], text: string, before: PriceItem[]) => write({ items, text, before }) };
}

const QUICK = [5, 10, 15, 20, 25, 30];
export function BulkPrice({ products, onClose, onDone }: { products: ProductView[]; onClose: () => void; onDone: () => void }) {
  const { t } = useTranslation('catalog');
  const f = useFormat();
  const prices = usePrices();
  const [sign, setSign] = useState<1 | -1>(1);
  const [text, setText] = useState('10');
  const unit = 10 ** currencyDigits(f.currency);
  const [round, setRound] = useStored('qa-price-round', String(unit));
  const steps = [1, unit / 10, unit / 2, unit, unit * 5, unit * 10].filter((x) => x >= 1 && Number.isInteger(x));
  const roundTo = steps.includes(Number(round)) ? Number(round) : 1;
  const percent = Number(text.trim().replace(',', '.'));
  const bp = text.trim() && percent >= 0 && percent <= (sign > 0 ? 500 : 90) ? sign * Math.round(percent * 100) : null;
  const rows = useMemo(() => products.flatMap((p) => p.portions.map((x) => {
    const calc = (v: number) => (bp === null ? v : adjustPrice(v, bp, roundTo));
    return { name: p.portions.length > 1 ? `${p.name}, ${x.name}` : p.name, old: x, next: { id: x.id, price: calc(x.price), takeawayPrice: x.takeawayPrice === null ? null : calc(x.takeawayPrice), deliveryPrice: x.deliveryPrice === null ? null : calc(x.deliveryPrice) } };
  })), [products, bp, roundTo]);
  const moved = rows.filter((r) => r.next.price !== r.old.price || r.next.takeawayPrice !== r.old.takeawayPrice || r.next.deliveryPrice !== r.old.deliveryPrice);
  const save = () => {
    prices.save(moved.map((r) => r.next), t('bulk.done', { count: moved.length }), moved.map(({ old }) => ({ id: old.id, price: old.price, takeawayPrice: old.takeawayPrice, deliveryPrice: old.deliveryPrice })));
    onDone();
  };
  return (
    <Modal open title={t('bulk.title')} subtitle={t('selected', { count: products.length })} onClose={onClose}
      footer={<Button type="submit" form="bulk-price" tone="primary" size="lg" block disabled={!moved.length}>{moved.length ? t('bulk.yes', { count: moved.length }) : t('bulk.same')}</Button>}>
      <form id="bulk-price" className="space-y-4" onSubmit={(e) => { e.preventDefault(); if (moved.length) save(); }}>
        <Segmented value={sign} onChange={setSign} label={t('bulk.title')} options={[{ value: 1, label: t('bulk.up') }, { value: -1, label: t('bulk.down') }]} />
        <div className="grid grid-cols-2 gap-3">
          <Field label={t('bulk.percent')} error={bp === null && text.trim() ? t('bulk.badPercent', { max: sign > 0 ? 500 : 90 }) : undefined}><Input autoFocus inputMode="decimal" value={text} aria-invalid={bp === null} onChange={(e) => setText(e.target.value)} onFocus={(e) => e.target.select()} className="num !text-lg font-bold" /></Field>
          <Field label={t('bulk.round')}><Select value={String(roundTo)} onChange={setRound} options={steps.map((x) => ({ value: String(x), label: x === 1 ? t('bulk.noRound') : t('bulk.roundTo', { value: f.money(x) }) }))} /></Field>
        </div>
        <div className="grid grid-cols-6 gap-1.5 sm:gap-2">{QUICK.map((n) => <button key={n} type="button" aria-pressed={percent === n} onClick={() => setText(String(n))} className={clsx('num h-11 rounded-ctl border font-semibold', percent === n ? 'border-primary bg-primary-soft text-primary-text' : 'border-line-strong hover:bg-sunk')}>{f.percent(n * 100)}</button>)}</div>
      </form>
      <ul className="mt-5 divide-y divide-line border-t border-line">
        {rows.map((r) => <li key={r.old.id} className="flex min-h-11 items-center gap-3 py-1.5"><span className="min-w-0 flex-1 truncate">{r.name}</span><span className="num text-muted">{f.plain(r.old.price)}</span><span className={clsx('num w-24 text-right text-[17px] font-bold', r.next.price > r.old.price ? 'text-green-text' : r.next.price < r.old.price ? 'text-coral-text' : 'text-muted')}>{f.plain(r.next.price)}</span></li>)}
      </ul>
    </Modal>
  );
}
