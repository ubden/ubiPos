import type { CatalogView, IngredientView, PortionView, ProductView, RecipeItemView, StockView } from '@ubipos/contracts';
import { marginBp, newId, recipeUse, stockCost } from '@ubipos/core';
import clsx from 'clsx';
import { ClipboardCopy, NotebookPen, X } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { api } from '../../lib/api.ts';
import { fold, useCatalog } from '../../lib/catalog.ts';
import { useFormat } from '../../lib/format.ts';
import { useCommand } from '../../lib/hooks.ts';
import { toast } from '../../lib/toast.ts';
import { Button, Empty, IconButton, Loading, Modal, NumberInput, SearchInput } from '../../ui/index.ts';
import { changed, useLeave } from '../catalog/parts.tsx';
import { type Ingredients, recipeCost, type Recipes, refresh, useIngredients, useNetPrice, useRecipes, useStock } from './data.ts';
import { IngredientPicker, useKnown } from './ingredient-form.tsx';
import { QtyInput, useMeasure } from './measure.tsx';

export type RecipeProduct = Pick<ProductView, 'name' | 'taxClass' | 'taxSplit' | 'openPrice'> & { portions: Pick<PortionView, 'id' | 'name' | 'price' | 'factor'>[] };
/** Kimin reçetesi: ürünün porsiyonları ve fiyatı kâr hesabı için gerekir; seçeneğin yalnız adı ve farkı vardır. */
export type RecipeTarget = { kind: 'product'; id: string; product: RecipeProduct } | { kind: 'modifier'; id: string; name: string; price: number };
type Draft = Omit<RecipeItemView, 'qty'> & { qty: number | null };
type Done = RecipeItemView;

/** Kâr oranı düşükse renk değişir; sınırlar yeme içme işinde olağan malzeme payına göredir. */
const marginTone = (bp: number) => (bp < 5000 ? 'text-coral-text' : bp < 6500 ? 'text-amber-text' : 'text-green-text');
export function Margin({ net, cost }: { net: number; cost: number }) {
  const f = useFormat();
  const bp = marginBp(net, cost);
  return bp === null ? null : <span className={clsx('num font-bold', marginTone(bp))}>{f.percent(bp)}</span>;
}

/** Porsiyon başına maliyet, fiyat ve kâr; yazarken anında değişir. */
export function CostTable({ product, items, known }: { product: RecipeProduct; items: readonly Done[]; known: Ingredients }) {
  const { t } = useTranslation('stock');
  const f = useFormat();
  const net = useNetPrice();
  const missing = items.flatMap((i) => { const x = known.get(i.ingredientId); return x && !x.costPerThousand ? [x.name] : []; });
  return (
    <div>
      <table className="w-full text-[15px] [&_td]:border-t [&_td]:border-line [&_td]:py-2 [&_th]:pb-1.5 [&_th]:text-sm [&_th]:font-semibold [&_th]:text-muted">
        <thead><tr><th scope="col" className="text-left">{t('recipe.portion')}</th><th scope="col" className="text-right">{t('unitCost')}</th><th scope="col" className="text-right">{t('recipe.price')}</th><th scope="col" className="text-right">{t('recipe.profit')}</th></tr></thead>
        <tbody>{product.portions.map((p) => {
          const cost = recipeCost(items, known, p.factor);
          const price = net(p.price, product);
          return (
            <tr key={p.id}>
              <td className="pr-2 break-words">{p.name === '1' ? t('recipe.one') : p.name}</td><td className="num text-right font-semibold">{f.money(cost)}</td><td className="num text-right text-muted">{product.openPrice ? '–' : f.money(p.price)}</td>
              <td className="num text-right">{product.openPrice || !price ? '–' : <><span className="mr-2 max-sm:hidden">{f.money(price - cost)}</span><Margin net={price} cost={cost} /></>}</td>
            </tr>
          );
        })}</tbody>
      </table>
      <p className="mt-1.5 text-sm text-pretty text-muted">{t('recipe.profitHint')}</p>
      {missing.length ? <p className="mt-1.5 text-sm font-medium text-pretty text-amber-text">{t('recipe.noCost', { names: missing.join(', ') })}</p> : null}
    </div>
  );
}

export function RecipeDialog({ target, onClose }: { target: RecipeTarget; onClose: () => void }) {
  const stock = useStock().data;
  const recipes = useRecipes();
  const name = target.kind === 'product' ? target.product.name : target.name;
  if (!stock || !recipes) return <Modal open side title={name} onClose={onClose}><Loading /></Modal>;
  return <Editor target={target} name={name} stock={stock} recipes={recipes} onClose={onClose} />;
}
function Editor({ target, name, stock, recipes, onClose }: { target: RecipeTarget; name: string; stock: StockView; recipes: Recipes; onClose: () => void }) {
  const { t } = useTranslation('stock');
  const f = useFormat();
  const m = useMeasure();
  const [start] = useState<Draft[]>(() => recipes.of(target.kind, target.id));
  const [items, setItems] = useState(start);
  const [tried, setTried] = useState(false);
  const [copying, setCopying] = useState(false);
  const extra = useKnown(stock);
  const listed = useIngredients(stock);
  const known: Ingredients = new Map([...listed, ...items.flatMap((i): [string, IngredientView][] => { const x = listed.has(i.ingredientId) ? undefined : extra.get(i.ingredientId); return x ? [[x.id, x]] : []; })]);
  const close = useLeave(changed(start, items), onClose);
  const done = items.filter((i): i is Done => !!i.qty);
  const set = (id: string, p: Partial<Draft>) => setItems((x) => x.map((i) => (i.id === id ? { ...i, ...p } : i)));
  const save = useCommand(() => api.put(`/stock/recipes/${target.kind}/${target.id}`, { items }), { refresh, onDone: () => { toast(t('recipe.saved', { name })); onClose(); } });
  const copy = (from: RecipeItemView[]) => {
    setItems((x) => [...x, ...from.filter((i) => !x.some((y) => y.ingredientId === i.ingredientId)).map((i) => ({ ...i, id: newId() }))]);
    setCopying(false);
  };
  return (
    <Modal open side title={name} subtitle={t('recipe.title')} onClose={close}
      footer={<><Button icon={ClipboardCopy} className="mr-auto" onClick={() => setCopying(true)}>{t('recipe.copy')}</Button><Button tone="primary" className="min-w-32" busy={save.isPending} onClick={() => (done.length === items.length ? save.mutate() : setTried(true))}>{t('common:save')}</Button></>}>
      <p className="mb-3 text-[15px] text-pretty text-muted">{t(target.kind === 'product' ? 'recipe.hint' : 'recipe.hintOption')}</p>
      {items.length ? (
        <ul className="mb-3 divide-y divide-line border-y border-line">
          {items.map((i) => {
            const x = known.get(i.ingredientId);
            if (!x) return null;
            const use = recipeUse(i.qty ?? 0, i.wasteBp);
            return (
              <li key={i.id} className="py-3">
                <div className="flex items-center gap-2"><span className="min-w-0 flex-1 font-semibold break-words">{x.name}</span><span className="num shrink-0 text-[15px]">{f.money(stockCost(use, x.costPerThousand))}</span><IconButton icon={X} label={t('removeNamed', { name: x.name })} className="-mr-2" onClick={() => setItems((y) => y.filter((z) => z.id !== i.id))} /></div>
                <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                  <QtyInput autoFocus={i.qty === null} prefer="small" label={t('qtyOf', { name: x.name })} item={{ ...x, packSize: null }} value={i.qty} invalid={tried && !i.qty} onChange={(qty) => set(i.id, { qty })} className="w-44" />
                  <span className="flex items-center gap-2 text-[15px] text-muted"><span aria-hidden>{t('recipe.waste')}</span><span className="relative w-20"><NumberInput aria-label={t('recipe.wasteOf', { name: x.name })} value={Math.round(i.wasteBp / 100)} max={90} onChange={(n) => set(i.id, { wasteBp: n * 100 })} className="!pr-7 text-right text-ink" /><span aria-hidden className="absolute inset-y-0 right-2.5 grid place-items-center">%</span></span></span>
                  {i.wasteBp && i.qty ? <span className="num text-sm text-muted">{t('recipe.takes', { qty: m.show(use, x.unit) })}</span> : null}
                </div>
              </li>
            );
          })}
        </ul>
      ) : null}
      <IngredientPicker stock={stock} cost autoFocus={!items.length} exclude={new Set(items.map((i) => i.ingredientId))} onPick={(i) => { extra.remember(i); setItems((x) => [...x, { id: newId(), ingredientId: i.id, qty: null, wasteBp: 0 }]); }} />
      {done.length ? (
        <div className="mt-6">
          {target.kind === 'product' ? <CostTable product={target.product} items={done} known={known} /> : (
            <dl className="border-t border-line text-[15px]"><Row label={t('unitCost')} value={f.money(recipeCost(done, known))} strong /><Row label={t('recipe.extra')} value={f.money(target.price)} /></dl>
          )}
        </div>
      ) : null}
      {copying ? <CopyFrom recipes={recipes} known={known} skip={target.id} onPick={copy} onClose={() => setCopying(false)} /> : null}
    </Modal>
  );
}
const Row = ({ label, value, strong }: { label: string; value: string; strong?: boolean }) => <div className="flex items-baseline justify-between gap-4 border-b border-line py-2"><dt className="text-muted">{label}</dt><dd className={clsx('num', strong && 'font-bold')}>{value}</dd></div>;

function CopyFrom({ recipes, known, skip, onPick, onClose }: { recipes: Recipes; known: Ingredients; skip: string; onPick: (items: RecipeItemView[]) => void; onClose: () => void }) {
  const { t } = useTranslation('stock');
  const catalog = useCatalog();
  const [q, setQ] = useState('');
  const list = catalog?.products.filter((p) => p.id !== skip && recipes.has('product', p.id) && fold(p.name).includes(fold(q.trim()))) ?? [];
  return (
    <Modal open size="sm" title={t('recipe.copy')} onClose={onClose}>
      <SearchInput autoFocus value={q} onChange={setQ} placeholder={t('catalog:search')} className="mb-3" />
      {list.length ? <ul className="-mx-2">{list.map((p) => {
        const items = recipes.of('product', p.id);
        return <li key={p.id}><button type="button" onClick={() => onPick(items)} className="flex min-h-13 w-full flex-col justify-center rounded-ctl px-3 py-1.5 text-left hover:bg-sunk"><span className="font-semibold">{p.name}</span><span className="line-clamp-1 text-sm text-muted">{ingredientNames(items, known)}</span></button></li>;
      })}</ul> : <Empty icon={NotebookPen} title={t(q ? 'notFound' : 'recipe.none', { q })} />}
    </Modal>
  );
}
export const ingredientNames = (items: readonly Pick<RecipeItemView, 'ingredientId'>[], known: Ingredients): string => items.flatMap((i) => known.get(i.ingredientId)?.name ?? []).join(', ');

/** Ürün düzenleme ekranındaki bölümün içi: kısa liste, maliyet ve düzenleme düğmesi. */
export function RecipePart({ id, product }: { id: string; product: RecipeProduct }) {
  const { t } = useTranslation('stock');
  const m = useMeasure();
  const stock = useStock().data;
  const recipes = useRecipes();
  const known = useIngredients(stock);
  const [open, setOpen] = useState(false);
  if (!stock || !recipes) return <Loading />;
  const items = recipes.of('product', id);
  return (
    <>
      {items.length ? <ul className="divide-y divide-line">{items.map((i) => { const x = known.get(i.ingredientId); return x ? <li key={i.id} className="flex justify-between gap-3 py-2"><span className="min-w-0 break-words">{x.name}</span><span className="num shrink-0 text-muted">{m.show(i.qty, x.unit)}</span></li> : null; })}</ul> : <p className="text-[15px] text-pretty text-muted">{t('recipe.emptyHint')}</p>}
      {items.length ? <CostTable product={product} items={items} known={known} /> : null}
      <Button icon={NotebookPen} tone="soft" onClick={() => setOpen(true)}>{t(items.length ? 'recipe.edit' : 'recipe.write')}</Button>
      {open ? <RecipeDialog target={{ kind: 'product', id, product }} onClose={() => setOpen(false)} /> : null}
    </>
  );
}
/** Kapalı bölümün özeti: maliyet ve kâr oranı. */
export function RecipeSum({ id, product }: { id: string; product: RecipeProduct }) {
  const { t } = useTranslation('stock');
  const f = useFormat();
  const recipes = useRecipes();
  const known = useIngredients(useStock().data);
  const net = useNetPrice();
  const items = recipes?.of('product', id);
  if (!items) return null;
  if (!items.length) return t('recipe.no');
  const p = product.portions.find((x) => (x as PortionView).isDefault) ?? product.portions[0];
  if (!p) return null;
  const cost = recipeCost(items, known, p.factor);
  return <><span className="num">{f.money(cost)}</span>{product.openPrice ? null : <>, <Margin net={net(p.price, product)} cost={cost} /></>}</>;
}
/** Seçenek grubunun kayıtlı seçenekleri ve reçeteleri. */
export function OptionRecipes({ options }: { options: CatalogView['modifierGroups'][number]['modifiers'] }) {
  const { t } = useTranslation('stock');
  const recipes = useRecipes();
  const known = useIngredients(useStock().data);
  const [open, setOpen] = useState<string | null>(null);
  const target = options.find((o) => o.id === open);
  if (!recipes) return <Loading />;
  return (
    <>
      <p className="text-[15px] text-pretty text-muted">{t('recipe.hintOption')}</p>
      <ul className="divide-y divide-line">{options.map((o) => <li key={o.id} className="flex min-h-13 items-center gap-3 py-1"><span className="min-w-0 flex-1"><span className="block truncate font-medium">{o.name}</span><span className="block truncate text-sm text-muted">{ingredientNames(recipes.of('modifier', o.id), known) || t('recipe.no')}</span></span><Button icon={NotebookPen} tone="soft" aria-label={t('recipe.editOf', { name: o.name })} onClick={() => setOpen(o.id)}>{t('recipe.title')}</Button></li>)}</ul>
      {target ? <RecipeDialog target={{ kind: 'modifier', id: target.id, name: target.name, price: target.price }} onClose={() => setOpen(null)} /> : null}
    </>
  );
}
