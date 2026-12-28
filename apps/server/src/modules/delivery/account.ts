import type { CourierAccount, zSettleCourier } from '@ubipos/contracts';
import { sum } from '@ubipos/core';
import { and, desc, eq, isNotNull, isNull } from 'drizzle-orm';
import type { z } from 'zod';
import type { Ctx } from '../../kernel/app.ts';
import { conflict, must } from '../../kernel/errors.ts';
import { users } from '../auth/schema.ts';
import { bills, payments } from '../billing/schema.ts';
import { cashMovements } from '../cash/schema.ts';
import { currentSession } from '../cash/session.ts';
import { orders } from '../orders/schema.ts';
import { couriers, courierSettlements, deliveries } from './schema.ts';

/** Bu teslimatın parası kasaya girdi mi. */
export const courierSettled = (ctx: Pick<Ctx, 'db'>, orderId: string): boolean => !!ctx.db.select({ id: deliveries.settlementId }).from(deliveries).where(and(eq(deliveries.orderId, orderId), isNotNull(deliveries.settlementId))).get();

export const getCourier = (ctx: Pick<Ctx, 'db'>, id: string) => must(ctx.db.select().from(couriers).where(eq(couriers.id, id)).get(), 'courier');

/** Hesabı kapanmamış teslimatlar ve kuryenin yanındaki nakit. Düzeltilen ödeme eksi satırıyla düşer. */
export function unsettled(ctx: Pick<Ctx, 'db'>, courierId: string) {
  const rows = ctx.db.select({ d: deliveries, number: orders.number }).from(deliveries).innerJoin(orders, eq(orders.id, deliveries.orderId))
    .where(and(eq(deliveries.courierId, courierId), isNull(deliveries.settlementId), eq(deliveries.status, 'delivered'), eq(orders.status, 'closed'))).orderBy(desc(deliveries.deliveredAt)).all();
  const paid = Map.groupBy(ctx.db.select({ orderId: bills.orderId, p: payments }).from(payments).innerJoin(bills, eq(bills.id, payments.billId)).innerJoin(deliveries, eq(deliveries.orderId, bills.orderId))
    .where(and(eq(payments.courierId, courierId), isNull(deliveries.settlementId))).all(), (x) => x.orderId);
  return rows.map(({ d, number }) => {
    const ps = (paid.get(d.orderId) ?? []).map((x) => x.p);
    const cash = sum(ps.filter((p) => p.kind === 'cash').map((p) => p.amount + p.tip));
    const other = [...Map.groupBy(ps.filter((p) => p.kind !== 'cash'), (p) => p.methodName)].map(([name, g]) => ({ name, amount: sum(g.map((p) => p.amount + p.tip)) })).find((x) => x.amount !== 0);
    return { orderId: d.orderId, number, name: d.customerName, deliveredAt: d.deliveredAt, method: cash ? (ps.find((p) => p.kind === 'cash')?.methodName ?? null) : (other?.name ?? null), amount: cash || (other?.amount ?? 0), cash: cash !== 0 };
  });
}
export const cashWith = (items: ReturnType<typeof unsettled>): number => sum(items.filter((i) => i.cash).map((i) => i.amount));

export function courierAccount(ctx: Ctx, courierId: string): CourierAccount {
  const c = getCourier(ctx, courierId);
  const items = unsettled(ctx, courierId);
  return {
    courier: { id: c.id, name: c.name }, expected: cashWith(items), sessionOpen: !!currentSession(ctx), items,
    history: ctx.db.select({ s: courierSettlements, user: users.name }).from(courierSettlements).leftJoin(users, eq(users.id, courierSettlements.userId)).where(eq(courierSettlements.courierId, courierId)).orderBy(desc(courierSettlements.at)).limit(10).all()
      .map(({ s, user }) => ({ id: s.id, at: s.at, expected: s.expected, received: s.received, note: s.note, userName: user })),
  };
}

/** Kuryenin getirdiği nakdi açık kasaya yazar. Teslimatlar bir kez kapanır; fark hesapta görünür kalır. */
export function settleCourier(ctx: Ctx, courierId: string, input: z.output<typeof zSettleCourier>): { difference: number } {
  const known = ctx.db.select().from(courierSettlements).where(eq(courierSettlements.id, input.id)).get();
  if (known) return { difference: known.received - known.expected };
  const c = getCourier(ctx, courierId);
  const items = unsettled(ctx, courierId);
  if (!items.length) throw conflict('NOTHING_TO_SETTLE', { name: c.name });
  const expected = cashWith(items);
  if (expected !== input.expected) throw conflict('TOTAL_CHANGED', { total: expected });
  const session = currentSession(ctx);
  if (!session && (expected || input.received)) throw conflict('SESSION_NEEDED');
  const difference = input.received - expected;
  ctx.db.insert(courierSettlements).values({ id: input.id, courierId, expected, received: input.received, sessionId: session?.id ?? null, userId: ctx.user?.id ?? null, note: input.note, at: ctx.now, businessDate: ctx.businessDate }).run();
  for (const i of items) ctx.db.update(deliveries).set({ settlementId: input.id }).where(eq(deliveries.orderId, i.orderId)).run();
  if (session && input.received) {
    ctx.db.insert(cashMovements).values({ id: input.id, sessionId: session.id, kind: 'courier', amount: input.received, note: [c.name, input.note].filter(Boolean).join(', '), userId: ctx.user?.id ?? null, at: ctx.now, businessDate: ctx.businessDate }).run();
  }
  ctx.app.fiscal.cashMoved(ctx, { kind: 'difference', id: input.id, amount: difference });
  ctx.audit('courier.settle', 'courier', courierId, { name: c.name, expected, received: input.received, difference });
  ctx.emit('cash');
  ctx.emit('delivery');
  return { difference };
}
