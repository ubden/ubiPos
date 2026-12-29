import { allocate, type OrderEntry, openQty, type ReceiptPayment, receiptQr, sum, unitWithModifiers } from '@ubipos/core';
import { and, asc, eq } from 'drizzle-orm';
import type { Ctx } from '../../kernel/app.ts';
import { must } from '../../kernel/errors.ts';
import { billLines, bills, payments } from '../../modules/billing/schema.ts';
import type { LineRow } from '../../modules/orders/totals.ts';
import type { SaleDoc, TseSignature } from './adapter.ts';
import { fiscalRecords } from './schema.ts';

export type FiscalRecord = typeof fiscalRecords.$inferSelect;
export const lineName = (l: { name: string; portionName: string | null }): string => (l.portionName ? `${l.name} (${l.portionName})` : l.name);

/** Hesabın cihaza giden karşılığı. Bahşiş satış değildir; belgede yer almaz. */
export function saleDoc(ctx: Pick<Ctx, 'db'>, billId: string): SaleDoc {
  const b = must(ctx.db.select().from(bills).where(eq(bills.id, billId)).get(), 'bill');
  const ps = ctx.db.select().from(payments).where(eq(payments.billId, billId)).orderBy(asc(payments.at)).all();
  // Düzeltilen ödeme eksi satırıyla birlikte düşer. Her kart ayrı çekilir, diğer türler toplanır.
  const undone = new Set(ps.map((p) => p.reference).filter((r) => r?.startsWith('rev:')).map((r) => r?.slice(4)));
  const live = ps.filter((p) => !undone.has(p.id) && !p.reference?.startsWith('rev:') && p.amount > 0);
  const rest = [...Map.groupBy(live.filter((p) => p.kind !== 'card'), (p) => p.methodId).values()];
  return {
    reference: billId, total: b.total,
    items: ctx.db.select().from(billLines).where(eq(billLines.billId, billId)).all().filter((l) => l.total !== 0).flatMap((l) => {
      const parts = allocate(l.total, l.taxShares.map((s) => s.shareBp));
      return l.taxShares.map((s, i) => ({ name: lineName(l).slice(0, 60), qty: l.taxShares.length === 1 ? l.qty : 0, amount: parts[i] ?? 0, rateBp: s.rateBp })).filter((x) => x.amount !== 0);
    }),
    payments: [
      ...rest.map((g) => ({ kind: (g[0] as (typeof live)[number]).kind, name: g[0]?.methodName ?? '', amount: sum(g.map((p) => p.amount)) })),
      ...live.filter((p) => p.kind === 'card').map((p) => ({ kind: p.kind, name: p.methodName, amount: p.amount })),
    ],
  };
}

/** TSE'nin gördüğü ödemeler: nakit, nakit dışı ve veresiye. */
export const receiptPayments = (ctx: Pick<Ctx, 'db'>, billId: string): ReceiptPayment[] =>
  ctx.db.select().from(payments).where(eq(payments.billId, billId)).all().map((p) => ({ kind: p.kind === 'cash' ? 'cash' : p.kind === 'account' ? 'account' : 'other', amount: p.amount, tip: p.tip, tipFor: p.tipFor }));

/** Fişteki karekod: TSE hazır verdiyse o, yoksa imzadan kurulur. */
export const signatureQr = (posSerial: string, r: { processType: string; processData: string }, s: TseSignature): string =>
  s.qr ?? receiptQr({ posSerial, processType: r.processType, processData: r.processData, number: s.number, counter: s.counter, start: s.start, end: s.end, algorithm: s.algorithm, timeFormat: s.timeFormat, signature: s.value, publicKey: s.publicKey });

/** Mutfağa giden satır; denetim dışa aktarımı için vergi ve ürün bilgisi de saklanır. */
export interface OrderedLine extends OrderEntry {
  productId: string | null;
  categoryId: string | null;
  taxShares: LineRow['taxShares'];
}
export const orderedLine = (l: LineRow, qty = openQty(l)): OrderedLine => ({ name: lineName(l), qty, price: unitWithModifiers(l), productId: l.productId, categoryId: l.categoryId, taxShares: l.taxShares });

export const recordOf = (ctx: Pick<Ctx, 'db'>, id: string): FiscalRecord => must(ctx.db.select().from(fiscalRecords).where(eq(fiscalRecords.id, id)).get(), 'fiscal_record');
/** Hesabın geçerli mali kaydı (başarılı veya kesintide yapılmış). */
export function billRecord(ctx: Pick<Ctx, 'db'>, billId: string): FiscalRecord | null {
  const rows = ctx.db.select().from(fiscalRecords).where(and(eq(fiscalRecords.billId, billId))).orderBy(asc(fiscalRecords.startedAt)).all();
  return rows.findLast((r) => r.status === 'ok' || r.status === 'offline') ?? null;
}
