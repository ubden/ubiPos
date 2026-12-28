import { zAssign, zCourier, zDeliver, zEditDelivery, zMoveDelivery, zNewDelivery, zReturnDelivery, zSettleCourier } from '@ubipos/contracts';
import { type Router, zEmpty } from '../../kernel/http.ts';
import { courierAccount, settleCourier } from './account.ts';
import { assign, board, createDelivery, deliver, editDelivery, lookup, move, printSlip, returnDelivery, saveCourier } from './service.ts';

export function deliveryRoutes(r: Router): void {
  const guard = { perm: 'delivery.manage' } as const;
  const id = (p: Record<string, string>) => p.id as string;

  r.get('/deliveries', guard, (ctx) => board(ctx));
  r.get('/deliveries/lookup', guard, (ctx, { query }) => {
    ctx.require('orders.take');
    return lookup(ctx, query);
  });
  r.put('/deliveries/:id', guard, zNewDelivery, (ctx, { body, params }) => createDelivery(ctx, id(params), body));
  r.patch('/deliveries/:id', guard, zEditDelivery, (ctx, { body, params }) => editDelivery(ctx, id(params), body));
  r.post('/deliveries/assign', guard, zAssign, (ctx, { body }) => assign(ctx, body));
  r.post('/deliveries/:id/move', guard, zMoveDelivery, (ctx, { body, params }) => move(ctx, id(params), body.status));
  r.action('POST', '/deliveries/:id/deliver', guard, zDeliver, async (ctx, { body, params }) => deliver(ctx, id(params), body));
  r.post('/deliveries/:id/return', guard, zReturnDelivery, (ctx, { body, params }) => returnDelivery(ctx, id(params), body.reason));
  r.post('/deliveries/:id/print', guard, zEmpty, (ctx, { params }) => {
    ctx.require('orders.take');
    return { printed: printSlip(ctx, id(params)) };
  });

  r.put('/couriers/:id', guard, zCourier, (ctx, { body, params }) => {
    ctx.require('orders.take');
    saveCourier(ctx, id(params), body);
  });
  r.get('/couriers/:id/account', { perm: 'cash.session' }, (ctx, { params }) => courierAccount(ctx, id(params)));
  r.post('/couriers/:id/settle', { perm: 'cash.session' }, zSettleCourier, (ctx, { body, params }) => settleCourier(ctx, id(params), body));
}
