import { and, eq } from 'drizzle-orm';
import type { Ctx } from '../../kernel/app.ts';
import { roles, users } from '../auth/schema.ts';

/** Sipariş alabilen kişi bütün paketleri yönetir; alamayan (kurye) yalnız kendisine verilenleri görür. */
export const dispatches = (ctx: Ctx): boolean => ctx.has('orders.take') && ctx.has('delivery.manage');
/** Paketleri yöneten roller. Müşteri bilgisi taşıyan haberler (arayan numara, dönen paket) yalnız onlara gider. */
export const dispatchRoles = (ctx: Pick<Ctx, 'db'>): string[] => [...new Set(ctx.db.select({ id: roles.id, permissions: roles.permissions, owner: users.id }).from(roles).leftJoin(users, and(eq(users.roleId, roles.id), eq(users.isOwner, true))).all()
  .filter((r) => r.owner || (r.permissions.includes('delivery.manage') && r.permissions.includes('orders.take'))).map((r) => r.id))];
