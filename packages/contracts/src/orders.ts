import { type BillStatus, type BillTotals, type DeliveryStatus, ORDER_TYPES, type OrderStatus, type OrderType, type TableState, type TaxPart, type TicketStatus } from '@ubipos/core';
import { z } from 'zod';
import { zId, zMoney, zPrice, zQty, zText } from './common.ts';

export interface LineModifier {
  id: string;
  groupId: string;
  name: string;
  price: number;
  qty: number;
}
export interface TicketItem {
  lineId: string;
  name: string;
  portion: string | null;
  qty: number;
  modifiers: string[];
  note: string;
  done?: boolean;
  /** Gönderildikten sonra iptal edilen miktar. */
  voided?: number;
}

export const zDiscount = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('percent'), bp: z.number().int().min(1).max(10_000) }),
  z.object({ kind: z.literal('amount'), amount: zPrice.min(1) }),
]);

export const zLineInput = z.object({
  id: zId,
  productId: zId,
  portionId: zId.optional(),
  qty: zQty.default(1000),
  modifiers: z.array(z.object({ id: zId, qty: z.number().int().min(1).max(20).default(1) })).max(40).default([]),
  note: zText.max(200).default(''),
  course: z.number().int().min(1).max(9).optional(),
  /** Yalnızca açık fiyatlı ürünlerde. */
  price: zPrice.optional(),
});
export type LineInput = z.input<typeof zLineInput>;

export const zOpenOrder = z.object({
  id: zId,
  type: z.enum(ORDER_TYPES),
  tableId: zId.optional(),
  customerId: zId.optional(),
  guests: z.number().int().min(0).max(200).default(0),
  note: zText.default(''),
});
export const zAddLines = z.object({ lines: z.array(zLineInput).min(1).max(100) });
export const zUpdateLine = z.object({
  qty: zQty.optional(),
  note: zText.max(200).optional(),
  course: z.number().int().min(1).max(9).optional(),
  portionId: zId.optional(),
  modifiers: zLineInput.shape.modifiers.optional(),
});
export const zSend = z.object({
  /** Boşsa kişinin kendi eklediği satırlar gider; kendi satırı yoksa bekleyenlerin hepsi. */
  lineIds: z.array(zId).optional(),
  hold: z.boolean().default(false),
});
export const zFire = z.object({ course: z.number().int().min(1).max(9).optional() });
export const zVoid = z.object({ qty: zQty.optional(), reason: zText.min(1).max(200) });
export const zComp = z.object({ qty: zQty.optional(), reason: zText.min(1).max(200) });
export const zOrderDiscount = z.object({ discount: zDiscount.nullable(), reason: zText.max(200).default('') });
export const zLineDiscount = z.object({ amount: zPrice, reason: zText.max(200).default('') });
export const zMove = z.object({
  tableId: zId,
  /** Boşsa adisyonun tamamı taşınır. */
  lines: z.array(z.object({ id: zId, qty: zQty.optional() })).optional(),
  /** Hedef masa doluysa ne yapılacağı; sorulmadan karar verilmez. */
  ifOccupied: z.enum(['ask', 'merge']).default('ask'),
});
export const zJoin = z.object({ tableIds: z.array(zId).min(1).max(20) });
export const zUpdateOrder = z.object({
  guests: z.number().int().min(0).max(200).optional(),
  note: zText.optional(),
  customerId: zId.nullable().optional(),
  waiterId: zId.optional(),
  billRequested: z.boolean().optional(),
});

export interface OrderLineView {
  id: string;
  productId: string | null;
  portionId: string | null;
  name: string;
  portionName: string | null;
  unitPrice: number;
  /** Saatli indirimden önceki fiyat. */
  listPrice: number | null;
  qty: number;
  voidedQty: number;
  billedQty: number;
  comped: boolean;
  discount: number;
  modifiers: LineModifier[];
  note: string;
  course: number;
  status: 'draft' | 'held' | 'sent';
  sentAt: number | null;
  createdBy: string | null;
  createdAt: number;
  /** Mutfak fişinin durumu. */
  kitchen: TicketStatus | null;
}
export interface OrderView {
  id: string;
  number: number;
  type: OrderType;
  status: OrderStatus;
  source: 'staff' | 'guest' | 'platform';
  tableId: string | null;
  tableName: string | null;
  customer: { id: string; name: string } | null;
  waiter: { id: string; name: string } | null;
  guests: number;
  note: string;
  discount: z.infer<typeof zDiscount> | null;
  discountReason: string | null;
  billRequestedAt: number | null;
  openedAt: number;
  version: number;
  lines: OrderLineView[];
  /** Henüz hesaba geçmemiş kısım. */
  due: BillTotals;
  paid: number;
  remaining: number;
  openBillId: string | null;
  payments: { id: string; methodName: string; amount: number; at: number }[];
  heldCourses: number[];
}

export interface TableView {
  id: string;
  areaId: string;
  name: string;
  seats: number;
  shape: 'square' | 'round' | 'rect' | 'booth' | 'bar';
  x: number;
  y: number;
  w: number;
  h: number;
  rotation: number;
  joinedToId: string | null;
  state: TableState;
  order: {
    id: string;
    number: number;
    total: number;
    openedAt: number;
    lastSentAt: number | null;
    guests: number;
    waiterId: string | null;
    waiterName: string | null;
    hasDraft: boolean;
    readyCount: number;
  } | null;
  reservation: { id: string; name: string; guests: number; startAt: number } | null;
  calls: ('waiter' | 'bill')[];
  pendingGuestOrders: number;
}

export interface OrderSummary {
  id: string;
  number: number;
  type: OrderType;
  title: string;
  total: number;
  openedAt: number;
  waiterName: string | null;
  deliveryStatus: DeliveryStatus | null;
}

export const zPayment = z.object({
  id: zId,
  methodId: zId,
  amount: zPrice,
  tendered: zPrice.optional(),
  tip: zPrice.default(0),
  tipFor: z.enum(['staff', 'owner']).default('staff'),
  reference: zText.max(60).optional(),
  /** Parayı alan kurye. Nakit, kurye hesabı kapanana kadar kasada sayılmaz. */
  courierId: zId.optional(),
});
export const zSettle = z.object({
  billId: zId,
  /** Boşsa kalan her şey ödenir; doluysa yalnız seçilen satırlar ayrı hesap olur. */
  selection: z.array(z.object({ lineId: zId, qty: zQty })).optional(),
  payments: z.array(zPayment).max(30),
  /** Ekranda görülen tutar; arada hesap değiştiyse işlem durur. */
  expectedTotal: zMoney,
  allowPartial: z.boolean().default(false),
  printReceipt: z.boolean().default(true),
  customerId: zId.optional(),
});
export const zRefund = z.object({
  id: zId,
  lines: z.array(z.object({ id: zId, qty: zQty })).optional(),
  methodId: zId,
  reason: zText.min(1).max(200),
});
export type SettleInput = z.input<typeof zSettle>;
export const zChangeMethod = z.object({ id: zId, methodId: zId, reason: zText.max(200).default('') });

export interface BillView {
  id: string; orderId: string; number: number; businessDate: string; status: BillStatus; kind: 'sale' | 'refund'; refundOfId: string | null;
  orderNumber: number; orderType: OrderType; tableName: string | null; customer: { id: string; name: string } | null; userName: string | null; waiterName: string | null;
  subtotal: number; discount: number; comps: number; total: number; paid: number; tips: number; taxes: TaxPart[]; createdAt: number; closedAt: number | null; reason: string; training: boolean;
  lines: { id: string; name: string; portionName: string | null; qty: number; refundedQty: number; unitPrice: number; list: number; total: number; comp: number }[];
  payments: { id: string; methodId: string; kind: string; methodName: string; amount: number; tendered: number | null; change: number; tip: number; at: number }[];
  refunds: { id: string; number: number; total: number; at: number }[];
  fiscal: { status: string; documentNo: string | null; error: string | null } | null;
}
export type BillSummary = Pick<BillView, 'id' | 'number' | 'status' | 'kind' | 'orderNumber' | 'orderType' | 'tableName' | 'total' | 'tips' | 'closedAt' | 'createdAt' | 'training'> & { methods: string[]; userName: string | null; fiscalStatus: string | null };
/** Ödeme ekranının gördüğü tutar; seçim yoksa kalanın tamamı. */
export interface Quote { totals: BillTotals; paid: number; remaining: number }

export interface KitchenTicketView {
  id: string; number: number; orderId: string; stationId: string; kind: 'order' | 'void' | 'move'; course: number; status: TicketStatus; title: string; subtitle: string; items: TicketItem[];
  createdAt: number; firedAt: number | null; readyAt: number | null; servedAt: number | null;
  order: { number: number; type: OrderType; guests: number; note: string; waiter: string | null };
}
export interface KitchenView { now: number; stations: { id: string; name: string; color: string; warnAfterMin: number; lateAfterMin: number }[]; tickets: KitchenTicketView[]; recent: KitchenTicketView[] }
