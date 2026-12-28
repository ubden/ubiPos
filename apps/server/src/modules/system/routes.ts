import { existsSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { zOrderSettings, zPrivacySettings, zDemoSetup, zReceiptSettings, zSetup, zVenueSettings } from '@ubipos/contracts';
import { and, desc, eq, gte, lt, lte, or, sql } from 'drizzle-orm';
import QRCode from 'qrcode';
import type { FastifyRequest } from 'fastify';
import { z } from 'zod';
import type { Ctx } from '../../kernel/app.ts';
import { hashPin } from '../../kernel/crypto.ts';
import { AppError, must } from '../../kernel/errors.ts';
import { type Router, zEmpty } from '../../kernel/http.ts';
import { lanAddresses } from '../../kernel/net.ts';
import { isLocalConsole } from '../auth/service.ts';
import { scaledImage } from '../guest/images.ts';
import { fileInfo, readStoredFile, storeImage } from './files.ts';
import { START_FRESH } from '../../db/client.ts';
import { postgres } from '../../db/pg/open.ts';
import { runDemo } from './demo.ts';
import { DEMO_STAFF } from './demo-data.ts';
import { auditLog } from './schema.ts';
import { runSetup } from './setup.ts';

const SETTINGS = { venue: zVenueSettings, receipt: zReceiptSettings, orders: zOrderSettings, privacy: zPrivacySettings } as const;

export function systemRoutes(r: Router): void {
  const { app } = r;
  r.get('/health', { auth: 'none' }, () => ({ ok: true, version: app.config.version }));

  const firstTime = (req: FastifyRequest) => {
    if (!isLocalConsole(req) && !app.config.allowLanSetup) throw new AppError('SETUP_LOCAL_ONLY', 403);
    if (app.settings.get('setupDone')) throw new AppError('SETUP_DONE', 409);
  };
  /** Kurulum yarıda kalırsa bellekteki ayarlar da eski hâline döner. */
  const install = <T>(ctx: Ctx, fn: () => T): T => {
    try {
      return ctx.tx(fn);
    } catch (e) {
      app.settings.reload();
      throw e;
    }
  };
  r.action('POST', '/setup', { auth: 'none' }, zSetup, async (ctx, { body, req }) => {
    firstTime(req);
    const pinHash = await hashPin(body.ownerPin);
    return install(ctx, () => runSetup(ctx, body, pinHash));
  });
  r.action('POST', '/setup/demo', { auth: 'none' }, zDemoSetup, async (ctx, { body, req }) => {
    firstTime(req);
    const [owner = '', ...staff] = await Promise.all([body.ownerPin, ...DEMO_STAFF.map((p) => p.pin)].map(hashPin));
    return install(ctx, () => runDemo(ctx, body, { owner, staff }));
  });
  /** Demodan gerçek kuruluma geçiş. Demo veritabanı silinmez, adı değiştirilerek veri klasöründe kalır. */
  r.post('/setup/fresh', { perm: 'settings.manage' }, zEmpty, () => {
    if (!app.settings.get('demo')) throw new AppError('NOT_DEMO', 409);
    writeFileSync(join(app.config.dataDir, 'restore.txt'), START_FRESH);
    app.restart?.();
    return { restarting: !!app.restart };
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

  r.get('/system/info', { auth: 'user' }, () => {
    const db = join(app.config.dataDir, 'ubipos.db');
    const pg = postgres(app.sqlite);
    return {
      version: app.config.version, node: process.version, port: app.config.port, guestPort: app.config.guestPort, addresses: lanAddresses(), dataDir: app.config.dataDir,
      database: pg ? 'postgres' : 'sqlite', dbSize: pg ? Number(pg.raw('select sum(pg_total_relation_size(c.oid)) from pg_class c where c.relnamespace = current_schema()::regnamespace and c.relkind = \'r\'').rows?.[0]?.[0] ?? 0) : [db, `${db}-wal`].reduce((sum, f) => sum + (existsSync(f) ? statSync(f).size : 0), 0), startedAt: Math.round(Date.now() - process.uptime() * 1000),
    };
  });
  /** Cihaz eşleme ve menü adresi için; metin istemciden gelir, kayıt tutulmaz. */
  r.get('/qr.svg', { auth: 'device' }, async (_ctx, { query, reply }) => {
    const text = (query.text ?? '').slice(0, 600);
    if (!text) throw new AppError('BAD_REQUEST', 400);
    await reply.type('image/svg+xml').header('cache-control', 'no-store').send(await QRCode.toString(text, { type: 'svg', margin: 1, errorCorrectionLevel: 'M' }));
  });

  r.action('POST', '/files', { anyPerm: ['catalog.manage', 'settings.manage'], bodyLimit: 16_000_000 }, z.unknown(), async (ctx, { req }) => {
    const part = await req.file({ limits: { fileSize: 15_000_000, files: 1 } });
    if (!part) throw new AppError('BAD_IMAGE', 400);
    return { id: await storeImage(ctx, part.filename, await part.toBuffer()) };
  });
  r.get('/files/:id', { auth: 'none' }, async (_ctx, { params, query, reply }) => {
    const id = params.id as string;
    // Düğme ve listelerde küçük hâli yeter; personel telefonu tam boy indirmesin.
    const small = query.w ? must(await scaledImage(app, id, Number(query.w) || 0), 'file') : null;
    const { mime } = small ?? must(fileInfo(app, id), 'file');
    const data = small?.data ?? must(readStoredFile(app, id), 'file');
    await reply.header('cache-control', 'public, max-age=31536000, immutable').header('x-content-type-options', 'nosniff').type(mime).send(data);
  });

  r.get('/audit', { perm: 'audit.view' }, (ctx, { query }) => {
    const limit = Math.min(Number(query.limit) || 100, 500);
    const where = [
      query.before ? lt(auditLog.seq, Number(query.before)) : undefined, query.action ? or(...query.action.split(',').slice(0, 20).map((a) => sql`substr(${auditLog.action}, 1, ${a.length}) = ${a}`)) : undefined,
      query.user ? eq(auditLog.userId, query.user) : undefined, query.from ? gte(auditLog.businessDate, query.from) : undefined, query.to ? lte(auditLog.businessDate, query.to) : undefined,
      query.entity ? eq(auditLog.entityId, query.entity) : undefined,
    ].filter((x) => x !== undefined);
    return ctx.db.select().from(auditLog).where(and(...where)).orderBy(desc(auditLog.seq)).limit(limit).all();
  });
}
