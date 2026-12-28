import { type ClosureView, zCashMovement, zCloseSession, zDayClose, zId, zName, zOpenSession } from '@ubipos/contracts';
import { asc, desc, eq, isNull } from 'drizzle-orm';
import { z } from 'zod';
import { countryOf } from '../../kernel/app.ts';
import { conflict, must } from '../../kernel/errors.ts';
import { type Router, zEmpty } from '../../kernel/http.ts';
import { users } from '../auth/schema.ts';
import { cashSessions, dayClosures, registers } from './schema.ts';
import { closeCash, closeDay, dayView, moveCash, openCash, printSummary, sessionView } from './service.ts';
import { currentSession, openSessionOf } from './session.ts';

export function cashRoutes(r: Router): void {
  const id = (p: Record<string, string>) => p.id as string;
  const session = { perm: 'cash.session' } as const;
  const close = { perm: 'cash.day_close' } as const;

  r.get('/registers', {}, (ctx) => ctx.db.select().from(registers).where(isNull(registers.archivedAt)).orderBy(asc(registers.sort)).all().map((x) => ({ ...x, sessionId: openSessionOf(ctx, x.id)?.id ?? null })));
  r.put('/registers/:id', { perm: 'settings.manage' }, z.object({ name: zName, receiptPrinterId: zId.nullable().default(null), sort: z.number().int().default(0) }), (ctx, { body, params }) => {
    ctx.db.insert(registers).values({ id: id(params), ...body }).onConflictDoUpdate({ target: registers.id, set: body }).run();
    ctx.emit('settings');
    ctx.emit('cash');
  });
  r.delete('/registers/:id', { perm: 'settings.manage' }, (ctx, { params }) => {
    if (openSessionOf(ctx, id(params))) throw conflict('SESSION_OPEN');
    if (ctx.db.select().from(registers).where(isNull(registers.archivedAt)).all().length <= 1) throw conflict('LAST_REGISTER');
    ctx.db.update(registers).set({ archivedAt: ctx.now }).where(eq(registers.id, id(params))).run();
    ctx.emit('settings');
  });

  r.get('/cash/current', { anyPerm: ['cash.session', 'billing.pay'] }, (ctx) => {
    const s = currentSession(ctx);
    return { session: s ? sessionView(ctx, s.id) : null, denominations: countryOf(ctx.app).cashDenominations };
  });
  r.get('/cash/sessions/:id', session, (ctx, { params }) => sessionView(ctx, id(params)));
  r.post('/cash/sessions', session, zOpenSession, (ctx, { body }) => {
    openCash(ctx, body);
    return sessionView(ctx, body.id);
  });
  r.post('/cash/sessions/:id/movements', {}, zCashMovement, (ctx, { body, params }) => {
    ctx.require('cash.movement');
    moveCash(ctx, id(params), body);
    return sessionView(ctx, id(params));
  });
  r.post('/cash/sessions/:id/close', session, zCloseSession, (ctx, { body, params }) => closeCash(ctx, id(params), body));
  r.post('/cash/sessions/:id/print', session, zEmpty, (ctx, { params }) => {
    const s = must(ctx.db.select().from(cashSessions).where(eq(cashSessions.id, id(params))).get(), 'cash_session');
    return { printed: printSummary(ctx, { title: 'interim', zNumber: null, from: s.openedAt, to: s.closedAt ?? ctx.now, summary: sessionView(ctx, s.id).summary, training: ctx.app.fiscal.training }) };
  });

  r.get('/cash/day', close, (ctx) => dayView(ctx));
  r.post('/cash/day/print', close, zEmpty, (ctx) => {
    const d = dayView(ctx);
    return { printed: printSummary(ctx, { title: 'interim', zNumber: null, from: d.fromAt, to: ctx.now, summary: d.summary, training: d.training }) };
  });
  r.post('/cash/day/close', close, zDayClose, (ctx, { body }) => closeDay(ctx, body));
  const view = (x: { c: typeof dayClosures.$inferSelect; user: string | null }): ClosureView => ({ id: x.c.id, zNumber: x.c.zNumber, businessDate: x.c.businessDate, fromAt: x.c.fromAt, toAt: x.c.toAt, summary: x.c.summary, closedBy: x.user, training: x.c.training });
  r.get('/cash/closures', { anyPerm: ['cash.day_close', 'reports.financial'] }, (ctx) => ctx.db.select({ c: dayClosures, user: users.name }).from(dayClosures).leftJoin(users, eq(users.id, dayClosures.closedBy)).orderBy(desc(dayClosures.zNumber)).limit(400).all().map(view));
  r.post('/cash/closures/:id/print', close, zEmpty, (ctx, { params }) => {
    const c = must(ctx.db.select().from(dayClosures).where(eq(dayClosures.id, id(params))).get(), 'day_closure');
    return { printed: printSummary(ctx, { title: 'z', zNumber: c.zNumber, from: c.fromAt, to: c.toAt, summary: c.summary, training: c.training }) };
  });
}
