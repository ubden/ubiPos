import { z } from 'zod';
import { type Allergen, zColor, zId, zPrice, zText } from './common.ts';

/** Kimlikler ayarda saklanır; görünüşleri apps/menu/src/themes.ts içindedir. */
export const GUEST_THEMES = ['plain', 'roast', 'meyhane', 'grill', 'fish', 'brunch', 'patisserie', 'burger', 'trattoria', 'tasting', 'aperitivo', 'hotel'] as const;
export type GuestThemeId = (typeof GUEST_THEMES)[number];
export const GUEST_FONTS = ['figtree', 'schibsted', 'brygada', 'sofia', 'playpen', 'baloo', 'sansita', 'phudu', 'bodoni', 'cormorant', 'jost', 'garamond'] as const;
export type GuestFontId = (typeof GUEST_FONTS)[number];
/** Adı üç dilde bilinen etiketler. Ürüne başka etiket de yazılabilir; o olduğu gibi görünür. */
export const DIET_TAGS = ['vegan', 'vegetarian', 'halal', 'gluten_free', 'lactose_free', 'spicy', 'new'] as const;

const zSite = z.string().trim().max(200).default('')
  .transform((v) => (v && !/^https?:\/\//i.test(v) ? `https://${v}` : v))
  .refine((v) => !v || (URL.canParse(v) && /^https?:$/.test(new URL(v).protocol)), 'url');

export const zQrMenu = z.object({
  theme: z.enum(GUEST_THEMES).default('plain'),
  /** Boşsa temanın kendi rengi. Okunurluk için ton kendiliğinden düzeltilir. */
  color: zColor.nullable().default(null),
  font: z.enum(GUEST_FONTS).nullable().default(null),
  /** Boşsa işletme logosu. */
  logoId: zId.nullable().default(null),
  coverId: zId.nullable().default(null),
  welcome: z.string().trim().max(300).default(''),
  welcomeTranslations: z.record(z.string().min(2).max(8), z.string().trim().max(300)).default({}),
  showWifi: z.boolean().default(false),
  /** Boşsa fiş ayarındaki Wi-Fi bilgisi. */
  wifiName: z.string().trim().max(60).default(''),
  wifiPassword: z.string().trim().max(60).default(''),
  phone: z.string().trim().max(40).default(''),
  instagram: z.string().trim().max(60).default('').transform((v) => v.replace(/^(https?:\/\/)?(www\.)?instagram\.com\//i, '').replace(/^@/, '').replace(/[/?].*$/, '')).refine((v) => /^[\w.]{0,30}$/.test(v), 'instagram'),
  website: zSite,
  showImages: z.boolean().default(true),
  showPrices: z.boolean().default(true),
  ordering: z.boolean().default(false),
  /** Açıksa misafir siparişi personel onayı beklemeden mutfağa gider. */
  autoSend: z.boolean().default(false),
  calls: z.boolean().default(true),
  billRequests: z.boolean().default(true),
  /** QR kodun açtığı adres. Boşsa bu bilgisayarın yerel ağ adresi. */
  address: zSite,
});
export type QrMenuSettings = z.output<typeof zQrMenu>;

export const zGuestCartLine = z.object({
  productId: zId, portionId: zId, qty: z.number().int().min(1).max(50), modifierIds: z.array(zId).max(40).default([]), note: zText.max(200).default(''),
});
export type GuestCartLine = z.infer<typeof zGuestCartLine>;

const zTableToken = z.string().min(6).max(64);
export const zGuestOrder = z.object({
  id: zId, token: zTableToken, lines: z.array(zGuestCartLine).min(1).max(40), note: zText.max(300).default(''),
  /** Misafirin ekranında gördüğü tutar; değiştiyse yeniden sorulur. Fiyat gösterilmiyorsa boştur. */
  total: zPrice.nullable().default(null),
});
export type GuestOrderInput = z.input<typeof zGuestOrder>;
export const zGuestCall = z.object({ token: zTableToken, kind: z.enum(['waiter', 'bill']) });
export const zGuestAccept = z.object({ exclude: z.array(zId).max(40).default([]) });
export const zGuestReject = z.object({ reason: zText.min(1).max(200) });

/** Siparişin verildiği andaki ad ve fiyat birlikte saklanır; onayda değişen fiyat fark edilir. */
export interface GuestOrderLine extends GuestCartLine {
  id: string;
  name: string;
  portionName: string | null;
  modifiers: { id: string; name: string; price: number }[];
  /** Seçenekler dahil birim fiyat. */
  unitPrice: number;
  /** Personel onaylarken çıkardı. */
  removed?: boolean;
}

// --- Misafirin gördüğü: maliyet, istasyon, barkod ve personel bilgisi buraya hiç girmez.
export interface GuestConfig {
  name: string; currency: string; mainLanguage: string;
  theme: GuestThemeId; color: string | null; font: GuestFontId | null; logo: string | null; cover: string | null;
  welcome: string; phone: string; instagram: string; website: string; address: string;
  showImages: boolean; showPrices: boolean; ordering: boolean; calls: boolean; billRequests: boolean;
}
export interface GuestPortion { id: string; name: string; price: number | null; /** Saatli indirim sürerken indirimden önceki fiyat. */ listPrice: number | null; isDefault: boolean }
export interface GuestProduct {
  id: string; name: string; description: string; image: string | null; soldOut: boolean; featured: boolean; allergens: Allergen[]; tags: string[]; calories: number | null;
  portions: GuestPortion[]; groups: string[];
  /** Tartıyla veya günlük fiyatla satılan ürün menüde görünür, telefondan sipariş edilmez. */
  orderable: boolean;
}
export interface GuestCategory { id: string; name: string; image: string | null; products: GuestProduct[] }
export interface GuestGroup { id: string; name: string; min: number; max: number; options: { id: string; name: string; price: number | null; isDefault: boolean }[] }
export interface GuestMenu { lang: string; config: GuestConfig; categories: GuestCategory[]; groups: GuestGroup[] }

export interface GuestOrderStatus {
  id: string; status: 'pending' | 'accepted' | 'rejected'; createdAt: number; reason: string; total: number | null;
  lines: { productId: string; portionId: string; name: string; portionName: string | null; qty: number; removed: boolean }[];
}
/** Masa kodunun açtığı bilgiler; Wi-Fi şifresi yalnız masadakine görünür. */
export interface GuestTable {
  name: string; now: number; ordering: boolean; calls: boolean; billRequests: boolean; wifi: { name: string; password: string } | null;
  orders: GuestOrderStatus[]; requests: { kind: 'waiter' | 'bill'; at: number; answered: boolean }[];
}

// --- Personelin gördüğü
export interface GuestOrderView {
  id: string; table: { id: string; name: string }; createdAt: number; note: string; total: number;
  lines: {
    id: string; name: string; portionName: string | null; modifiers: string[]; note: string; qty: number; total: number;
    /** Misafir sipariş verirken gördüğü tutar; değişmediyse boş. */
    was: number | null;
    /** Bu hâliyle onaylanamaz; satır çıkarılmalı. */
    problem: 'sold_out' | 'gone' | null;
  }[];
}
export interface QrMenuView {
  settings: QrMenuSettings;
  /** İşletme logosu; menüye ayrı logo seçilmemişse kullanılır. */
  venueLogo: string | null;
  port: number; previewPort: number; addresses: { address: string; name: string }[] }
export interface QrCardView { id: string; areaId: string; name: string; url: string; size: number; path: string }

/** Önizleme çerçevesiyle yönetim ekranı arasındaki iletiler. */
export type PreviewMessage = { type: 'qr-preview'; menu: GuestMenu } | { type: 'qr-preview-ready'; lang: string };
