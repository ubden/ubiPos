import { createHash } from 'node:crypto';
import { networkInterfaces } from 'node:os';
import { brotliCompressSync, constants, gzipSync } from 'node:zlib';
import { type CategoryView, type GuestConfig, type GuestMenu, type GuestProduct, type ProductView, type QrMenuSettings, type Translations, zQrMenu } from '@ubipos/contracts';
import { localParts, priceFor, promoPrice } from '@ubipos/core';
import { languageOf } from '@ubipos/i18n';
import { type App, countryOf } from '../../kernel/app.ts';
import { catalogView } from '../catalog/routes.ts';

/** Kayıtlı ayar eski sürümden kalmış olabilir; eksik alanlar varsayılanla tamamlanır. */
export function qrMenu(app: App): QrMenuSettings {
  const p = zQrMenu.safeParse(app.settings.get('qrMenu'));
  return p.success ? p.data : zQrMenu.parse({});
}

/** Gece yarısını aşan aralık da geçerlidir: 22:00-02:00. */
export function openAt(c: Pick<CategoryView, 'fromMin' | 'toMin'>, minute: number): boolean {
  if (c.fromMin === null || c.toMin === null || c.fromMin === c.toMin) return true;
  return c.fromMin < c.toMin ? minute >= c.fromMin && minute < c.toMin : minute >= c.fromMin || minute < c.toMin;
}
export function minuteOf(app: App, at = Date.now()): number {
  const p = localParts(at, countryOf(app).timeZone);
  return p.hour * 60 + p.minute;
}

type Named = { name: string; description?: string; translations: Translations };
const nameIn = (x: Named, lang: string) => x.translations[lang]?.name?.trim() || x.name;
const descriptionIn = (x: Named, lang: string) => x.translations[lang]?.description?.trim() || x.description || '';

export function guestConfig(app: App, s: QrMenuSettings, lang: string): GuestConfig {
  const venue = app.settings.get('venue');
  return {
    name: venue.name, currency: countryOf(app).currency, mainLanguage: languageOf(venue.language).code,
    theme: s.theme, color: s.color, font: s.font, logo: s.logoId ?? venue.logoId, cover: s.coverId,
    welcome: s.welcomeTranslations[lang]?.trim() || s.welcome, phone: s.phone || venue.phone, instagram: s.instagram, website: s.website, address: venue.address,
    showImages: s.showImages, showPrices: s.showPrices, ordering: s.ordering, calls: s.calls, billRequests: s.billRequests,
  };
}
const onQr = (p: ProductView, c: CategoryView | undefined): boolean => p.showOnQr && !!c?.showOnQr;

export function buildMenu(app: App, lang: string, s: QrMenuSettings, minute: number): GuestMenu {
  const cat = catalogView(app);
  const used = new Set<string>();
  const portion = (p: ProductView, x: ProductView['portions'][number], bp: number) => {
    const list = s.showPrices && !(p.openPrice && x.price === 0) ? priceFor(x, 'dine_in') : null;
    const off = list !== null && bp > 0 && !p.openPrice;
    return { id: x.id, name: x.name, price: off ? promoPrice(list, bp) : list, listPrice: off ? list : null, isDefault: x.isDefault };
  };
  const product = (p: ProductView, bp: number): GuestProduct => {
    const groups = p.modifierGroupIds.filter((id) => cat.modifierGroups.some((g) => g.id === id));
    for (const g of groups) used.add(g);
    return {
      id: p.id, name: nameIn(p, lang), description: descriptionIn(p, lang), image: s.showImages ? p.imageId : null, soldOut: p.soldOut, featured: p.featured, allergens: p.allergens, tags: p.tags, calories: p.calories,
      portions: p.portions.map((x) => portion(p, x, bp)), groups, orderable: !p.openPrice,
    };
  };
  const categories = cat.categories.filter((c) => c.showOnQr && openAt(c, minute))
    .map((c) => {
      const bp = app.rules.discountFor(c.id, Date.now());
      return { id: c.id, name: nameIn(c, lang), image: s.showImages ? c.imageId : null, products: cat.products.filter((p) => p.categoryId === c.id && p.showOnQr && p.portions.length).map((p) => product(p, bp)) };
    }).filter((c) => c.products.length);
  return {
    lang, config: guestConfig(app, s, lang), categories,
    groups: cat.modifierGroups.filter((g) => used.has(g.id)).map((g) => ({
      id: g.id, name: nameIn(g, lang), min: g.min, max: g.max, options: g.modifiers.map((m) => ({ id: m.id, name: nameIn(m, lang), price: s.showPrices ? m.price : null, isDefault: m.isDefault })),
    })),
  };
}

export interface PackedMenu { etag: string; json: Buffer; gzip: Buffer; br: Buffer }
/** Menü yanıtı hazır ve sıkıştırılmış tutulur; menü, ayar veya saat aralığı değişince yeniden üretilir. */
export class MenuCache {
  readonly #app: App;
  #packed = new Map<string, PackedMenu>();
  #hours: Pick<CategoryView, 'id' | 'fromMin' | 'toMin'>[] | null = null;
  #categories: string[] = [];
  #sellable: Map<string, { p: ProductView; c: CategoryView | undefined }> | null = null;
  #files: Set<string> | null = null;
  #off: () => void;

  constructor(app: App) {
    this.#app = app;
    this.#off = app.bus.on((events) => {
      if (events.some((e) => e.topic === 'catalog' || e.topic === 'settings')) this.clear();
    });
  }
  close(): void {
    this.#off();
  }
  clear(): void {
    this.#packed.clear();
    this.#hours = null;
    this.#sellable = null;
    this.#files = null;
  }
  #load(): void {
    if (this.#hours) return;
    const cat = catalogView(this.#app);
    const s = qrMenu(this.#app);
    this.#categories = cat.categories.filter((c) => c.showOnQr).map((c) => c.id);
    this.#hours = cat.categories.filter((c) => c.showOnQr && c.fromMin !== null && c.toMin !== null).map(({ id, fromMin, toMin }) => ({ id, fromMin, toMin }));
    this.#sellable = new Map(cat.products.map((p) => [p.id, { p, c: cat.categories.find((c) => c.id === p.categoryId) }]));
    this.#files = new Set([
      s.logoId ?? this.#app.settings.get('venue').logoId, s.coverId,
      ...(s.showImages ? [...cat.categories.filter((c) => c.showOnQr).map((c) => c.imageId), ...[...this.#sellable.values()].filter(({ p, c }) => onQr(p, c)).map(({ p }) => p.imageId)] : []),
    ].filter((x) => x !== null));
  }
  get(lang: string): PackedMenu {
    this.#load();
    const minute = minuteOf(this.#app);
    const key = `${lang}|${(this.#hours ?? []).filter((c) => openAt(c, minute)).map((c) => c.id).join()}|${this.#categories.map((c) => this.#app.rules.discountFor(c, Date.now())).join()}`;
    let hit = this.#packed.get(key);
    if (!hit) {
      const json = Buffer.from(JSON.stringify(buildMenu(this.#app, lang, qrMenu(this.#app), minute)));
      hit = { json, etag: `"${createHash('sha256').update(json).digest('base64url').slice(0, 20)}"`, gzip: gzipSync(json, { level: 9 }), br: brotliCompressSync(json, { params: { [constants.BROTLI_PARAM_QUALITY]: 9 } }) };
      this.#packed.set(key, hit);
    }
    return hit;
  }
  /** Misafir kapısından yalnız menüde görünen görseller verilir. */
  isPublicFile(id: string): boolean {
    this.#load();
    return this.#files?.has(id) ?? false;
  }
  /** Bu ürün şu an telefondan sipariş edilebilir mi? */
  product(id: string): { p: ProductView; state: 'ok' | 'sold_out' | 'gone' } | null {
    this.#load();
    const x = this.#sellable?.get(id);
    if (!x) return null;
    const visible = onQr(x.p, x.c) && !x.p.openPrice && !!x.c && openAt(x.c, minuteOf(this.#app));
    return { p: x.p, state: !visible ? 'gone' : x.p.soldOut ? 'sold_out' : 'ok' };
  }
}

const VIRTUAL = /vethernet|virtualbox|vmware|docker|wsl|loopback|tailscale|zerotier|hamachi|bluetooth/i;
/** Telefonların ulaşabileceği yerel ağ adresleri; sanal ağ kartları sona kalır. */
export function lanAddresses(): { address: string; name: string }[] {
  const rank = (a: { address: string; name: string }) => (VIRTUAL.test(a.name) ? 10 : 0) + (a.address.startsWith('192.168.') ? 0 : a.address.startsWith('10.') ? 1 : 2);
  return Object.entries(networkInterfaces()).flatMap(([name, list]) => (list ?? []).filter((i) => i.family === 'IPv4' && !i.internal && !i.address.startsWith('169.254.')).map((i) => ({ address: i.address, name }))).sort((a, b) => rank(a) - rank(b));
}
export function menuAddress(app: App): string {
  const s = qrMenu(app);
  if (s.address) return s.address.replace(/\/+$/, '');
  return `http://${lanAddresses()[0]?.address ?? 'localhost'}:${app.config.guestPort}`;
}
