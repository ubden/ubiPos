import type { CatalogView, IngredientView, RecipeItemView, RecipeOwner, RecipeView, StockView, SupplierView } from '@ubipos/contracts';
import { COUNTRIES, localDate, recipeUse, stockCost, sum, taxBreakdown, taxShares } from '@ubipos/core';
import { useQuery } from '@tanstack/react-query';
import { useMemo } from 'react';
import { api } from '../../lib/api.ts';
import { useSession } from '../../lib/session.ts';

export const stockQuery = { queryKey: ['stock', 'all'], queryFn: () => api.get<StockView>('/stock') };
export const useStock = () => useQuery(stockQuery);
export const refresh = [['stock']];
export const useSuppliers = () => useQuery({ queryKey: ['stock', 'suppliers'], queryFn: () => api.get<SupplierView[]>('/stock/suppliers') });

const NONE: RecipeItemView[] = [];
/** Bütün reçeteler tek istekle gelir: hem listede maliyet hem de "başka üründen kopyala" bunu kullanır. */
export function useRecipes() {
  const { data } = useQuery({ queryKey: ['stock', 'recipes'], queryFn: () => api.get<RecipeView[]>('/stock/recipes') });
  return useMemo(() => {
    if (!data) return undefined;
    const all = new Map(data.map((r) => [`${r.kind}:${r.ownerId}`, r.items]));
    return { of: (kind: RecipeOwner, id: string) => all.get(`${kind}:${id}`) ?? NONE, has: (kind: RecipeOwner, id: string) => all.has(`${kind}:${id}`) };
  }, [data]);
}
export type Recipes = NonNullable<ReturnType<typeof useRecipes>>;
export type Ingredients = ReadonlyMap<string, IngredientView>;
export const useIngredients = (stock: StockView | undefined): Ingredients => useMemo(() => new Map(stock?.ingredients.map((i) => [i.id, i])), [stock]);

/** Bir porsiyonun malzeme maliyeti, kayıplarıyla. */
export const recipeCost = (items: readonly Pick<RecipeItemView, 'ingredientId' | 'qty' | 'wasteBp'>[], known: Ingredients, factor = 1000): number =>
  sum(items.map((i) => stockCost(recipeUse(i.qty, i.wasteBp, 1000, factor), known.get(i.ingredientId)?.costPerThousand ?? 0)));

type Taxed = Pick<CatalogView['products'][number], 'taxClass' | 'taxSplit'>;
/** Vergi işletmenin kazancı değildir; kâr vergisiz fiyattan hesaplanır. */
export function useNetPrice(): (price: number, p: Taxed) => number {
  const { venue } = useSession();
  return useMemo(() => {
    const today = localDate(Date.now(), venue.timeZone);
    return (price, p) => sum(taxBreakdown([{ gross: price, shares: taxShares(COUNTRIES[venue.country], p.taxSplit ?? [{ taxClass: p.taxClass, shareBp: 10_000 }], today, venue.venueType) }]).map((x) => x.net));
  }, [venue]);
}
