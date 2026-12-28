import { zOrderSettings, zPrivacySettings, zReceiptSettings, zSetup, zVenueSettings } from '@qr/contracts';
import { and, desc, eq, gte, like, lt, lte } from 'drizzle-orm';
import { z } from 'zod';
import type { Ctx } from '../../kernel/app.ts';
import { hashPin } from '../../kernel/crypto.ts';
import { AppError, must } from '../../kernel/errors.ts';
import type { Router } from '../../kernel/http.ts';
import { isLocalConsole } from '../auth/service.ts';
import { fileInfo, readStoredFile, storeImage } from './files.ts';
import { auditLog } from './schema.ts';
import { runSetup } from './setup.ts';

const SETTINGS = { venue: zVenueSettings, receipt: zReceiptSettings, orders: zOrderSettings, privacy: zPrivacySettings } as const;

export function systemRoutes(r: Router): void {
  const { app } = r;
  r.get('/health', { auth: 'none' }, () => ({ ok: true, version: app.config.version }));

  r.action('POST', '/setup', { auth: 'none' }, zSetup, async (ctx, { body, req }) => {
    if (!isLocalConsole(req) && !app.config.allowLanSetup) throw new AppError('SETUP_LOCAL_ONLY', 403);
    if (app.settings.get('setupDone')) throw new AppError('SETUP_DONE', 409);
    const pinHash = await hashPin(body.ownerPin);
    try {
      return ctx.tx(() => runSetup(ctx, body, pinHash));
    } catch (e) {
      app.settings.reload();
      throw e;
    }
  });

  r.get('/settings', {}, () => ({
    country: app.settings.get('country'), venue: app.settings.get('venue'), receipt: app.settings.get('receipt'), orders: app.settings.get('orders'), privacy: app.settings.get('privacy'),
  }));
  for (const key of Object.keys(SETTINGS) as (keyof typeof SETTINGS)[]) {
    r.put(`/settings/${key}`, { perm: 'settings.manage' }, SETTINGS[key] as z.ZodType, (ctx: Ctx, { body }) => {
      app.settings.set(key, body as never);
      ctx.audit('settings.update', 'settings', key, body as Record<string, unknown>);
      ctx.emit('settings');
    });
  }

  r.action('POST', '/files', { anyPerm: ['catalog.manage', 'settings.manage'], bodyLimit: 16_000_000 }, z.unknown(), async (ctx, { req }) => {
    const part = await req.file({ limits: { fileSize: 15_000_000, files: 1 } });
    if (!part) throw new AppError('BAD_IMAGE', 400);
    return { id: await storeImage(ctx, part.filename, await part.toBuffer()) };
  });
  r.get('/files/:id', { auth: 'none' }, async (_ctx, { params, reply }) => {
    const id = params.id as string;
    const info = must(fileInfo(app, id), 'file');
    const data = must(readStoredFile(app, id), 'file');
    await reply.header('cache-control', 'public, max-age=31536000, immutable').header('x-content-type-options', 'nosniff').type(info.mime).send(data);
  });

  r.get('/audit', { perm: 'audit.view' }, (ctx, { query }) => {
    const limit = Math.min(Number(query.limit) || 100, 500);
    const where = [
      query.before ? lt(auditLog.seq, Number(query.before)) : undefined, query.action ? like(auditLog.action, `${query.action.replace(/[%_]/g, '')}%`) : undefined,
      query.user ? eq(auditLog.userId, query.user) : undefined, query.from ? gte(auditLog.businessDate, query.from) : undefined, query.to ? lte(auditLog.businessDate, query.to) : undefined,
      query.entity ? eq(auditLog.entityId, query.entity) : undefined,
    ].filter((x) => x !== undefined);
    return ctx.db.select().from(auditLog).where(and(...where)).orderBy(desc(auditLog.seq)).limit(limit).all();
  });
}
