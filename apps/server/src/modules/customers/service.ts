import type { CustomerSummary, CustomerView, zCollect, zCustomer } from '@ubipos/contracts';
import { newId } from '@ubipos/core';
import { and, asc, desc, eq, inArray, isNull, like, or, sql } from 'drizzle-orm';
import { parsePhoneNumberFromString } from 'libphonenumber-js/min';
import type { z } from 'zod';
import { type App, countryOf, type Ctx } from '../../kernel/app.ts';
import { AppError, conflict, must } from '../../kernel/errors.ts';
import { bills, paymentMethods } from '../billing/schema.ts';
import { currentSession } from '../cash/session.ts';
import { deliveries } from '../delivery/schema.ts';
import { orderLines, orders } from '../orders/schema.ts';
import { dueTotals, type LineRow } from '../orders/totals.ts';
import { reservations } from '../reservations/schema.ts';
import { calls, customerAddresses, customerLedger, customerPhones, customers } from './schema.ts';

/** Aynı numaranın bütün yazımları tek biçime iner: 0532…, +90 532…, 532… */
export function normalizePhone(app: App, raw: string): { normalized: string; last10: string; display: string } {
  const digits = raw.replace(/\D/g, '');
  const p = parsePhoneNumberFromString(raw, countryOf(app).phoneCountry as 'TR');
  // 444 xx xx gibi kısa numaralar uluslararası biçime çevrilmez.
  if (p?.isPossible() && digits.length > 7) return { normalized: p.number, last10: p.nationalNumber.slice(-10), display: p.country === countryOf(app).phoneCountry ? p.formatNational() : p.formatInternational() };
  return { normalized: digits, last10: digits.slice(-10), display: raw.trim() };
}

export const balanceOf = (ctx: Pick<Ctx, 'db'>, id: string): number => ctx.db.select({ v: sql<number>`coalesce(sum(${customerLedger.amount}), 0)` }).from(customerLedger).where(eq(customerLedger.customerId, id)).get()?.v ?? 0;

/** Arayan numaranın müşterisi. Türkiye'de santral numarayı kısaltabildiği için son 10 hane de denenir. */
export function findByPhone(ctx: Pick<Ctx, 'db' | 'app'>, raw: string): string | null {
  const n = normalizePhone(ctx.app, raw);
  if (!n.normalized) return null;
  const hit = ctx.db.select({ id: customerPhones.customerId }).from(customerPhones).innerJoin(customers, eq(customers.id, customerPhones.customerId))
    .where(and(isNull(customers.erasedAt), or(eq(customerPhones.normalized, n.normalized), ...(countryOf(ctx.app).code === 'TR' && n.last10.length === 10 ? [eq(customerPhones.last10, n.last10)] : [])))).get();
  return hit?.id ?? null;
}

export function searchCustomers(ctx: Ctx, q = '', opts: { debtors?: boolean } = {}): CustomerSummary[] {
  const { db } = ctx;
  const term = q.trim();
  const digits = term.replace(/\D/g, '');
  let ids: string[] | null = null;
  if (digits.length >= 3 && digits.length >= term.replace(/\s/g, '').length - 3) {
    const tail = digits.replace(/^(00)?(90|49)(?=\d{10})|^0+/, '');
    ids = db.selectDistinct({ id: customerPhones.customerId }).from(customerPhones).where(like(customerPhones.normalized, `%${tail}%`)).limit(50).all().map((x) => x.id);
    if (!ids.length) return [];
  }
  // Alt sorguda sütun adı açık yazılır: Drizzle tek tablolu sorguda tablo adını düşürür.
  const balance = sql<number>`coalesce((select sum(l.amount) from customer_ledger l where l.customer_id = customers.id), 0)`;
  const rows = db.select({ c: customers, balance, phone: sql<string | null>`(select p.raw from customer_phones p where p.customer_id = customers.id limit 1)` }).from(customers)
    .where(and(isNull(customers.erasedAt), ids ? inArray(customers.id, ids) : term ? or(like(customers.name, `%${term}%`), like(customers.company, `%${term}%`)) : undefined, ...(opts.debtors ? [sql`${balance} <> 0`] : [])))
    .orderBy(term ? asc(customers.name) : desc(sql`coalesce(${customers.lastOrderAt}, ${customers.createdAt})`)).limit(100).all();
  return rows.map(({ c, balance: b, phone }) => ({ id: c.id, name: c.name, company: c.company, phone, balance: b, creditLimit: c.creditLimit, discountBp: c.discountBp, blocked: c.blocked, lastOrderAt: c.lastOrderAt }));
}

export function customerView(ctx: Ctx, id: string): CustomerView {
  const { db } = ctx;
  const c = must(db.select().from(customers).where(eq(customers.id, id)).get(), 'customer');
  const recent = db.select({ o: orders, total: sql<number>`coalesce((select sum(b.total) from bills b where b.order_id = orders.id and b.status in ('paid','refunded')), 0)` }).from(orders).where(and(eq(orders.customerId, id), inArray(orders.status, ['open', 'closed']))).orderBy(desc(orders.openedAt)).limit(15).all();
  const lines = recent.length ? Map.groupBy(db.select().from(orderLines).where(inArray(orderLines.orderId, recent.map((r) => r.o.id))).all(), (l) => l.orderId) : new Map<string, LineRow[]>();
  // İptal edilen ürün ve teslimat ücreti ürün sayılmaz.
  const items = (id: string) => (lines.get(id) ?? []).filter((l) => l.productId && l.qty > l.voidedQty).map((l) => (l.qty - l.voidedQty === 1000 ? l.name : `${(l.qty - l.voidedQty) / 1000}× ${l.name}`)).join(', ');
  const stats = db.select({ orders: sql<number>`count(distinct ${bills.orderId})`, total: sql<number>`coalesce(sum(${bills.total}), 0)` }).from(bills).where(and(eq(bills.customerId, id), eq(bills.training, false))).get();
  return {
    id: c.id, name: c.name, company: c.company, taxNumber: c.taxNumber, taxOffice: c.taxOffice, email: c.email, note: c.note, creditLimit: c.creditLimit, discountBp: c.discountBp, blocked: c.blocked, lastOrderAt: c.lastOrderAt, marketingConsentAt: c.marketingConsentAt, createdAt: c.createdAt,
    balance: balanceOf(ctx, id), phones: db.select().from(customerPhones).where(eq(customerPhones.customerId, id)).all().map((p) => p.raw), addresses: db.select().from(customerAddresses).where(eq(customerAddresses.customerId, id)).all().map(({ customerId: _, ...a }) => a),
    ledger: db.select().from(customerLedger).where(eq(customerLedger.customerId, id)).orderBy(desc(customerLedger.at)).limit(200).all().map((l) => ({ id: l.id, kind: l.kind, amount: l.amount, note: l.note, at: l.at, billId: l.billId })),
    orders: recent.map(({ o, total }) => ({ id: o.id, number: o.number, type: o.type, openedAt: o.openedAt, total: total + (o.status === 'open' ? dueTotals(o, lines.get(o.id) ?? []).total : 0), items: items(o.id) })),
    stats: { orders: stats?.orders ?? 0, total: stats?.total ?? 0 },
  };
}

export function saveCustomer(ctx: Ctx, id: string, input: z.output<typeof zCustomer>): void {
  const { db } = ctx;
  const old = db.select().from(customers).where(eq(customers.id, id)).get();
  if (old?.erasedAt) throw conflict('CUSTOMER_ERASED');
  const money = (old?.creditLimit ?? null) !== input.creditLimit || (old?.discountBp ?? 0) !== input.discountBp;
  if (money) ctx.require('customers.account');
  const { phones, addresses, marketingConsent, ...rest } = input;
  const row = { ...rest, marketingConsentAt: marketingConsent ? (old?.marketingConsentAt ?? ctx.now) : null };
  db.insert(customers).values({ id, ...row, createdAt: ctx.now }).onConflictDoUpdate({ target: customers.id, set: row }).run();
  db.delete(customerPhones).where(eq(customerPhones.customerId, id)).run();
  for (const raw of new Set(phones)) {
    const n = normalizePhone(ctx.app, raw);
    if (!n.normalized) throw new AppError('BAD_PHONE');
    db.insert(customerPhones).values({ id: newId(), customerId: id, raw: n.display, normalized: n.normalized, last10: n.last10 }).run();
  }
  db.delete(customerAddresses).where(eq(customerAddresses.customerId, id)).run();
  addresses.forEach((a, i) => db.insert(customerAddresses).values({ ...a, customerId: id, isDefault: addresses.some((x) => x.isDefault) ? a.isDefault : i === 0 }).run());
  if (money) ctx.audit('customer.account', 'customer', id, { name: input.name, creditLimit: input.creditLimit, discountBp: input.discountBp });
  ctx.emit('customers', id);
}

export function collect(ctx: Ctx, id: string, input: z.output<typeof zCollect>): void {
  const c = must(ctx.db.select().from(customers).where(eq(customers.id, id)).get(), 'customer');
  if (ctx.db.select().from(customerLedger).where(eq(customerLedger.id, input.id)).get()) return;
  const m = must(ctx.db.select().from(paymentMethods).where(eq(paymentMethods.id, input.methodId)).get(), 'payment_method');
  if (m.kind === 'account') throw new AppError('BAD_METHOD');
  ctx.db.insert(customerLedger).values({ id: input.id, customerId: id, kind: 'payment', amount: -input.amount, methodId: m.id, sessionId: currentSession(ctx)?.id ?? null, note: input.note || m.name, userId: ctx.user?.id ?? null, at: ctx.now, businessDate: ctx.businessDate }).run();
  ctx.app.fiscal.cashMoved(ctx, { kind: 'collection', id: input.id, amount: input.amount, cash: m.kind === 'cash' });
  ctx.audit('customer.collect', 'customer', id, { name: c.name, amount: input.amount, method: m.name });
  ctx.emit('customers', id);
  ctx.emit('cash');
}

/** Silme talebi (KVKK/GDPR): kişisel alanlar boşalır, yasal saklama süresindeki mali kayıtlar isimsiz kalır. */
export function eraseCustomer(ctx: Ctx, id: string): void {
  const { db } = ctx;
  must(db.select().from(customers).where(eq(customers.id, id)).get(), 'customer');
  if (balanceOf(ctx, id) !== 0) throw conflict('CUSTOMER_HAS_BALANCE');
  if (db.select({ id: orders.id }).from(orders).where(and(eq(orders.customerId, id), eq(orders.status, 'open'))).get()) throw conflict('CUSTOMER_HAS_ORDER');
  db.update(customers).set({ name: '—', company: '', taxNumber: '', taxOffice: '', email: '', note: '', marketingConsentAt: null, creditLimit: null, erasedAt: ctx.now }).where(eq(customers.id, id)).run();
  // Kişi kaydedilmeden önceki aramaları da aynı numaradan bulunur.
  db.update(calls).set({ number: null, normalized: null, name: null }).where(or(eq(calls.customerId, id), inArray(calls.normalized, db.select({ n: customerPhones.normalized }).from(customerPhones).where(eq(customerPhones.customerId, id))))).run();
  db.delete(customerPhones).where(eq(customerPhones.customerId, id)).run();
  db.delete(customerAddresses).where(eq(customerAddresses.customerId, id)).run();
  db.update(deliveries).set({ customerName: '—', phone: '', address: '', directions: '' }).where(inArray(deliveries.orderId, db.select({ id: orders.id }).from(orders).where(eq(orders.customerId, id)))).run();
  db.update(reservations).set({ name: '—', phone: '', normalized: '', note: '' }).where(eq(reservations.customerId, id)).run();
  ctx.audit('customer.erase', 'customer', id);
  ctx.emit('customers', id);
}
