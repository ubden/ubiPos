import {
  zAddLines, zComp, zFire, zId, zJoin, zLineDiscount, zMove, zOpenOrder, zOrderDiscount, zSend, zUpdateLine, zUpdateOrder, zVoid,
} from '@ubipos/contracts';
import { and, eq, isNull } from 'drizzle-orm';
import { z } from 'zod';
import { conflict, must } from '../../kernel/errors.ts';
import { type Router, zEmpty } from '../../kernel/http.ts';
import { customers } from '../customers/schema.ts';
import { serviceCalls } from '../guest/schema.ts';
import { printPreBill } from '../billing/print.ts';
import { seatedByStaff } from '../reservations/hooks.ts';
import { orderLines } from './schema.ts';
import {
  addLines, cancelOrder, compLine, discountLine, fire, getLine, getOrder, joinTables, moveOrder, openForEdit, openOrder, openOrders, orderView, resolveLine, sendLines, touch, unjoinTable, voidLine,
} from './service.ts';

export function orderRoutes(r: Router): void {
  const { app } = r;
  const take = { perm: 'orders.take' } as const;
  const id = (p: Record<string, string>) => p.id as string;

  r.get('/orders/open', { anyPerm: ['orders.take', 'billing.pay', 'delivery.manage'] }, () => openOrders(app));
  r.get('/orders/:id', { anyPerm: ['orders.take', 'billing.pay', 'delivery.manage'] }, (_ctx, { params }) => orderView(app, id(params)));

  r.post('/orders', take, zOpenOrder, (ctx, { body }) => orderView(app, openOrder(ctx, body).id));
  r.patch('/orders/:id', take, zUpdateOrder, (ctx, { body, params }) => {
    const o = openForEdit(ctx, id(params));
    const { billRequested, customerId, ...rest } = body;
    const customer = customerId ? must(ctx.db.select().from(customers).where(eq(customers.id, customerId)).get(), 'customer') : null;
    if (billRequested === false && o.tableId) ctx.db.update(serviceCalls).set({ answeredAt: ctx.now }).where(and(eq(serviceCalls.tableId, o.tableId), eq(serviceCalls.kind, 'bill'), isNull(serviceCalls.answeredAt))).run();
    touch(ctx, o, {
      ...rest, ...(billRequested === undefined ? {} : { billRequestedAt: billRequested ? ctx.now : null }),
      ...(customerId === undefined ? {} : { customerId, ...(customer?.discountBp && !o.discount ? { discount: { kind: 'percent' as const, bp: customer.discountBp } } : {}) }),
    });
    return orderView(app, o.id);
  });
  r.post('/orders/:id/lines', take, zAddLines, (ctx, { body, params }) => {
    const o = openForEdit(ctx, id(params));
    addLines(ctx, o, body.lines);
    return orderView(app, o.id);
  });
  r.patch('/orders/:id/lines/:line', take, zUpdateLine, (ctx, { body, params }) => {
    const o = openForEdit(ctx, id(params));
    const l = getLine(ctx, o, params.line as string);
    if (l.status !== 'draft') throw conflict('LINE_SENT');
    const set: Partial<typeof l> = { ...(body.qty ? { qty: body.qty } : {}), ...(body.note !== undefined ? { note: body.note } : {}), ...(body.course ? { course: body.course } : {}) };
    if ((body.portionId || body.modifiers) && l.productId) {
      const x = resolveLine(ctx, { productId: l.productId, portionId: body.portionId ?? l.portionId ?? undefined, modifiers: body.modifiers ?? l.modifiers.map((m) => ({ id: m.id, qty: m.qty })), price: l.unitPrice }, o.type);
      Object.assign(set, { portionId: x.portion.id, portionName: x.portion.name, portionFactor: x.portion.factor, unitPrice: x.unitPrice, listPrice: x.listPrice, modifiers: x.modifiers });
    }
    ctx.db.update(orderLines).set(set).where(eq(orderLines.id, l.id)).run();
    touch(ctx, o);
    return orderView(app, o.id);
  });
  r.post('/orders/:id/send', take, zSend, (ctx, { body, params }) => {
    const o = openForEdit(ctx, id(params));
    sendLines(ctx, o, { ...body, ownFirst: true });
    return orderView(app, o.id);
  });
  r.post('/orders/:id/fire', take, zFire, (ctx, { body, params }) => {
    const o = openForEdit(ctx, id(params));
    fire(ctx, o, body.course);
    return orderView(app, o.id);
  });
  r.post('/orders/:id/lines/:line/void', take, zVoid, (ctx, { body, params }) => {
    const o = openForEdit(ctx, id(params));
    voidLine(ctx, o, params.line as string, body.reason, body.qty);
    return orderView(app, o.id);
  });
  r.post('/orders/:id/lines/:line/comp', take, zComp, (ctx, { body, params }) => {
    const o = openForEdit(ctx, id(params));
    compLine(ctx, o, params.line as string, true, body.reason, body.qty);
    return orderView(app, o.id);
  });
  r.delete('/orders/:id/lines/:line/comp', take, (ctx, { params }) => {
    const o = openForEdit(ctx, id(params));
    compLine(ctx, o, params.line as string, false, '');
    return orderView(app, o.id);
  });
  r.post('/orders/:id/lines/:line/discount', take, zLineDiscount, (ctx, { body, params }) => {
    const o = openForEdit(ctx, id(params));
    discountLine(ctx, o, params.line as string, body.amount, body.reason);
    return orderView(app, o.id);
  });
  r.post('/orders/:id/discount', { anyPerm: ['orders.take', 'billing.pay'] }, zOrderDiscount, (ctx, { body, params }) => {
    ctx.require('orders.discount');
    const o = openForEdit(ctx, id(params));
    touch(ctx, o, { discount: body.discount, discountReason: body.reason || null });
    ctx.audit('order.discount', 'order', o.id, { number: o.number, discount: body.discount, reason: body.reason });
    return orderView(app, o.id);
  });
  r.post('/orders/:id/move', take, zMove, (ctx, { body, params }) => orderView(app, moveOrder(ctx, openForEdit(ctx, id(params)), body).id));
  r.post('/orders/:id/join', take, zJoin, (ctx, { body, params }) => {
    const o = openForEdit(ctx, id(params));
    joinTables(ctx, o, body.tableIds);
    return orderView(app, o.id);
  });
  r.post('/tables/:id/unjoin', take, zEmpty, (ctx, { params }) => unjoinTable(ctx, id(params)));
  r.post('/orders/:id/cancel', take, z.object({ reason: z.string().trim().min(1).max(200) }), (ctx, { body, params }) => {
    // Ekrandan çıkınca boş adisyon '-' nedeniyle kapanır; oturtulan ama henüz sipariş vermeyen misafirin masası dolu kalmalı.
    if (body.reason === '-' && seatedByStaff(ctx, id(params))) return;
    cancelOrder(ctx, openForEdit(ctx, id(params)), body.reason);
  });
  r.post('/orders/:id/pre-bill', { anyPerm: ['orders.take', 'billing.pay'] }, z.object({ printerId: zId.optional() }), (ctx, { body, params }) => {
    const o = getOrder(ctx, id(params));
    const printed = printPreBill(ctx, o, body.printerId);
    if (o.status === 'open') touch(ctx, o, { billRequestedAt: ctx.now });
    return { printed };
  });
}
