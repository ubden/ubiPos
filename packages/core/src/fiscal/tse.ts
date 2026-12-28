import { type Milli, type Minor, sum } from '../money.ts';

/**
 * Alman güvenlik modülüne (TSE) giden metinler; kaynak DSFinV-K 2.4, Ek I.
 * Kassenbeleg-V1 beş vergi dilimini sabit sırayla taşır: %19, %7, %10,7, %5,5, %0.
 */
export type VatSlot = 0 | 1 | 2 | 3 | 4;
export type VatSlots = [Minor, Minor, Minor, Minor, Minor];
export const ZERO_SLOT = 4;

/** Oranın dilimi. Geçici indirimli oranlar (2020: %16 ve %5) genel ve indirimli dilime yazılır. */
export function vatSlot(rateBp: number): VatSlot {
  if (rateBp === 0) return 4;
  if (rateBp === 1070) return 2;
  if (rateBp === 550) return 3;
  return rateBp >= 1600 ? 0 : 1;
}

export interface ReceiptPayment {
  /** Veresiye ödeme değildir: %0 diliminde alacak olarak yazılır. */
  kind: 'cash' | 'other' | 'account';
  amount: Minor;
  tip: Minor;
  tipFor: 'staff' | 'owner';
}
export interface ReceiptAmounts {
  vat: VatSlots;
  cash: Minor;
  other: Minor;
}

/** Hesabın vergi dilimleri ve ödemeleri. Dilimlerin toplamı her zaman ödemelerin toplamına eşittir. */
export function receiptAmounts(taxes: readonly { rateBp: number; gross: Minor }[], payments: readonly ReceiptPayment[]): ReceiptAmounts {
  const vat: VatSlots = [0, 0, 0, 0, 0];
  for (const t of taxes) vat[vatSlot(t.rateBp)] += t.gross;
  // Personelin bahşişi işletmenin cirosu değildir (%0); işletmeye kalan bahşiş genel orana girer.
  for (const p of payments) vat[p.tipFor === 'staff' ? ZERO_SLOT : 0] += p.tip;
  for (const p of payments) if (p.kind === 'account') vat[ZERO_SLOT] -= p.amount + p.tip;
  const paid = (kind: ReceiptPayment['kind']) => sum(payments.filter((p) => p.kind === kind).map((p) => p.amount + p.tip));
  return { vat, cash: paid('cash'), other: paid('other') };
}
/** Kasaya konan veya kasadan alınan para; ciro değildir. */
export const movementAmounts = (amount: Minor, cash = true): ReceiptAmounts => ({ vat: [0, 0, 0, 0, amount], cash: cash ? amount : 0, other: cash ? 0 : amount });

/** 1999 → "19.99" */
export function dot2(v: Minor): string {
  const s = String(Math.abs(v)).padStart(3, '0');
  return `${v < 0 ? '-' : ''}${s.slice(0, -2)}.${s.slice(-2)}`;
}
/** Binde bir miktar, gereksiz sıfırlar olmadan: 1000 → "1", 451 → "0.451" */
export function dotQty(v: Milli): string {
  const s = String(Math.abs(v)).padStart(4, '0');
  const rest = s.slice(-3).replace(/0+$/, '');
  return `${v < 0 ? '-' : ''}${s.slice(0, -3)}${rest ? `.${rest}` : ''}`;
}

/** `Beleg^19%_7%_10.7%_5.5%_0%^tutar:Bar_tutar:Unbar`; önce nakit, sıfır ödeme yazılmaz. */
export function receiptProcessData(a: ReceiptAmounts, type = 'Beleg'): string {
  const paid = [a.cash ? `${dot2(a.cash)}:Bar` : '', a.other ? `${dot2(a.other)}:Unbar` : ''].filter(Boolean);
  return `${type}^${a.vat.map(dot2).join('_')}^${paid.join('_')}`;
}

export interface OrderEntry {
  name: string;
  /** İptalde eksi. */
  qty: Milli;
  /** Birim fiyat, vergi dahil. */
  price: Minor;
}
/** Bestellung-V1: `2;"Eisbecher ""Himbeere""";3.99`, satırlar CR ile ayrılır. */
export const orderProcessData = (lines: readonly OrderEntry[]): string =>
  lines.map((l) => `${dotQty(l.qty)};"${l.name.replace(/[\r\n]+/g, ' ').replaceAll('"', '""')}";${dot2(l.price)}`).join('\r');

export interface QrInput {
  posSerial: string;
  processType: string;
  processData: string;
  number: number;
  counter: string;
  start: number;
  end: number;
  algorithm: string;
  timeFormat: string;
  signature: string;
  publicKey: string;
}
/** Fişteki denetlenebilir karekod (DSFinV-K 2.4, Ek I.2). Zamanlar UTC ve milisaniyelidir. */
export const receiptQr = (d: QrInput): string =>
  ['V0', d.posSerial, d.processType, d.processData, d.number, d.counter, new Date(d.start).toISOString(), new Date(d.end).toISOString(), d.algorithm, d.timeFormat, d.signature, d.publicKey].join(';');
