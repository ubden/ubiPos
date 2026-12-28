import type { GuestMenu, QrMenuSettings } from '@ubipos/contracts';

export interface Tab { d: QrMenuSettings; set: (patch: Partial<QrMenuSettings>) => void }
/** Kaydedilmemiş ayarı önizleme menüsünün üstüne yazar; sunucunun misafire yaptığının aynısıdır. */
export function overlay(m: GuestMenu, d: QrMenuSettings): GuestMenu {
  const hide = <T extends { price: number | null }>(x: T): T => (d.showPrices ? x : { ...x, price: null });
  return {
    ...m,
    config: {
      ...m.config, theme: d.theme, color: d.color, font: d.font, logo: d.logoId ?? m.config.logo, cover: d.coverId, welcome: (m.lang === m.config.mainLanguage ? '' : d.welcomeTranslations[m.lang]) || d.welcome,
      phone: d.phone || m.config.phone, instagram: d.instagram, website: d.website, showImages: d.showImages, showPrices: d.showPrices, ordering: d.ordering, calls: d.calls, billRequests: d.billRequests,
    },
    categories: d.showPrices ? m.categories : m.categories.map((c) => ({ ...c, products: c.products.map((p) => ({ ...p, portions: p.portions.map(hide) })) })),
    groups: d.showPrices ? m.groups : m.groups.map((g) => ({ ...g, options: g.options.map(hide) })),
  };
}
export const isLocalOnly = (url: string): boolean => /^(https?:\/\/)?(localhost|127\.|\[::1\]|0\.0\.0\.0)/i.test(url);
