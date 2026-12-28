import { eq } from 'drizzle-orm';
import type { Ctx } from '../../kernel/app.ts';
import { type BillDoc, formatter } from '../../integrations/printing/documents.ts';
import { paymentMethods } from '../billing/schema.ts';
import { couriers, deliveries } from './schema.ts';

/** Paket fişinin müşteri bölümü. `due` kapıda alınacak tutardır; ödenmiş hesapta boştur. */
export function deliveryParty(ctx: Ctx, orderId: string, due: number | null): BillDoc['customer'] {
  const row = ctx.db.select({ d: deliveries, courier: couriers.name, method: paymentMethods }).from(deliveries).leftJoin(couriers, eq(couriers.id, deliveries.courierId)).leftJoin(paymentMethods, eq(paymentMethods.id, deliveries.expectedMethodId)).where(eq(deliveries.orderId, orderId)).get();
  if (!row) return null;
  const { d, courier, method } = row;
  const f = formatter(ctx.app);
  const prepaid = due === null || due <= 0 || method?.kind === 'platform';
  return {
    name: d.customerName, phone: d.phone, address: [d.address, d.district].filter(Boolean).join(', '), note: d.directions ? `${f.t('delivery.directions')}: ${d.directions}` : '',
    lines: [d.platform && [d.platform, d.platformRef].filter(Boolean).join(' '), d.promisedAt && f.t('delivery.promised', { at: f.time(d.promisedAt) }), courier && f.t('delivery.courier', { name: courier })].filter((x): x is string => !!x),
    due: prepaid ? { label: method?.kind === 'platform' && due !== null && due > 0 ? `${f.t('delivery.prepaid')} (${method.name})` : f.t('delivery.prepaid'), amount: null } : { label: method ? f.t('delivery.collectWith', { method: method.name }) : f.t('delivery.collect'), amount: due },
  };
}
