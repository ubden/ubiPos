import type { DIET_TAGS } from '@ubipos/contracts';
import { fold } from './model.ts';
import type { T } from './i18n.ts';

type Known = (typeof DIET_TAGS)[number];
/** Ürüne elle yazılmış etiketler de tanınır: "Vejetaryen", "glutensiz", "scharf". */
const ALIAS: Record<string, Known> = {
  vegan: 'vegan', vejetaryen: 'vegetarian', vegetarian: 'vegetarian', vegetarisch: 'vegetarian', helal: 'halal', halal: 'halal', glutensiz: 'gluten_free', 'gluten-free': 'gluten_free', gluten_free: 'gluten_free', glutenfrei: 'gluten_free',
  laktozsuz: 'lactose_free', lactose_free: 'lactose_free', laktosefrei: 'lactose_free', aci: 'spicy', acili: 'spicy', spicy: 'spicy', scharf: 'spicy', yeni: 'new', new: 'new', neu: 'new',
};
export const tagKey = (tag: string): string => ALIAS[fold(tag.trim())] ?? tag.trim();
export const tagLabel = (t: T, tag: string): string => (ALIAS[tag] || Object.values(ALIAS).includes(tag as Known) ? t(`tag.${tag}`) : tag);
