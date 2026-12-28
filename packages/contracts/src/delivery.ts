import type { DeliveryStatus, OrderType } from '@ubipos/core';
import { z } from 'zod';
import { zId, zName, zPrice, zText } from './common.ts';

export const zCourier = z.object({ name: zName, phone: zText.max(30).default(''), userId: zId.nullable().default(null), active: z.boolean().default(true) });

/** Teslim edilecek kişi ve yer. Gel-al siparişinde adres boş kalır. */
const zTarget = z.object({
  customerName: zText.max(120).default(''), phone: zText.max(30).default(''), address: zText.max(400).default(''), district: zText.max(80).default(''), directions: zText.max(300).default(''),
  platform: zText.max(40).default(''), platformRef: zText.max(40).default(''),
  /** Beklenen ödeme türü; `platform` seçilirse tutar platformda ödenmiştir ve türü gerekirse açılır. */
  expectedMethodId: zId.nullable().default(null), fee: zPrice.default(0), promisedAt: z.number().int().positive().nullable().default(null),
});
export const PAID_ON_PLATFORM = 'platform';
export const zNewDelivery = zTarget.extend({
  type: z.enum(['delivery', 'takeaway']).default('delivery'), note: zText.max(300).default(''),
  customerId: zId.nullable().default(null),
  /** Kayıtlı olmayan kişi veya adres aynı komutla müşteri defterine yazılır. */
  newCustomerId: zId.optional(), newAddressId: zId.optional(), addressLabel: zText.max(40).default(''),
  repeatOf: zId.optional(), callId: zId.optional(),
});
export type NewDelivery = z.input<typeof zNewDelivery>;
export const zEditDelivery = zTarget;
export type DeliveryTarget = z.output<typeof zEditDelivery>;
export const zAssign = z.object({
  orderIds: z.array(zId).min(1).max(40), courierId: zId.nullable(),
  /** Aynı anda yola çıkar. */
  leave: z.boolean().default(false), print: z.boolean().default(false),
});
export const zMoveDelivery = z.object({ status: z.enum(['new', 'preparing', 'ready', 'on_way']) });
export const zDeliver = z.object({
  /** Kapıda alınan ödeme; boşsa sipariş ödenmemiş kalır. */
  payment: z.object({ id: zId, billId: zId, methodId: zId, amount: zPrice }).optional(),
  receipt: z.boolean().default(false),
});
export const zReturnDelivery = z.object({ reason: zText.min(1).max(200) });
export const zSettleCourier = z.object({
  id: zId, received: zPrice,
  /** Ekranda görülen beklenen tutar; arada yeni teslimat olduysa işlem durur. */
  expected: zPrice, note: zText.max(200).default(''),
});

export interface CourierView { id: string; name: string; phone: string; userId: string | null; active: boolean; /** Yolda olan sipariş. */ out: number; /** Kasaya teslim etmediği nakit. */ cash: number; /** Hesabı kapanmamış teslimat. */ unsettled: number }
export interface DeliveryCard {
  id: string; number: number; type: OrderType; status: DeliveryStatus; customerId: string | null; customerName: string; phone: string; address: string; district: string; directions: string; note: string;
  platform: string; platformRef: string; courierId: string | null; courierName: string | null; expectedMethodId: string | null; expectedMethod: string | null; expectedKind: string | null; fee: number;
  total: number; remaining: number; paid: boolean; /** Ödenen türler. */ paidWith: string[]; items: { name: string; qty: number }[]; drafts: number;
  openedAt: number; promisedAt: number | null; leftAt: number | null; deliveredAt: number | null; returnReason: string; /** Parası kuryede; geri alınamaz. */ locked: boolean;
}
export interface DeliveryBoard {
  /** Yalnız kendi teslimatlarını gören kurye ekranı mı. */
  mode: 'dispatch' | 'courier'; me: { id: string; name: string; /** Yanındaki nakit. */ cash: number } | null; cards: DeliveryCard[]; couriers: CourierView[]; feeAllowed: boolean;
}
export interface DeliveryLookup {
  /** Numaranın ekranda gösterilecek biçimi. */
  phone: string; customer: { id: string; name: string; blocked: boolean; note: string; addresses: { id: string; label: string; text: string; district: string; directions: string; isDefault: boolean }[] } | null;
  orders: { id: string; number: number; type: OrderType; openedAt: number; total: number; items: string }[];
  lastFee: number; platforms: string[];
}
export interface NewDeliveryResult { id: string; skipped: { name: string; reason: 'sold_out' | 'gone' | 'options' }[] }
export interface CourierAccount {
  courier: { id: string; name: string }; expected: number; sessionOpen: boolean;
  items: { orderId: string; number: number; name: string; deliveredAt: number | null; method: string | null; amount: number; cash: boolean }[];
  history: { id: string; at: number; expected: number; received: number; note: string; userName: string | null }[];
}
