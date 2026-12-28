import { zChangeMethod, zId, zName, zRefund, zSettle } from '@ubipos/contracts';
import { asc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { AppError } from '../../kernel/errors.ts';
import type { Router } from '../../kernel/http.ts';
import { orderView } from '../orders/service.ts';
import { printBill } from './print.ts';
import { PAYMENT_KINDS, paymentMethods } from './schema.ts';
import { billList, billView, quote, refund, reversePayment, settle } from './service.ts';

/** "satır:miktar,satır:miktar" */
const zPick = z.string().transform((s) => s.split(',').filter(Boolean).map((x) => {
  const [lineId, qty] = x.split(':');
  return { lineId: zId.parse(lineId), qty: z.coerce.number().int().min(1).parse(qty) };
}));

export function billingRoutes(r: Router): void {
  const { app } = r;
  const pay = { perm: 'billing.pay' } as const;
  const id = (p: Record<string, string>) => p.id as string;

  r.get('/payment-methods', {}, (ctx) => ctx.db.select().from(paymentMethods).orderBy(asc(paymentMethods.sort)).all());
  r.put('/payment-methods/:id', { perm: 'settings.manage' }, z.object({ name: zName, kind: z.enum(PAYMENT_KINDS), opensDrawer: z.boolean().default(false), active: z.boolean().default(true), sort: z.number().int().default(0) }), (ctx, { body, params }) => {
    const old = ctx.db.select().from(paymentMethods).where(eq(paymentMethods.id, id(params))).get();
    // Türü değişen yöntem eski raporları bozar; yeni yöntem açılmalıdır.
    if (old && old.kind !== body.kind) throw new AppError('METHOD_KIND_FIXED');
    ctx.db.insert(paymentMethods).values({ id: id(params), ...body }).onConflictDoUpdate({ target: paymentMethods.id, set: body }).run();
    ctx.audit('payment_method.save', 'payment_method', id(params), body);
    ctx.emit('settings');
  });

  r.get('/orders/:id/quote', pay, (ctx, { params, query }) => quote(ctx, id(params), query.lines ? zPick.parse(query.lines) : undefined));
  r.action('POST', '/orders/:id/settle', pay, zSettle, async (ctx, { body, params }) => {
    // Kapıda alınan para yalnız teslim ekranından yazılır.
    for (const p of body.payments) delete p.courierId;
    const out = await app.fiscal.settle(ctx, id(params), body, () => settle(ctx, id(params), body));
    return { ...out, order: orderView(app, id(params)) };
  });

  r.get('/bills', { anyPerm: ['billing.pay', 'reports.sales'] }, (ctx, { query }) => billList(ctx, query));
  r.get('/bills/:id', { anyPerm: ['billing.pay', 'reports.sales'] }, (ctx, { params }) => billView(ctx, id(params)));
  r.post('/bills/:id/print', pay, z.object({ printerId: zId.optional() }), (ctx, { body, params }) => {
    ctx.audit('bill.reprint', 'bill', id(params));
    return { printed: printBill(ctx, id(params), { copy: true, printerId: body.printerId }) };
  });
  r.action('POST', '/bills/:id/refund', { perm: 'billing.refund' }, zRefund, async (ctx, { body, params }) => {
    const b = await app.fiscal.refund(ctx, id(params), body, () => refund(ctx, id(params), body));
    return billView(ctx, b.id);
  });
  r.post('/bills/:id/payments/:payment/change', pay, zChangeMethod, (ctx, { body, params }) => {
    ctx.require('billing.refund');
    reversePayment(ctx, id(params), params.payment as string, body, body.reason);
    return billView(ctx, id(params));
  });
  r.post('/bills/:id/payments/:payment/reverse', pay, z.object({ reason: z.string().max(200).default('') }), (ctx, { body, params }) => {
    ctx.require('billing.refund');
    reversePayment(ctx, id(params), params.payment as string, null, body.reason);
    return billView(ctx, id(params));
  });
}
