import { type Section, TEMPLATE_KINDS, type TemplateKind, type TemplatesView, zReceiptSettings, zTemplate } from '@ubipos/contracts';
import { newId } from '@ubipos/core';
import { and, asc, eq, isNull } from 'drizzle-orm';
import { z } from 'zod';
import type { Ctx } from '../../kernel/app.ts';
import { AppError } from '../../kernel/errors.ts';
import type { Router } from '../../kernel/http.ts';
import { receiptPrinter, sampleBill } from '../../modules/billing/print.ts';
import { modifierGroups, modifiers, products, stations } from '../../modules/catalog/schema.ts';
import { formatter, kitchenDocument, lookOf } from './documents.ts';

const kindOf = (p: unknown): TemplateKind => z.enum(TEMPLATE_KINDS).parse((p as { kind: string }).kind);
const zLook = z.object({ sections: zTemplate, receipt: zReceiptSettings.optional() });

function sampleKitchen(ctx: Ctx, sections: Section[]) {
  const f = formatter(ctx.app);
  const names = ctx.db.select({ name: products.name }).from(products).where(isNull(products.archivedAt)).orderBy(asc(products.sort)).limit(3).all().map((p) => p.name);
  const option = ctx.db.select({ name: modifiers.name }).from(modifiers).innerJoin(modifierGroups, eq(modifierGroups.id, modifiers.groupId)).where(and(isNull(modifierGroups.archivedAt))).limit(1).get()?.name;
  const station = ctx.db.select({ name: stations.name }).from(stations).where(isNull(stations.archivedAt)).orderBy(asc(stations.sort)).get()?.name ?? '';
  return kitchenDocument(f, {
    kind: 'order', title: '4', subtitle: '', station, number: 57, ticket: 12, type: 'dine_in', course: ctx.app.settings.get('orders').courses ? 2 : null, held: false, guests: 2, waiter: ctx.user?.name ?? null, note: f.t('sample.note'), at: ctx.now,
    items: (names.length ? names : [f.t('test.title')]).map((name, i) => ({ lineId: String(i), name, portion: null, qty: i === 0 ? 2000 : 1000, modifiers: i === 1 && option ? [option] : [], note: i === 0 ? f.t('sample.lineNote') : '' })),
  }, sections);
}

export function templateRoutes(r: Router): void {
  const { app } = r;
  const guard = { perm: 'settings.manage' } as const;
  const sample = (ctx: Ctx, kind: TemplateKind, body: z.output<typeof zLook>) =>
    kind === 'kitchen' ? sampleKitchen(ctx, body.sections) : sampleBill(ctx, kind, { ...lookOf(app, kind), sections: body.sections, ...(body.receipt ? { receipt: body.receipt } : {}) });

  r.get('/print-templates', guard, (): TemplatesView => ({ templates: Object.fromEntries(TEMPLATE_KINDS.map((k) => [k, lookOf(app, k).sections])) as TemplatesView['templates'] }));
  r.put('/print-templates/:kind', guard, z.object({ sections: zTemplate }), (ctx, { body, params }) => {
    const kind = kindOf(params);
    app.settings.set('templates', { ...app.settings.get('templates'), [kind]: body.sections });
    ctx.audit('settings.template', 'settings', kind);
    ctx.emit('settings', 'templates');
    return { sections: lookOf(app, kind).sections };
  });
  r.action('POST', '/print-templates/:kind/preview', guard, zLook.extend({ widthDots: z.union([z.literal(384), z.literal(576)]).default(576) }), async (ctx, { body, params }) => {
    const canvas = await app.printing.canvas(sample(ctx, kindOf(params), body), body.widthDots);
    return { image: `data:image/png;base64,${(await canvas.encode('png')).toString('base64')}` };
  });
  r.post('/print-templates/:kind/print', guard, zLook, (ctx, { body, params }) => {
    const kind = kindOf(params);
    const printerId = kind === 'kitchen' ? (ctx.db.select({ id: stations.printerId }).from(stations).where(isNull(stations.archivedAt)).orderBy(asc(stations.sort)).all().find((s) => s.id)?.id ?? receiptPrinter(ctx)) : receiptPrinter(ctx);
    if (!printerId) throw new AppError('NO_PRINTER', 409);
    app.printing.enqueue(ctx, { printerId, kind: 'test', dedupeKey: `template:${newId()}`, document: sample(ctx, kind, body) });
    return { ok: true };
  });
}
