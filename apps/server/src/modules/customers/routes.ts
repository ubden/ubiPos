import { zCollect, zCustomer } from '@ubipos/contracts';
import type { Router } from '../../kernel/http.ts';
import { collect, customerView, eraseCustomer, saveCustomer, searchCustomers } from './service.ts';

export function customerRoutes(r: Router): void {
  const id = (p: Record<string, string>) => p.id as string;
  const view = { anyPerm: ['customers.view', 'delivery.manage', 'reservations.manage', 'billing.pay'] } as { anyPerm: ('customers.view' | 'delivery.manage' | 'reservations.manage' | 'billing.pay')[] };
  r.get('/customers', view, (ctx, { query }) => searchCustomers(ctx, query.q, { debtors: query.debtors === '1' }));
  r.get('/customers/:id', view, (ctx, { params }) => customerView(ctx, id(params)));
  r.put('/customers/:id', { anyPerm: ['customers.manage', 'delivery.manage'] }, zCustomer, (ctx, { body, params }) => {
    saveCustomer(ctx, id(params), body);
    return customerView(ctx, id(params));
  });
  r.post('/customers/:id/collect', { perm: 'billing.pay' }, zCollect, (ctx, { body, params }) => {
    collect(ctx, id(params), body);
    return customerView(ctx, id(params));
  });
  r.delete('/customers/:id', { perm: 'customers.manage' }, (ctx, { params }) => eraseCustomer(ctx, id(params)));
  r.get('/customers/:id/export', { perm: 'customers.manage' }, (ctx, { params, reply }) => {
    reply.header('content-disposition', `attachment; filename="customer-${id(params)}.json"`);
    return customerView(ctx, id(params));
  });
}
