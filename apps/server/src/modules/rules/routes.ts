import { zRule } from '@ubipos/contracts';
import { asc, eq, isNull } from 'drizzle-orm';
import { must } from '../../kernel/errors.ts';
import type { Router } from '../../kernel/http.ts';
import { printers } from '../../integrations/printing/schema.ts';
import { roles } from '../auth/schema.ts';
import { rules } from './schema.ts';

const manage = { perm: 'settings.manage' } as const;
export function ruleRoutes(r: Router): void {
  const { app } = r;
  const { db } = app;
  r.get('/rules', manage, () => ({
    ...app.rules.view(),
    roles: db.select({ id: roles.id, name: roles.name }).from(roles).orderBy(asc(roles.sort)).all(),
    printers: db.select({ id: printers.id, name: printers.name }).from(printers).where(isNull(printers.archivedAt)).all(),
  }));
  r.put('/rules/:id', manage, zRule, (ctx, { body, params }) => {
    const id = params.id as string;
    const old = db.select().from(rules).where(eq(rules.id, id)).get();
    db.insert(rules).values({ id, ...body, createdAt: ctx.now, updatedAt: ctx.now }).onConflictDoUpdate({ target: rules.id, set: { ...body, updatedAt: ctx.now } }).run();
    app.rules.reload();
    ctx.audit('rule.save', 'rule', id, { rule: body.trigger, action: body.action, active: body.active });
    ctx.emit('rules');
    // Saatli indirim, düğmelerdeki fiyatı da değiştirir.
    if (body.trigger === 'happy_hour' || old?.trigger === 'happy_hour') ctx.emit('catalog');
    return { id };
  });
  r.delete('/rules/:id', manage, (ctx, { params }) => {
    const old = must(db.delete(rules).where(eq(rules.id, params.id as string)).returning().get(), 'rule');
    app.rules.reload();
    ctx.audit('rule.delete', 'rule', old.id, { rule: old.trigger, action: old.action });
    ctx.emit('rules');
    if (old.trigger === 'happy_hour') ctx.emit('catalog');
  });
  /** Kaydetmeden dener; yalnız haber veren işler denenir. */
  r.post('/rules/try', manage, zRule, (ctx, { body }) => ({ error: app.rules.tryOut(ctx, body) }));
}
