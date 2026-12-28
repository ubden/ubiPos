import type { StockView } from '@ubipos/contracts';
import { ChevronRight, NotebookPen, SearchX } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { defaultPortion, fold, useCatalog } from '../../lib/catalog.ts';
import { useFormat } from '../../lib/format.ts';
import { Chip, Empty, Loading, Page, SearchInput, Segmented } from '../../ui/index.ts';
import { recipeCost, useIngredients, useNetPrice, useRecipes } from './data.ts';
import { ingredientNames, Margin, RecipeDialog, type RecipeTarget } from './recipe.tsx';

interface Entry { target: RecipeTarget; group: string; name: string; cost: number | null; net: number | null; price: number; names: string }
export function RecipesTab({ stock }: { stock: StockView }) {
  const { t } = useTranslation('stock');
  const f = useFormat();
  const catalog = useCatalog();
  const recipes = useRecipes();
  const known = useIngredients(stock);
  const net = useNetPrice();
  const [kind, setKind] = useState<'product' | 'modifier'>('product');
  const [missing, setMissing] = useState(false);
  const [q, setQ] = useState('');
  const [open, setOpen] = useState<RecipeTarget | null>(null);
  const all = useMemo((): Entry[] => {
    if (!catalog || !recipes) return [];
    if (kind === 'modifier') {
      return catalog.modifierGroups.flatMap((g) => g.modifiers.map((o): Entry => {
        const items = recipes.of('modifier', o.id);
        return { target: { kind: 'modifier', id: o.id, name: o.name, price: o.price }, group: g.name, name: o.name, cost: items.length ? recipeCost(items, known) : null, net: null, price: o.price, names: ingredientNames(items, known) };
      }));
    }
    return catalog.categories.flatMap((c) => catalog.products.filter((p) => p.categoryId === c.id).map((p): Entry => {
      const items = recipes.of('product', p.id);
      const portion = defaultPortion(p);
      return { target: { kind: 'product', id: p.id, product: p }, group: c.name, name: p.name, cost: items.length ? recipeCost(items, known, portion.factor) : null, net: p.openPrice ? null : net(portion.price, p), price: portion.price, names: ingredientNames(items, known) };
    }));
  }, [catalog, recipes, kind, known, net]);
  if (!catalog || !recipes) return <Loading />;
  const without = all.filter((e) => e.cost === null).length;
  const words = fold(q).split(/\s+/).filter(Boolean);
  const list = all.filter((e) => (!missing || e.cost === null) && words.every((w) => fold(`${e.name} ${e.names}`).includes(w)));
  const groups = [...Map.groupBy(list, (e) => e.group)];
  return (
    <Page className="pt-4">
      <div className="mx-auto max-w-4xl">
        <div className="mb-4 flex flex-wrap items-center gap-2">
          <Segmented label={t('tab.recipes')} value={kind} onChange={setKind} options={[{ value: 'product', label: t('recipe.products') }, { value: 'modifier', label: t('recipe.options') }]} className="max-sm:w-full" />
          <SearchInput value={q} onChange={setQ} placeholder={t('recipe.search')} className="min-w-0 flex-1 basis-52" />
          {without ? <Chip className="!min-h-11" on={missing} onClick={() => setMissing(!missing)}>{t('recipe.without', { count: without })}</Chip> : null}
        </div>
        {groups.map(([group, entries]) => (
          <section key={group} className="mb-5">
            <h2 className="mb-1.5 font-bold">{group}</h2>
            <ul className="divide-y divide-line overflow-hidden rounded-card border border-line bg-card">
              {entries.map((e) => (
                <li key={e.target.id}>
                  <button type="button" onClick={() => setOpen(e.target)} className="flex min-h-15 w-full items-center gap-3 px-4 py-2 text-left hover:bg-sunk">
                    <span className="min-w-0 flex-1"><span className="block truncate font-semibold">{e.name}</span><span className="block truncate text-[15px] text-muted">{e.names || t('recipe.no')}</span></span>
                    {e.cost === null ? null : <span className="num shrink-0 text-right"><span className="block font-semibold">{f.money(e.cost)}</span>{e.net ? <span className="block text-[15px]"><Margin net={e.net} cost={e.cost} /></span> : null}</span>}
                    <ChevronRight aria-hidden className="size-5 shrink-0 text-muted rtl:rotate-180" />
                  </button>
                </li>
              ))}
            </ul>
          </section>
        ))}
        {list.length ? null : q ? <Empty icon={SearchX} title={t('notFound', { q })} /> : <Empty icon={NotebookPen} title={t(kind === 'product' ? 'recipe.noProducts' : 'recipe.noOptions')} />}
      </div>
      {open ? <RecipeDialog key={open.id} target={open} onClose={() => setOpen(null)} /> : null}
    </Page>
  );
}
