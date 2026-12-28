import type { DaySummary, DayView, SessionView, zCashMovement, zCloseSession, zDayClose, zOpenSession } from '@ubipos/contracts';
import { newId, sum, type TaxPart } from '@ubipos/core';
import { and, asc, desc, eq, gt, inArray, isNotNull, isNull, lte, ne, type SQL, sql } from 'drizzle-orm';
import type { SQLiteColumn } from 'drizzle-orm/sqlite-core';
import type { z } from 'zod';
import type { Ctx } from '../../kernel/app.ts';
import { conflict, must } from '../../kernel/errors.ts';
import { formatter, summaryDocument } from '../../integrations/printing/documents.ts';
import { printJobs } from '../../integrations/printing/schema.ts';
import { users } from '../auth/schema.ts';
import { receiptPrinter } from '../billing/print.ts';
import { bills, paymentMethods, payments } from '../billing/schema.ts';
import { customerLedger } from '../customers/schema.ts';
import { cashWith, unsettled } from '../delivery/account.ts';
import { couriers } from '../delivery/schema.ts';
import { lineEvents, orders } from '../orders/schema.ts';
import { openOrders } from '../orders/service.ts';
import { cashMovements, cashSessions, dayClosures, registers } from './schema.ts';
import { openSessionOf } from './session.ts';

type Scope = { sessionId: string } | { from: number; to: number; training: boolean };

export function mergeTaxes(list: readonly TaxPart[][]): TaxPart[] {
  const by = new Map<number, TaxPart>();
  for (const t of list.flat()) {
    const x = by.get(t.rateBp) ?? { rateBp: t.rateBp, gross: 0, net: 0, tax: 0 };
    by.set(t.rateBp, { rateBp: t.rateBp, gross: x.gross + t.gross, net: x.net + t.net, tax: x.tax + t.tax });
  }
  return [...by.values()].sort((a, b) => b.rateBp - a.rateBp);
}

/** Bir kasa oturumunun veya gün sonu döneminin özeti. */
export function summarize(ctx: Ctx, scope: Scope): DaySummary {
  const { db } = ctx;
  const within = (at: SQLiteColumn, session?: SQLiteColumn): SQL | undefined => ('sessionId' in scope ? (session ? eq(session, scope.sessionId) : undefined) : and(gt(at, scope.from), lte(at, scope.to)));
  const list = db.select({ b: bills, type: orders.type, waiter: users.name }).from(bills).innerJoin(orders, eq(orders.id, bills.orderId)).leftJoin(users, eq(users.id, bills.waiterId))
    .where(and(isNotNull(bills.closedAt), within(bills.closedAt, bills.sessionId), ...('training' in scope ? [eq(bills.training, scope.training)] : []))).orderBy(asc(bills.number)).all();
  const sales = list.filter((x) => x.b.kind === 'sale');
  const refunds = list.filter((x) => x.b.kind === 'refund');
  const pays = db.select({ p: payments, training: bills.training }).from(payments).innerJoin(bills, eq(bills.id, payments.billId)).where(within(payments.at, payments.sessionId)).all().filter((x) => !('training' in scope) || x.training === scope.training).map((x) => x.p);
  const ledger = db.select({ l: customerLedger, kind: paymentMethods.kind }).from(customerLedger).leftJoin(paymentMethods, eq(paymentMethods.id, customerLedger.methodId)).where(within(customerLedger.at, customerLedger.sessionId)).all();
  const moves = db.select().from(cashMovements).where(within(cashMovements.at, cashMovements.sessionId)).all();
  const sessions = 'sessionId' in scope ? db.select().from(cashSessions).where(eq(cashSessions.id, scope.sessionId)).all() : db.select().from(cashSessions).where(and(gt(cashSessions.openedAt, scope.from), lte(cashSessions.openedAt, scope.to))).all();
  const voids = 'sessionId' in scope ? 0 : (db.select({ v: sql<number>`coalesce(sum(${lineEvents.amount}), 0)` }).from(lineEvents).where(and(eq(lineEvents.kind, 'void'), within(lineEvents.at))).get()?.v ?? 0);
  const group = <K>(rows: typeof list, key: (x: (typeof list)[number]) => K) => [...Map.groupBy(rows, key)];
  const cash = pays.filter((p) => p.kind === 'cash');
  // Kuryelerin aldığı nakit hiçbir oturumda yoktur; dönem özetinde, getirilene kadar kasadan eksik görünür.
  const withCouriers = 'sessionId' in scope ? 0 : sum(cash.filter((p) => p.courierId).map((p) => p.amount + p.tip));
  const move = (k: string) => sum(moves.filter((m) => m.kind === k).map((m) => Math.abs(m.amount)));
  const c = {
    opening: sum(sessions.map((s) => s.openingFloat)), sales: sum(cash.map((p) => p.amount)), tips: sum(cash.map((p) => p.tip)),
    accountPayments: -sum(ledger.filter((x) => x.l.kind === 'payment' && x.kind === 'cash').map((x) => x.l.amount)), in: move('in'), out: move('out'), expenses: move('expense'), bank: move('bank'),
    courier: move('courier') - withCouriers,
  };
  const closed = sessions.filter((s) => s.closedAt);
  const expected = c.opening + c.sales + c.tips + c.accountPayments + c.in - c.out - c.expenses - c.bank + c.courier;
  return {
    orders: new Set(sales.map((x) => x.b.orderId)).size, bills: sales.length, guests: sum(sales.map((x) => x.b.guestCount)), gross: sum(sales.map((x) => x.b.subtotal)), discounts: sum(sales.map((x) => x.b.discount)), comps: sum(sales.map((x) => x.b.comps)),
    voids, refunds: -sum(refunds.map((x) => x.b.total)) || 0, net: sum(list.map((x) => x.b.total)), tips: sum(pays.map((p) => p.tip)), taxes: mergeTaxes(list.map((x) => x.b.taxes)),
    payments: [...Map.groupBy(pays, (p) => p.methodId)].map(([methodId, g]) => ({ methodId, name: g[0]?.methodName ?? '', kind: g[0]?.kind ?? '', count: g.filter((p) => p.amount > 0 && !g.some((x) => x.reference === `rev:${p.id}`)).length, amount: sum(g.map((p) => p.amount)), tips: sum(g.map((p) => p.tip)) })).sort((a, b) => b.amount - a.amount),
    types: group(list, (x) => x.type).map(([type, g]) => ({ type, count: new Set(g.map((x) => x.b.orderId)).size, amount: sum(g.map((x) => x.b.total)) })).sort((a, b) => b.amount - a.amount),
    staff: group(list, (x) => x.b.waiterId).map(([userId, g]) => ({ userId, name: g[0]?.waiter ?? '', count: new Set(g.map((x) => x.b.orderId)).size, amount: sum(g.map((x) => x.b.total)) })).sort((a, b) => b.amount - a.amount),
    cash: { ...c, expected, counted: sum(closed.map((s) => s.counted ?? 0)), difference: sum(closed.map((s) => (s.counted ?? 0) - (s.expected ?? 0))) },
    expenses: [...Map.groupBy(moves.filter((m) => m.kind === 'expense'), (m) => m.category)].map(([category, g]) => ({ category, amount: sum(g.map((m) => Math.abs(m.amount))) })),
    accountCharges: sum(ledger.filter((x) => x.l.kind === 'charge').map((x) => x.l.amount)), accountCollections: -sum(ledger.filter((x) => x.l.kind === 'payment').map((x) => x.l.amount)) || 0,
    firstBill: list[0]?.b.number ?? null, lastBill: list.at(-1)?.b.number ?? null,
  };
}

export function openCash(ctx: Ctx, input: z.output<typeof zOpenSession>): void {
  must(ctx.db.select().from(registers).where(and(eq(registers.id, input.registerId), isNull(registers.archivedAt))).get(), 'register');
  if (openSessionOf(ctx, input.registerId)) throw conflict('SESSION_OPEN');
  ctx.db.insert(cashSessions).values({ id: input.id, registerId: input.registerId, openedBy: must(ctx.user, 'user').id, openedAt: ctx.now, openingFloat: input.openingFloat, businessDate: ctx.businessDate }).run();
  ctx.app.fiscal.cashMoved(ctx, { kind: 'opening', id: input.id, amount: input.openingFloat });
  ctx.audit('cash.open', 'cash_session', input.id, { amount: input.openingFloat });
  ctx.emit('cash');
}
const openRow = (ctx: Ctx, id: string) => {
  const s = must(ctx.db.select().from(cashSessions).where(eq(cashSessions.id, id)).get(), 'cash_session');
  if (s.closedAt) throw conflict('SESSION_CLOSED');
  return s;
};
export function moveCash(ctx: Ctx, sessionId: string, input: z.output<typeof zCashMovement>): void {
  openRow(ctx, sessionId);
  const amount = input.kind === 'in' ? input.amount : -input.amount;
  const added = ctx.db.insert(cashMovements).values({ id: input.id, sessionId, kind: input.kind, amount, category: input.category, note: input.note, userId: ctx.user?.id ?? null, at: ctx.now, businessDate: ctx.businessDate }).onConflictDoNothing().run();
  if (added.changes) ctx.app.fiscal.cashMoved(ctx, { kind: 'movement', id: input.id, amount });
  ctx.audit(`cash.${input.kind}`, 'cash_session', sessionId, { amount: input.amount, category: input.category, note: input.note });
  ctx.emit('cash');
}
export function closeCash(ctx: Ctx, id: string, input: z.output<typeof zCloseSession>): { expected: number; difference: number } {
  openRow(ctx, id);
  const { expected } = summarize(ctx, { sessionId: id }).cash;
  ctx.db.update(cashSessions).set({ closedAt: ctx.now, closedBy: ctx.user?.id ?? null, expected, counted: input.counted, countDetail: input.countDetail, note: input.note }).where(eq(cashSessions.id, id)).run();
  ctx.app.fiscal.cashMoved(ctx, { kind: 'difference', id, amount: input.counted - expected });
  ctx.audit('cash.close', 'cash_session', id, { expected, counted: input.counted, difference: input.counted - expected });
  ctx.emit('cash');
  return { expected, difference: input.counted - expected };
}
export function sessionView(ctx: Ctx, id: string): SessionView {
  const { db } = ctx;
  const s = must(db.select().from(cashSessions).where(eq(cashSessions.id, id)).get(), 'cash_session');
  const name = (uid: string | null) => (uid ? (db.select({ n: users.name }).from(users).where(eq(users.id, uid)).get()?.n ?? null) : null);
  const summary = summarize(ctx, { sessionId: id });
  return {
    id: s.id, registerId: s.registerId, registerName: db.select({ n: registers.name }).from(registers).where(eq(registers.id, s.registerId)).get()?.n ?? '', openedAt: s.openedAt, openedBy: name(s.openedBy), openingFloat: s.openingFloat, closedAt: s.closedAt, closedBy: name(s.closedBy), counted: s.counted, expected: s.expected ?? summary.cash.expected,
    movements: db.select({ m: cashMovements, user: users.name }).from(cashMovements).leftJoin(users, eq(users.id, cashMovements.userId)).where(eq(cashMovements.sessionId, id)).orderBy(desc(cashMovements.at)).all().map(({ m, user }) => ({ id: m.id, kind: m.kind, amount: Math.abs(m.amount), category: m.category, note: m.note, at: m.at, userName: user })),
    summary,
  };
}

const lastClosure = (ctx: Ctx) => ctx.db.select().from(dayClosures).orderBy(desc(dayClosures.zNumber)).get() ?? null;
export function dayView(ctx: Ctx): DayView {
  const { db } = ctx;
  const last = lastClosure(ctx);
  const from = last?.toAt ?? 0;
  const sessions = db.select({ s: cashSessions, name: registers.name }).from(cashSessions).innerJoin(registers, eq(registers.id, cashSessions.registerId)).where(isNull(cashSessions.closureId)).orderBy(asc(cashSessions.openedAt)).all();
  const first = db.select({ at: sql<number | null>`min(${orders.openedAt})` }).from(orders).where(gt(orders.openedAt, from)).get()?.at;
  return {
    businessDate: ctx.businessDate, fromAt: last?.toAt ?? first ?? ctx.now, training: ctx.app.fiscal.training, summary: summarize(ctx, { from, to: ctx.now, training: ctx.app.fiscal.training }),
    sessions: sessions.map(({ s, name }) => ({ id: s.id, registerName: name, openedAt: s.openedAt, closedAt: s.closedAt, expected: s.expected, counted: s.counted })),
    issues: {
      openSessions: sessions.filter((x) => !x.s.closedAt).length, openOrders: openOrders(ctx.app).map((o) => ({ id: o.id, title: o.title, total: o.total })), fiscalPending: ctx.app.fiscal.pendingCount(),
      printProblems: db.select({ n: sql<number>`count(*)` }).from(printJobs).where(and(inArray(printJobs.state, ['queued', 'failed']), gt(printJobs.createdAt, from), ne(printJobs.kind, 'test'))).get()?.n ?? 0,
      courierCash: sum(db.select({ id: couriers.id }).from(couriers).all().map((c) => cashWith(unsettled(ctx, c.id)))),
    },
    last: last ? { zNumber: last.zNumber, businessDate: last.businessDate, toAt: last.toAt } : null,
  };
}

/** Gün sonu: numarası boşluksuz ilerler, kaydı bir daha değişmez. */
export function closeDay(ctx: Ctx, input: z.output<typeof zDayClose>): { id: string; zNumber: number } {
  const { db } = ctx;
  const known = db.select().from(dayClosures).where(eq(dayClosures.id, input.id)).get();
  if (known) return { id: known.id, zNumber: known.zNumber };
  const day = dayView(ctx);
  if (day.issues.openSessions) throw conflict('SESSIONS_OPEN');
  if (day.issues.openOrders.length && !input.carryOpen) throw conflict('ORDERS_OPEN', { count: day.issues.openOrders.length });
  const last = lastClosure(ctx);
  const row = db.insert(dayClosures).values({ id: input.id, zNumber: ctx.next('z'), businessDate: ctx.businessDate, fromAt: day.fromAt, toAt: ctx.now, summary: day.summary, closedBy: ctx.user?.id ?? null, createdAt: ctx.now, training: day.training }).returning().get();
  db.update(cashSessions).set({ closureId: row.id }).where(isNull(cashSessions.closureId)).run();
  ctx.audit('day.close', 'day_closure', row.id, { z: row.zNumber, net: day.summary.net });
  ctx.emit('cash');
  ctx.app.fiscal.dayClosed(ctx, row, last?.toAt ?? 0);
  if (input.print) printSummary(ctx, { title: 'z', zNumber: row.zNumber, from: row.fromAt, to: row.toAt, summary: row.summary, training: row.training });
  ctx.after(() => ctx.app.backup.soon('day_close'));
  return { id: row.id, zNumber: row.zNumber };
}
export function printSummary(ctx: Ctx, d: Omit<Parameters<typeof summaryDocument>[2], 'by'>): boolean {
  const target = receiptPrinter(ctx);
  if (!target) return false;
  ctx.app.printing.enqueue(ctx, { printerId: target, kind: 'z', dedupeKey: `z:${newId()}`, document: summaryDocument(ctx.app, formatter(ctx.app), { ...d, by: ctx.user?.name ?? null }) });
  return true;
}
