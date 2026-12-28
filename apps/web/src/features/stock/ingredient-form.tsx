import type { IngredientInput, IngredientView, StockView } from '@ubipos/contracts';
import { costPerThousandOf, newId, PRICE_SCALE, stockCost, type StockUnit } from '@ubipos/core';
import clsx from 'clsx';
import { Plus } from 'lucide-react';
import { type ReactNode, useId, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { api } from '../../lib/api.ts';
import { fold } from '../../lib/catalog.ts';
import { useCommand } from '../../lib/hooks.ts';
import { toast } from '../../lib/toast.ts';
import { Button, Field, Input, inputClass, Modal, MoneyInput, Segmented } from '../../ui/index.ts';
import { refresh } from './data.ts';
import { QtyInput, useMeasure } from './measure.tsx';

const UNITS: StockUnit[] = ['g', 'ml', 'pcs'];
type Form = Required<IngredientInput>;
const formOf = (i: IngredientView | null, name: string, group: string): Form => ({
  name: i?.name ?? name, unit: i?.unit ?? 'g', group: i?.group ?? group, costPerThousand: i?.costPerThousand ?? 0, minLevel: i?.minLevel ?? 0, packName: i?.packName ?? '', packSize: i?.packSize ?? null,
});

/** `quick`: reçete veya alış yazarken açılan kısa form; yalnız ad, birim ve maliyet sorulur. */
export function IngredientForm({ stock, item, name = '', quick, onClose, onSaved }: { stock: StockView; item: IngredientView | null; name?: string; quick?: boolean; onClose: () => void; onSaved?: (i: IngredientView) => void }) {
  const { t } = useTranslation('stock');
  const [id, setId] = useState(() => item?.id ?? newId());
  const [v, setV] = useState(() => formOf(item, name, ''));
  const [onHand, setOnHand] = useState<number | null>(null);
  const [tried, setTried] = useState(false);
  const nameInput = useRef<HTMLInputElement>(null);
  const listId = useId();
  const groups = useMemo(() => [...new Set(stock.ingredients.map((i) => i.group).filter(Boolean))], [stock]);
  const set = (p: Partial<Form>) => setV((x) => ({ ...x, ...p }));
  const scale = PRICE_SCALE[v.unit];
  const unitName = t(`unit.${scale.key}`);
  const badPack = !v.packName.trim() !== !v.packSize;
  const depot = stock.warehouses.find((w) => w.isDefault);
  const save = useCommand(async (_again: boolean) => {
    const body = { ...v, name: v.name.trim(), group: v.group.trim(), packName: v.packName.trim() };
    await api.put(`/stock/ingredients/${id}`, body);
    // Eldeki miktar ilk sayım olarak yazılır; defterde nereden geldiği görünür.
    if (!item && onHand && depot) await api.post('/stock/counts', { id: newId(), warehouseId: depot.id, reason: t('form.firstCount'), lines: [{ ingredientId: id, counted: onHand }] });
    return body;
  }, { refresh, onDone: (body, again) => {
    toast(t(item ? 'saved' : 'added', { name: body.name }));
    onSaved?.({ ...body, id, levels: {}, total: onHand ?? 0, value: 0, unitFixed: false });
    if (!again) return onClose();
    setId(newId());
    setV({ ...formOf(null, '', body.group), unit: body.unit });
    setOnHand(null);
    setTried(false);
    nameInput.current?.focus();
  } });
  const submit = (again: boolean) => (v.name.trim() && !badPack ? !save.isPending && save.mutate(again) : setTried(true));
  return (
    <Modal open size="md" title={item ? item.name : t('add')} onClose={onClose}
      footer={item || quick ? <Button tone="primary" className="min-w-32" busy={save.isPending} onClick={() => submit(false)}>{t('common:save')}</Button>
        : <><Button busy={save.isPending} onClick={() => submit(false)}>{t('common:save')}</Button><Button tone="primary" className="flex-1 sm:flex-none" busy={save.isPending} onClick={() => submit(true)}>{t('form.saveNext')}</Button></>}>
      <form className="space-y-5" noValidate onSubmit={(e) => { e.preventDefault(); submit(!item && !quick); }}>
        <Field label={t('common:name')} error={tried && !v.name.trim() ? t('form.nameNeeded') : undefined}><Input ref={nameInput} autoFocus={!item} value={v.name} maxLength={120} placeholder={t('form.example')} onChange={(e) => set({ name: e.target.value })} className="font-semibold" /></Field>
        <div>
          <p className="mb-1.5 text-sm font-semibold">{t('form.unit')}</p>
          <Segmented<StockUnit> label={t('form.unit')} value={v.unit} onChange={(unit) => set({ unit, packSize: null, minLevel: 0, costPerThousand: costPerThousandOf(stockCost(scale.size, v.costPerThousand), PRICE_SCALE[unit].size) })} options={UNITS.map((u) => ({ value: u, label: t(`form.units.${u}`), disabled: !!item?.unitFixed && u !== v.unit }))} />
          {item?.unitFixed ? <p className="mt-1.5 text-sm text-pretty text-muted">{t('form.unitFixed')}</p> : null}
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t('form.cost', { unit: unitName })} hint={t('form.costHint')}><MoneyInput value={stockCost(scale.size, v.costPerThousand)} onChange={(c) => set({ costPerThousand: costPerThousandOf(c ?? 0, scale.size) })} /></Field>
          {quick ? null : <Field label={t('group')}><Input list={listId} value={v.group} maxLength={60} placeholder={t('form.groupExample')} onChange={(e) => set({ group: e.target.value })} /></Field>}
          {quick ? null : <Labelled label={t('min')} hint={t('form.minHint')}><QtyInput key={v.unit} label={t('min')} item={v} value={v.minLevel || null} onChange={(q) => set({ minLevel: q ?? 0 })} /></Labelled>}
          {quick || item || !depot ? null : <Labelled label={t('form.onHand')} hint={t('form.onHandHint', { name: depot.name })}><QtyInput key={v.unit} label={t('form.onHand')} item={v} value={onHand} onChange={setOnHand} /></Labelled>}
        </div>
        {quick ? null : (
          <fieldset>
            <legend className="text-sm font-semibold">{t('form.pack')}</legend>
            <p className="mb-2 text-sm text-pretty text-muted">{t('form.packHint')}</p>
            <div className="grid grid-cols-2 gap-3">
              <Input aria-label={t('form.packName')} placeholder={t('form.packExample')} value={v.packName} maxLength={40} onChange={(e) => set({ packName: e.target.value })} />
              <QtyInput key={v.unit} label={t('form.packSize')} item={{ unit: v.unit, packName: '', packSize: null }} value={v.packSize} onChange={(packSize) => set({ packSize: packSize || null })} />
            </div>
            {tried && badPack ? <p role="alert" className="mt-1.5 text-sm font-medium text-coral-text">{t('form.packNeeded')}</p> : null}
          </fieldset>
        )}
        <datalist id={listId}>{groups.map((g) => <option key={g} value={g} />)}</datalist>
        <button type="submit" className="sr-only" tabIndex={-1}>{t('common:save')}</button>
      </form>
    </Modal>
  );
}
/** İki parçalı girişlerin etiketi; `Field` yalnız tek girişe bağlanır. */
export const Labelled = ({ label, hint, children, className }: { label: string; hint?: string | undefined; children: ReactNode; className?: string }) => (
  <div className={className}><p className="mb-1.5 text-sm font-semibold">{label}</p>{children}{hint ? <p className="mt-1.5 text-sm text-pretty text-muted">{hint}</p> : null}</div>
);

/** Yazarak malzeme bulur; yoksa oracıkta ekler. */
export function IngredientPicker({ stock, exclude, onPick, autoFocus, cost }: { stock: StockView; exclude: ReadonlySet<string>; onPick: (i: IngredientView) => void; autoFocus?: boolean; cost?: boolean }) {
  const { t } = useTranslation('stock');
  const m = useMeasure();
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(false);
  const [at, setAt] = useState(0);
  const [adding, setAdding] = useState<string | null>(null);
  const listId = useId();
  const words = fold(q).split(/\s+/).filter(Boolean);
  const found = stock.ingredients.filter((i) => !exclude.has(i.id) && words.every((w) => fold(i.name).includes(w))).sort((a, b) => Number(fold(b.name).startsWith(words[0] ?? '')) - Number(fold(a.name).startsWith(words[0] ?? '')));
  const shown = found.slice(0, 40);
  const isNew = !!q.trim() && !stock.ingredients.some((i) => fold(i.name) === fold(q.trim()));
  const rows = shown.length + (isNew ? 1 : 0);
  const pick = (i: IngredientView) => { setQ(''); setAt(0); setOpen(false); onPick(i); };
  const choose = (n: number) => { const i = shown[n]; if (i) pick(i); else if (isNew) setAdding(q.trim()); };
  const row = (on: boolean) => clsx('flex min-h-11 w-full items-center gap-3 px-3.5 py-1.5 text-left', on ? 'bg-primary-soft' : 'hover:bg-sunk');
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: odak dışarı çıkınca liste kapanır
    <div onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false); }}>
      <span className="relative block">
        <Plus aria-hidden className="pointer-events-none absolute top-1/2 left-3.5 size-5 -translate-y-1/2 text-muted" />
        <input role="combobox" aria-expanded={open} aria-controls={listId} aria-label={t('pick')} placeholder={t('pick')} autoComplete="off" autoFocus={autoFocus} value={q} className={clsx(inputClass, 'pl-11')}
          onFocus={() => setOpen(true)} onClick={() => setOpen(true)} onChange={(e) => { setQ(e.target.value); setAt(0); setOpen(true); }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); setOpen(true); setAt((n) => Math.max(0, Math.min(rows - 1, n + (e.key === 'ArrowDown' ? 1 : -1)))); }
            else if (e.key === 'Enter') { e.preventDefault(); if (open && rows) choose(at); }
            else if (e.key === 'Escape' && open) { e.stopPropagation(); setOpen(false); }
          }} />
      </span>
      {open && (rows || !stock.ingredients.length) ? (
        <div id={listId} role="listbox" aria-label={t('tab.items')} className="mt-1.5 max-h-64 overflow-y-auto rounded-ctl border border-line-strong bg-card">
          {shown.map((i, n) => (
            <button key={i.id} type="button" role="option" aria-selected={n === at} tabIndex={-1} onClick={() => pick(i)} className={row(n === at)}>
              <span className="min-w-0 flex-1 truncate font-medium">{i.name}</span><span className="num shrink-0 text-[15px] text-muted">{cost ? (i.costPerThousand ? m.price(i.costPerThousand, i.unit) : '') : m.show(i.total, i.unit)}</span>
            </button>
          ))}
          {isNew ? <button type="button" role="option" aria-selected={at === shown.length} tabIndex={-1} onClick={() => setAdding(q.trim())} className={clsx(row(at === shown.length), 'font-semibold text-primary-text')}><Plus aria-hidden className="size-5" /><span className="min-w-0 truncate">{t('addNamed', { name: q.trim() })}</span></button> : null}
          {rows ? null : <p className="px-3.5 py-3 text-muted">{t('pickEmpty')}</p>}
        </div>
      ) : null}
      {adding !== null ? <IngredientForm stock={stock} item={null} name={adding} quick onClose={() => setAdding(null)} onSaved={pick} /> : null}
    </div>
  );
}
/** Yeni açılan malzeme listeye gelene kadar satırda adı görünsün diye birlikte tutulur. */
export function useKnown(stock: StockView): { get: (id: string) => IngredientView | undefined; remember: (i: IngredientView) => void } {
  const [extra, setExtra] = useState<IngredientView[]>([]);
  return { get: (id) => stock.ingredients.find((i) => i.id === id) ?? extra.find((i) => i.id === id), remember: (i) => setExtra((x) => [...x, i]) };
}
