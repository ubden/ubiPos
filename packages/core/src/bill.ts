import { allocate, assertInt, lineAmount, type Milli, type Minor, percentOf, sum } from './money.ts';
import { type TaxPart, type TaxShare, taxBreakdown } from './tax.ts';

export interface BillLineInput {
  id: string;
  /** Seçenekler dahil birim fiyat (vergi dahil). */
  unitPrice: Minor;
  qty: Milli;
  /** İkram edilen veya iptal edilen satır tutara girmez. */
  comped?: boolean;
  /** Satıra özel indirim (pozitif tutar). */
  discount?: Minor;
  taxShares: readonly TaxShare[];
}

export type Discount = { kind: 'percent'; bp: number } | { kind: 'amount'; amount: Minor };

export interface BillLineResult {
  id: string;
  /** İndirim öncesi tutar. */
  list: Minor;
  lineDiscount: Minor;
  /** Hesap indiriminden bu satıra düşen pay. */
  billDiscount: Minor;
  comp: Minor;
  total: Minor;
}

export interface BillTotals {
  lines: BillLineResult[];
  subtotal: Minor;
  lineDiscounts: Minor;
  billDiscount: Minor;
  comps: Minor;
  total: Minor;
  taxes: TaxPart[];
}

const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), hi);

/** Hesabın tek doğru hesaplayıcısı: sunucu ve ekran aynı işlevi kullanır. */
export function computeBill(lines: readonly BillLineInput[], discount?: Discount | null): BillTotals {
  const rows = lines.map((l) => {
    const list = lineAmount(assertInt(l.unitPrice, 'unitPrice'), assertInt(l.qty, 'qty'));
    const comp = l.comped ? list : 0;
    const lineDiscount = l.comped ? 0 : clamp(l.discount ?? 0, 0, Math.max(list, 0));
    return { id: l.id, list, comp, lineDiscount, base: list - comp - lineDiscount, shares: l.taxShares };
  });
  const base = sum(rows.map((r) => r.base));
  const wanted = !discount ? 0 : discount.kind === 'percent' ? percentOf(base, discount.bp) : discount.amount;
  const billDiscount = clamp(wanted, 0, Math.max(base, 0));
  const parts = rows.length ? allocate(billDiscount, rows.map((r) => Math.max(r.base, 0))) : [];
  const result = rows.map((r, i) => {
    const share = parts[i] ?? 0;
    return { id: r.id, list: r.list, lineDiscount: r.lineDiscount, billDiscount: share, comp: r.comp, total: r.base - share };
  });
  return {
    lines: result,
    subtotal: sum(rows.map((r) => r.list)),
    lineDiscounts: sum(rows.map((r) => r.lineDiscount)),
    billDiscount,
    comps: sum(rows.map((r) => r.comp)),
    total: base - billDiscount,
    taxes: taxBreakdown(result.map((r, i) => ({ gross: r.total, shares: rows[i]?.shares ?? [] }))),
  };
}
