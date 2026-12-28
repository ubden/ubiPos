import { zId, zName } from '@ubipos/contracts';
import { asc, desc, eq, inArray, isNull } from 'drizzle-orm';
import { z } from 'zod';
import { translator } from '../../kernel/i18n.ts';
import { AppError, must } from '../../kernel/errors.ts';
import { type Router, zEmpty } from '../../kernel/http.ts';
import { isLocalConsole } from '../../modules/auth/service.ts';
import { stations } from '../../modules/catalog/schema.ts';
import { testDocument } from './documents.ts';
import { CUT, INIT, textMode } from './escpos.ts';
import { printers, printJobs } from './schema.ts';
import { discoverPrinters, spooler } from './transport.ts';

const zPrinter = z.object({
  name: zName, kind: z.enum(['network', 'windows', 'virtual']), address: z.string().trim().max(200).default(''), widthDots: z.union([z.literal(384), z.literal(576)]),
  mode: z.enum(['raster', 'text']).default('raster'), codePageId: z.number().int().min(0).max(255).nullable().default(null), codePage: z.enum(['cp857', 'windows-1254', 'windows-1252']).nullable().default(null),
  cutter: z.boolean().default(true), buzzer: z.boolean().default(false), drawer: z.boolean().default(false), reportsStatus: z.boolean().default(false),
  fallbackId: zId.nullable().default(null), copies: z.number().int().min(1).max(5).default(1),
});

export function printingRoutes(r: Router): void {
  const { app } = r;
  r.get('/printers', {}, (ctx) => ({ printers: ctx.db.select().from(printers).where(isNull(printers.archivedAt)).orderBy(asc(printers.name)).all(), health: app.printing.health() }));
  r.put('/printers/:id', { perm: 'settings.manage' }, zPrinter, (ctx, { body, params }) => {
    const id = params.id as string;
    ctx.db.insert(printers).values({ id, ...body }).onConflictDoUpdate({ target: printers.id, set: body }).run();
    ctx.audit('printer.save', 'printer', id, { name: body.name, address: body.address });
    ctx.emit('printing');
    return { id };
  });
  r.delete('/printers/:id', { perm: 'settings.manage' }, (ctx, { params }) => {
    const id = params.id as string;
    must(ctx.db.update(printers).set({ archivedAt: ctx.now }).where(eq(printers.id, id)).returning({ id: printers.id }).get(), 'printer');
    ctx.db.update(stations).set({ printerId: null }).where(eq(stations.printerId, id)).run();
    ctx.audit('printer.delete', 'printer', id);
    ctx.emit('printing');
    ctx.emit('catalog');
  });
  r.post('/printers/:id/test', { perm: 'settings.manage' }, zEmpty, (ctx, { params }) => {
    const p = must(app.printing.printer(params.id), 'printer');
    app.printing.enqueue(ctx, { printerId: p.id, kind: 'test', dedupeKey: `test:${ctx.now}`, document: testDocument(translator(ctx.lang, 'print'), ctx.lang, p.name, p.widthDots) });
  });
  /** Metin kipi için doğru kod sayfasını gözle seçtiren deneme çıktısı. */
  r.action('POST', '/printers/:id/code-pages', { perm: 'settings.manage' }, zEmpty, async (_ctx, { params }) => {
    const p = must(app.printing.printer(params.id), 'printer');
    const tries: [string, number][] = [['cp857', 13], ['cp857', 61], ['cp857', 37], ['cp857', 8], ['windows-1254', 48], ['windows-1254', 91], ['windows-1254', 25], ['windows-1252', 16]];
    const body = tries.map(([cp, n]) => textMode({ title: '', lang: 'tr', blocks: [{ t: 'text', v: `${cp} / ${n}:  ğşıİçöüĞŞ äß` }] }, p.widthDots, cp, n));
    await app.printing.send(p, Buffer.concat([INIT, ...body, CUT]));
    return { options: tries.map(([codePage, codePageId]) => ({ codePage, codePageId })) };
  });
  /** Windows'ta kurulu yazıcılar ve ağda 9100 kapısı açık cihazlar. */
  const find = async (lan: boolean) => ({ names: await spooler.call<string[]>('list').catch(() => []), hosts: lan ? await discoverPrinters() : [] });
  r.get('/printers/system', { perm: 'settings.manage' }, (_ctx, { query }) => find(query.lan === '1'));
  r.get('/setup/printers', { auth: 'none' }, (_ctx, { req, query }) => {
    if (app.settings.get('setupDone') || (!isLocalConsole(req) && !app.config.allowLanSetup)) throw new AppError('SETUP_DONE', 409);
    return find(query.lan === '1');
  });
  r.post('/drawer', { perm: 'cash.drawer' }, z.object({ printerId: zId.optional() }), (ctx, { body }) => {
    const p = body.printerId ? app.printing.printer(body.printerId) : ctx.db.select().from(printers).where(eq(printers.drawer, true)).get();
    if (p) app.printing.enqueue(ctx, { printerId: p.id, kind: 'drawer', dedupeKey: `drawer:${ctx.now}`, document: { title: 'drawer', lang: ctx.lang, blocks: [], openDrawer: true } });
    ctx.audit('drawer.open', 'printer', p?.id ?? null);
  });

  r.get('/print-jobs', { anyPerm: ['settings.manage', 'billing.pay', 'kitchen.view'] }, (ctx, { query }) => {
    const cols = { id: printJobs.id, printerId: printJobs.printerId, originalPrinterId: printJobs.originalPrinterId, kind: printJobs.kind, state: printJobs.state, attempts: printJobs.attempts, error: printJobs.error, isCopy: printJobs.isCopy, createdAt: printJobs.createdAt, sentAt: printJobs.sentAt, orderId: printJobs.orderId };
    const base = ctx.db.select(cols).from(printJobs);
    return (query.problems ? base.where(inArray(printJobs.state, ['queued', 'sending', 'failed', 'unknown'])) : base).orderBy(desc(printJobs.createdAt)).limit(100).all();
  });
  r.post('/print-jobs/:id/retry', { anyPerm: ['settings.manage', 'billing.pay', 'kitchen.view'] }, zEmpty, (ctx, { params }) => app.printing.retry(ctx, params.id as string));
  r.post('/print-jobs/:id/cancel', { anyPerm: ['settings.manage', 'billing.pay'] }, zEmpty, (ctx, { params }) => {
    ctx.db.update(printJobs).set({ state: 'cancelled' }).where(eq(printJobs.id, params.id as string)).run();
    ctx.audit('print.cancel', 'print_job', params.id as string);
    ctx.emit('printing');
  });
  r.get('/print-jobs/:id/preview.png', { anyPerm: ['settings.manage', 'billing.pay', 'kitchen.view'] }, async (ctx, { params, reply }) => {
    const job = must(ctx.db.select().from(printJobs).where(eq(printJobs.id, params.id as string)).get(), 'print_job');
    const canvas = await app.printing.canvas(app.printing.finalDocument(job), app.printing.printer(job.printerId)?.widthDots ?? 576);
    await reply.type('image/png').send(await canvas.encode('png'));
  });
}
