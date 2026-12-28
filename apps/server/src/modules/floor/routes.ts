import { zArea, zFloorPlan, zIdList } from '@qr/contracts';
import { and, eq, inArray, isNull, notInArray } from 'drizzle-orm';
import { z } from 'zod';
import type { Ctx } from '../../kernel/app.ts';
import { token } from '../../kernel/crypto.ts';
import { conflict, must } from '../../kernel/errors.ts';
import type { Router } from '../../kernel/http.ts';
import { orders } from '../orders/schema.ts';
import { areas, decor, tables } from './schema.ts';
import { floorView } from './service.ts';

export const qrToken = () => token(9);
function ensureFree(ctx: Ctx, tableIds: string[]): void {
  if (!tableIds.length) return;
  const busy = ctx.db.select({ name: orders.tableName, tableId: orders.tableId }).from(orders).where(and(eq(orders.status, 'open'), inArray(orders.tableId, tableIds))).get();
  if (busy) throw conflict('TABLE_HAS_ORDER', { table: busy.name ?? '', tableId: busy.tableId ?? '' });
}

export function floorRoutes(r: Router): void {
  const manage = { perm: 'floor.manage' } as const;
  r.get('/floor', {}, () => floorView(r.app));

  r.put('/areas/:id', manage, zArea, (ctx, { body, params }) => {
    const id = params.id as string;
    ctx.db.insert(areas).values({ id, ...body }).onConflictDoUpdate({ target: areas.id, set: { ...body, archivedAt: null } }).run();
    ctx.audit('area.save', 'area', id, { name: body.name });
    ctx.emit('floor');
    return { id };
  });
  r.put('/areas-order', manage, zIdList, (ctx, { body }) => {
    body.ids.forEach((id, sort) => ctx.db.update(areas).set({ sort }).where(eq(areas.id, id)).run());
    ctx.emit('floor');
  });
  r.delete('/areas/:id', manage, (ctx, { params }) => {
    const id = params.id as string;
    const mine = ctx.db.select({ id: tables.id }).from(tables).where(and(eq(tables.areaId, id), isNull(tables.archivedAt))).all().map((t) => t.id);
    ensureFree(ctx, mine);
    ctx.db.update(tables).set({ archivedAt: ctx.now, joinedToId: null }).where(eq(tables.areaId, id)).run();
    must(ctx.db.update(areas).set({ archivedAt: ctx.now }).where(eq(areas.id, id)).returning({ id: areas.id }).get(), 'area');
    ctx.audit('area.delete', 'area', id);
    ctx.emit('floor');
  });

  r.put('/areas/:id/plan', manage, zFloorPlan, (ctx, { body, params }) => {
    const areaId = params.id as string;
    must(ctx.db.update(areas).set({ width: body.width, height: body.height }).where(eq(areas.id, areaId)).returning({ id: areas.id }).get(), 'area');
    const names = body.tables.map((t) => t.name.toLocaleLowerCase());
    const twice = body.tables.find((t, i) => names.indexOf(t.name.toLocaleLowerCase()) !== i);
    if (twice) throw conflict('TABLE_NAME_TWICE', { table: twice.name, tableId: twice.id });
    const keep = body.tables.map((t) => t.id);
    const removed = ctx.db.select({ id: tables.id }).from(tables).where(and(eq(tables.areaId, areaId), isNull(tables.archivedAt), notInArray(tables.id, keep))).all().map((t) => t.id);
    ensureFree(ctx, removed);
    if (removed.length) {
      ctx.db.update(tables).set({ archivedAt: ctx.now, joinedToId: null }).where(inArray(tables.id, removed)).run();
      ctx.db.update(tables).set({ joinedToId: null }).where(inArray(tables.joinedToId, removed)).run();
    }
    for (const t of body.tables) {
      const set = { ...t, areaId, archivedAt: null };
      ctx.db.insert(tables).values({ ...set, qrToken: qrToken() }).onConflictDoUpdate({ target: tables.id, set }).run();
      ctx.db.update(orders).set({ tableName: t.name }).where(and(eq(orders.tableId, t.id), eq(orders.status, 'open'))).run();
    }
    ctx.db.delete(decor).where(eq(decor.areaId, areaId)).run();
    if (body.decor.length) ctx.db.insert(decor).values(body.decor.map((d) => ({ ...d, areaId }))).run();
    ctx.audit('floor.save', 'area', areaId, { tables: body.tables.length });
    ctx.emit('floor');
  });
  r.get('/tables/qr', manage, (ctx) => ctx.db.select({ id: tables.id, areaId: tables.areaId, name: tables.name, qrToken: tables.qrToken }).from(tables).where(isNull(tables.archivedAt)).all());
  r.post('/tables/qr/renew', manage, z.object({ tableIds: z.array(z.string()).min(1) }), (ctx, { body }) => {
    for (const id of body.tableIds) ctx.db.update(tables).set({ qrToken: qrToken() }).where(eq(tables.id, id)).run();
    ctx.audit('table.qr_renew', 'table', null, { tables: body.tableIds.length });
    ctx.emit('floor');
  });
}
