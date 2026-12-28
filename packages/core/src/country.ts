import type { TaxShare } from './tax.ts';

export type CountryCode = 'TR' | 'DE';
export const TAX_CLASSES = ['food', 'soft_drink', 'alcohol', 'standard', 'exempt'] as const;
export type TaxClass = (typeof TAX_CLASSES)[number];
export const VENUE_TYPES = ['restaurant', 'cafe', 'bar', 'fast_food', 'bakery'] as const;
export type VenueType = (typeof VENUE_TYPES)[number];

interface RateRow {
  taxClass: TaxClass;
  rateBp: number;
  /** Geçerli olduğu ilk gün (yerel tarih). */
  from: string;
  venue?: VenueType;
}

export interface CountryProfile {
  code: CountryCode;
  currency: string;
  timeZone: string;
  language: string;
  phoneCountry: string;
  rates: readonly RateRow[];
  /** Yönetmelik gereği servis, kuver ve masa ücreti alınamaz. */
  serviceChargeAllowed: boolean;
  /** Teslimat ücreti alınabilir mi. Yemeğin yan edimi sayılır: vergisi siparişteki malların oranlarına paylaştırılır. */
  deliveryFeeAllowed: boolean;
  /** Yaygın paket platformları; elle girilen siparişte tek dokunuşla seçilir. */
  deliveryPlatforms: readonly string[];
  /** Mutfak fişine fiyat yazılamaz. */
  kitchenSlipPrices: boolean;
  /** Hesap kapanmadan parça parça tahsilat yapılabilir. */
  partialPayments: boolean;
  /** Mali cihaz yokken satış yalnızca eğitim amaçlıdır. */
  trainingWithoutFiscal: boolean;
  /** Her satışta fiş verilmesi zorunludur. */
  receiptMandatory: boolean;
  fiscalAdapters: readonly string[];
  /** Yazarkasa satışı kendisi yapar (önce cihaz); TSE yapılmış satışı imzalar. */
  fiscalKind: 'register' | 'tse';
  /** Üreticisiyle sözleşme gerektiren, henüz desteklenmeyen cihazlar; ayarda seçilemez görünür. */
  fiscalVendors: readonly string[];
  /** Vergi denetimi için zorunlu kasa verisi biçimi. */
  auditExport: 'dsfinvk' | null;
  cashDenominations: readonly number[];
}

export const COUNTRIES: Record<CountryCode, CountryProfile> = {
  TR: {
    code: 'TR', currency: 'TRY', timeZone: 'Europe/Istanbul', language: 'tr', phoneCountry: 'TR',
    rates: [
      { taxClass: 'food', rateBp: 1000, from: '2023-07-10' },
      { taxClass: 'soft_drink', rateBp: 1000, from: '2023-07-10' },
      { taxClass: 'food', rateBp: 2000, from: '2023-07-10', venue: 'bar' },
      { taxClass: 'soft_drink', rateBp: 2000, from: '2023-07-10', venue: 'bar' },
      { taxClass: 'alcohol', rateBp: 2000, from: '2023-07-10' },
      { taxClass: 'standard', rateBp: 2000, from: '2023-07-10' },
      { taxClass: 'exempt', rateBp: 0, from: '2000-01-01' },
    ],
    serviceChargeAllowed: false,
    deliveryFeeAllowed: true,
    deliveryPlatforms: ['Yemeksepeti', 'Getir', 'Trendyol Go'],
    kitchenSlipPrices: false,
    partialPayments: true,
    trainingWithoutFiscal: false,
    receiptMandatory: true,
    fiscalAdapters: ['none', 'simulator', 'tr-hugin'],
    fiscalKind: 'register',
    fiscalVendors: ['Pavo', 'Token (Beko)', 'Ingenico'],
    auditExport: null,
    cashDenominations: [20000, 10000, 5000, 2000, 1000, 500, 100, 50, 25, 10, 5],
  },
  DE: {
    code: 'DE', currency: 'EUR', timeZone: 'Europe/Berlin', language: 'de', phoneCountry: 'DE',
    rates: [
      { taxClass: 'food', rateBp: 1900, from: '2024-01-01' },
      { taxClass: 'food', rateBp: 700, from: '2026-01-01' },
      { taxClass: 'soft_drink', rateBp: 1900, from: '2007-01-01' },
      { taxClass: 'alcohol', rateBp: 1900, from: '2007-01-01' },
      { taxClass: 'standard', rateBp: 1900, from: '2007-01-01' },
      { taxClass: 'exempt', rateBp: 0, from: '2000-01-01' },
    ],
    serviceChargeAllowed: false,
    deliveryFeeAllowed: true,
    deliveryPlatforms: ['Lieferando', 'Uber Eats', 'Wolt'],
    kitchenSlipPrices: false,
    partialPayments: false,
    trainingWithoutFiscal: true,
    receiptMandatory: true,
    fiscalAdapters: ['none', 'simulator', 'de-fiskaly', 'de-epson'],
    fiscalKind: 'tse',
    fiscalVendors: [],
    auditExport: 'dsfinvk',
    cashDenominations: [20000, 10000, 5000, 2000, 1000, 500, 200, 100, 50, 20, 10, 5, 2, 1],
  },
};

export function taxRateBp(profile: CountryProfile, taxClass: TaxClass, date: string, venue?: VenueType): number {
  let best: RateRow | undefined;
  for (const r of profile.rates) {
    if (r.taxClass !== taxClass || r.from > date) continue;
    if (r.venue && r.venue !== venue) continue;
    const better = !best || (!!r.venue && !best.venue) || (!!r.venue === !!best.venue && r.from > best.from);
    if (better) best = r;
  }
  if (!best) throw new RangeError(`no tax rate for ${profile.code}/${taxClass} on ${date}`);
  return best.rateBp;
}

/** Menü (kombinasyon) ürünlerinde yemek/içecek payı. */
export interface ClassShare {
  taxClass: TaxClass;
  shareBp: number;
}

export function taxShares(profile: CountryProfile, classes: readonly ClassShare[], date: string, venue?: VenueType): TaxShare[] {
  const byRate = new Map<number, number>();
  for (const c of classes) {
    const rate = taxRateBp(profile, c.taxClass, date, venue);
    byRate.set(rate, (byRate.get(rate) ?? 0) + c.shareBp);
  }
  return [...byRate].map(([rateBp, shareBp]) => ({ rateBp, shareBp }));
}

