import { type BillLineInput, type BillTotals, computeBill, type Discount } from './bill.ts';
import { mulDiv, sum } from './money.ts';
import type { OrderType } from './states.ts';
import type { TaxShare } from './tax.ts';

/** Sipariş satırının hesaba giren alanları; sunucu ve ekran aynı işlevleri kullanır. */
export interface LineAmounts {
  id: string;
  unitPrice: number;
  qty: number;
  voidedQty: number;
  billedQty: number;
  comped: boolean;
  discount: number;
  modifiers: readonly { price: number; qty: number }[];
  taxShares?: readonly TaxShare[];
}
export const unitWithModifiers = (l: Pick<LineAmounts, 'unitPrice' | 'modifiers'>): number => l.unitPrice + sum(l.modifiers.map((m) => m.price * m.qty));
/** Henüz ödenmemiş ve iptal edilmemiş miktar. */
export const openQty = (l: Pick<LineAmounts, 'qty' | 'voidedQty' | 'billedQty'>): number => l.qty - l.voidedQty - l.billedQty;

/** Ekrandaki anlık toplam vergi göstermez; vergiyi yalnız sunucu hesaplar. */
const PREVIEW_TAX: readonly TaxShare[] = [{ rateBp: 0, shareBp: 10_000 }];

export function billInput(l: LineAmounts, qty = openQty(l)): BillLineInput {
  // Satır indirimi miktarın tamamına verilir. Bölünen parçalar birikimli yuvarlanır ki toplamları indirimin tamamını versin.
  const base = l.qty - l.voidedQty;
  const share = (upTo: number) => (base > 0 ? mulDiv(l.discount, Math.min(upTo, base), base) : 0);
  const discount = l.discount ? share(l.billedQty + qty) - share(l.billedQty) : 0;
  return { id: l.id, unitPrice: unitWithModifiers(l), qty, comped: l.comped, discount, taxShares: l.taxShares ?? PREVIEW_TAX };
}
export const dueTotals = (o: { discount: Discount | null }, lines: readonly LineAmounts[]): BillTotals =>
  computeBill(lines.filter((l) => openQty(l) > 0).map((l) => billInput(l)), o.discount);

/** Paket ve gel-al fiyatı tanımlı değilse masa fiyatı geçerlidir. */
export const priceFor = (p: { price: number; takeawayPrice: number | null; deliveryPrice: number | null }, type: OrderType): number =>
  (type === 'delivery' ? p.deliveryPrice : type === 'takeaway' ? p.takeawayPrice : null) ?? p.price;
