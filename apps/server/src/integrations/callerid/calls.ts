import { CARD_MS, type CallSourceId, type CallView } from '@ubipos/contracts';
import { and, desc, eq, gt, isNull, lt } from 'drizzle-orm';
import type { App, Ctx } from '../../kernel/app.ts';
import { must } from '../../kernel/errors.ts';
import { calls } from '../../modules/customers/schema.ts';
import { customerView, findByPhone } from '../../modules/customers/service.ts';
import { dispatchRoles } from '../../modules/delivery/roles.ts';
import { getOrder } from '../../modules/orders/service.ts';

export type CallRow = typeof calls.$inferSelect;

/** Arayan kartı: kim, nerede oturuyor, en son ne istemiş. Listede yalnız ad yeter (`brief`). */
export function callView(ctx: Ctx, c: CallRow, brief = false): CallView {
  // Kişi arama sırasında kayıtlı değilse sonradan eklenmiş olabilir.
  const id = c.customerId ?? (c.normalized ? findByPhone(ctx, c.normalized) : null);
  const v = id ? customerView(ctx, id) : null;
  const last = brief ? undefined : v?.orders.find((o) => o.items);
  const address = v?.addresses.find((a) => a.isDefault) ?? v?.addresses[0];
  return {
    id: c.id, source: c.source as CallSourceId, line: c.line, number: c.number, name: c.name, status: c.status, at: c.at, handledAt: c.handledAt, orderId: c.orderId,
    customer: v ? { id: v.id, name: v.name, blocked: v.blocked, note: v.note, address: address ? [address.text, address.district].filter(Boolean).join(', ') : '', lastOrder: last ? { id: last.id, at: last.openedAt, total: last.total, items: last.items } : null } : null,
  };
}
export const announce = (ctx: Ctx, c: CallRow): void => ctx.emit('calls', c.id, { type: 'call', data: callView(ctx, c), to: dispatchRoles(ctx) });

export function recentCalls(ctx: Ctx, opts: { live?: boolean } = {}): CallView[] {
  // Kartı duran aramalar: ilgilenilmemiş ve yeni. Kapanan arama da bir süre durur, sipariş konuşma bitince yazılabilir.
  if (opts.live) return ctx.db.select().from(calls).where(and(isNull(calls.handledAt), gt(calls.at, ctx.now - CARD_MS))).orderBy(desc(calls.at)).limit(4).all().map((c) => callView(ctx, c));
  return ctx.db.select().from(calls).orderBy(desc(calls.at)).limit(100).all().map((c) => callView(ctx, c, true));
}

/** Aramayla ilgilenildi: kart diğer kasalarda da kapanır. */
export function handleCall(ctx: Ctx, id: string, orderId?: string): void {
  const old = must(ctx.db.select().from(calls).where(eq(calls.id, id)).get(), 'call');
  const customerId = orderId ? getOrder(ctx, orderId).customerId : null;
  const c = ctx.db.update(calls).set({ handledAt: old.handledAt ?? ctx.now, handledBy: old.handledBy ?? ctx.user?.id ?? null, ...(orderId ? { orderId } : {}), ...(customerId ? { customerId } : {}) }).where(eq(calls.id, id)).returning().get();
  announce(ctx, c);
}

/** Saklama süresi dolan aramalar silinir. */
export function forgetCalls(app: App, now = Date.now()): number {
  return app.db.delete(calls).where(lt(calls.at, now - app.settings.get('privacy').callRetentionDays * 86_400_000)).run().changes;
}
