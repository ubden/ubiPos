import { zId } from '@ubipos/contracts';
import { TICKET_STATUSES } from '@ubipos/core';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { must } from '../../kernel/errors.ts';
import { type Router, zEmpty } from '../../kernel/http.ts';
import { orders } from '../orders/schema.ts';
import { kitchenTickets } from './schema.ts';
import { kitchenView, moveTicket, printTicket } from './service.ts';

export function kitchenRoutes(r: Router): void {
  const view = { perm: 'kitchen.view' } as const;
  r.get('/kitchen', view, (ctx, { query }) => kitchenView(ctx, query.station || ctx.device?.stationId || undefined));
  r.post('/kitchen/tickets/:id/status', { anyPerm: ['kitchen.view', 'orders.take'] }, z.object({ to: z.enum(TICKET_STATUSES) }), (ctx, { body, params }) => {
    moveTicket(ctx, params.id as string, body.to);
  });
  r.post('/kitchen/tickets/:id/items/:lineId', view, z.object({ done: z.boolean() }), (ctx, { body, params }) => {
    const t = must(ctx.db.select().from(kitchenTickets).where(eq(kitchenTickets.id, params.id as string)).get(), 'ticket');
    const items = t.items.map((i) => (i.lineId === zId.parse(params.lineId) ? { ...i, done: body.done } : i));
    ctx.db.update(kitchenTickets).set({ items }).where(eq(kitchenTickets.id, t.id)).run();
    // Son kalem de bitince fiş kendiliğinden hazır olur.
    if ((t.status === 'new' || t.status === 'preparing') && items.every((i) => i.done || (i.voided ?? 0) >= i.qty)) moveTicket(ctx, t.id, 'ready');
    else if (t.status === 'new' && body.done) moveTicket(ctx, t.id, 'preparing');
    else ctx.emit('kitchen');
  });
  r.post('/kitchen/tickets/:id/reprint', view, zEmpty, (ctx, { params }) => {
    const t = must(ctx.db.select().from(kitchenTickets).where(eq(kitchenTickets.id, params.id as string)).get(), 'ticket');
    printTicket(ctx, must(ctx.db.select().from(orders).where(eq(orders.id, t.orderId)).get(), 'order'), t, true);
    ctx.audit('ticket.reprint', 'ticket', t.id, { title: t.title });
  });
}
