import { existsSync } from 'node:fs';
import { join } from 'node:path';
import cookie from '@fastify/cookie';
import multipart from '@fastify/multipart';
import fastifyStatic from '@fastify/static';
import websocket from '@fastify/websocket';
import type { ApiErrorBody } from '@ubipos/contracts';
import { newId } from '@ubipos/core';
import { lt } from 'drizzle-orm';
import Fastify, { type FastifyInstance } from 'fastify';
import { ZodError } from 'zod';
import type { Config } from './config.ts';
import { Checkpointer } from './db/checkpoint.ts';
import { openDatabase } from './db/client.ts';
import { createGuestServer } from './guest-server.ts';
import { callerIdRoutes } from './integrations/callerid/routes.ts';
import { CallerIdService } from './integrations/callerid/service.ts';
import { fiscalRoutes } from './integrations/fiscal/routes.ts';
import { FiscalService } from './integrations/fiscal/service.ts';
import { mailRoutes } from './integrations/mail/routes.ts';
import { MailService } from './integrations/mail/service.ts';
import { printingRoutes } from './integrations/printing/routes.ts';
import { templateRoutes } from './integrations/printing/templates.ts';
import { PrintService } from './integrations/printing/service.ts';
import { pushRoutes } from './integrations/push/routes.ts';
import { PushService } from './integrations/push/service.ts';
import type { App } from './kernel/app.ts';
import { Bus } from './kernel/bus.ts';
import { Commands } from './kernel/commands.ts';
import { AppError } from './kernel/errors.ts';
import { Router } from './kernel/http.ts';
import { setLocaleRoot } from './kernel/i18n.ts';
import { realtime } from './kernel/realtime.ts';
import { Secrets } from './kernel/secrets.ts';
import { Settings } from './kernel/settings.ts';
import { backupRoutes } from './modules/backup/routes.ts';
import { BackupService } from './modules/backup/service.ts';
import { billingRoutes } from './modules/billing/routes.ts';
import { cashRoutes } from './modules/cash/routes.ts';
import { customerRoutes } from './modules/customers/routes.ts';
import { deliveryRoutes } from './modules/delivery/routes.ts';
import { guestAdminRoutes } from './modules/guest/routes.ts';
import { kitchenRoutes } from './modules/kitchen/routes.ts';
import { networkRoutes } from './modules/network/routes.ts';
import { NetworkService } from './modules/network/service.ts';
import { orderRoutes } from './modules/orders/routes.ts';
import { reportRoutes } from './modules/reports/routes.ts';
import { reservationRoutes } from './modules/reservations/routes.ts';
import { ruleRoutes } from './modules/rules/routes.ts';
import { RuleService } from './modules/rules/service.ts';
import { stockRoutes } from './modules/stock/routes.ts';
import { updateRoutes } from './modules/updates/routes.ts';
import { UpdateService } from './modules/updates/service.ts';
import { authRoutes } from './modules/auth/routes.ts';
import { Auth } from './modules/auth/service.ts';
import { catalogRoutes } from './modules/catalog/routes.ts';
import { floorRoutes } from './modules/floor/routes.ts';
import { floorLive } from './modules/floor/service.ts';
import { systemRoutes } from './modules/system/routes.ts';
import { idempotency } from './modules/system/schema.ts';

export interface Server {
  app: App;
  auth: Auth;
  staff: FastifyInstance;
  guest: FastifyInstance | null;
  start: () => Promise<void>;
  stop: () => Promise<void>;
}

function errorHandler(f: FastifyInstance): void {
  f.setErrorHandler((err: Error & { statusCode?: number; code?: string }, req, reply) => {
    let status = 500;
    let body: ApiErrorBody = { error: 'INTERNAL' };
    if (err instanceof AppError) {
      status = err.status;
      body = { error: err.code, ...(err.params ? { params: err.params } : {}), ...(err.permission ? { permission: err.permission } : {}) };
    } else if (err instanceof ZodError) {
      status = 400;
      body = { error: 'VALIDATION', params: { field: err.issues[0]?.path.join('.') ?? '', reason: err.issues[0]?.message ?? '' } };
    } else if (err.statusCode && err.statusCode < 500) {
      status = err.statusCode;
      body = { error: err.statusCode === 413 ? 'TOO_LARGE' : err.statusCode === 429 ? 'TOO_MANY_REQUESTS' : 'BAD_REQUEST' };
    } else req.log.error(err);
    void reply.status(status).send(body);
  });
}

/** Tek sayfalık arayüz: bilinmeyen yollar index.html'e düşer, sürümlü dosyalar uzun süre önbellekte kalır. */
export async function serveSpa(f: FastifyInstance, dir: string): Promise<void> {
  if (!existsSync(join(dir, 'index.html'))) return;
  await f.register(fastifyStatic, {
    root: dir, wildcard: false, preCompressed: true,
    setHeaders: (res, path) => void res.header('cache-control', /[\\/]assets[\\/]/.test(path) ? 'public, max-age=31536000, immutable' : 'no-cache'),
  });
  f.setNotFoundHandler((req, reply) => {
    if (req.method !== 'GET' || req.url.startsWith('/api') || /\.\w+$/.test(req.url.split('?')[0] ?? '')) return reply.status(404).send({ error: 'NOT_FOUND', params: { entity: 'route' } });
    return reply.header('cache-control', 'no-cache').sendFile('index.html');
  });
}

export function baseServer(config: Config): FastifyInstance {
  const f = Fastify({ logger: { level: config.logLevel }, bodyLimit: 1_000_000, trustProxy: config.trustProxy });
  f.addHook('onSend', async (_req, reply) => {
    reply.header('x-content-type-options', 'nosniff').header('referrer-policy', 'same-origin').header('x-frame-options', 'SAMEORIGIN');
  });
  errorHandler(f);
  return f;
}

export async function createServer(config: Config, dbFile = config.databaseUrl || join(config.dataDir, 'ubipos.db')): Promise<Server> {
  setLocaleRoot(existsSync(join(config.resourceDir, 'locales')) ? join(config.resourceDir, 'locales') : join(config.resourceDir, '../../packages/i18n/locales'));
  const { sqlite, db, problem } = openDatabase(dbFile, join(config.resourceDir, 'migrations'), config.dataDir);
  const settings = new Settings(db);
  if (!settings.has('serverId')) settings.set('serverId', newId());

  const staff = baseServer(config);
  const app = { config, sqlite, db, bus: new Bus(), commands: new Commands(sqlite), settings, secrets: new Secrets(config.dataDir), log: staff.log } as unknown as App;
  app.printing = new PrintService(app);
  app.fiscal = new FiscalService(app);
  app.callerId = new CallerIdService(app);
  app.push = new PushService(app);
  app.network = new NetworkService(app);
  app.mail = new MailService(app);
  app.backup = new BackupService(app);
  app.backup.lastError = problem ?? null;
  app.rules = new RuleService(app);
  app.updates = new UpdateService(app);
  app.floor = floorLive(app);
  const auth = new Auth(app);

  await staff.register(cookie);
  await staff.register(multipart);
  await staff.register(websocket, { options: { maxPayload: 4096 } });
  let live: ReturnType<typeof realtime> | undefined;
  await staff.register(async (scope) => {
    live = realtime(scope, app, auth);
  });
  const r = new Router(staff, app, auth.context);
  for (const add of [systemRoutes, catalogRoutes, floorRoutes, printingRoutes, templateRoutes, orderRoutes, kitchenRoutes, billingRoutes, cashRoutes, customerRoutes, backupRoutes, deliveryRoutes, reservationRoutes, stockRoutes, reportRoutes, guestAdminRoutes, fiscalRoutes, callerIdRoutes, pushRoutes, networkRoutes, mailRoutes, ruleRoutes, updateRoutes]) add(r);
  authRoutes(r, auth);
  await serveSpa(staff, config.webDir);
  const guest = await createGuestServer(app);
  app.network.attach(staff, guest);

  let sweep: NodeJS.Timeout | undefined;
  const checkpointer = new Checkpointer();
  return {
    app, auth, staff, guest,
    start: async () => {
      checkpointer.start(sqlite);
      app.printing.start();
      app.fiscal.start();
      app.callerId.start();
      app.push.start();
      app.backup.start();
      app.mail.start();
      app.rules.start();
      app.updates.start();
      const clean = () => {
        db.delete(idempotency).where(lt(idempotency.createdAt, Date.now() - 2 * 86_400_000)).run();
        // Basılmış fişin görüntüsü bir ay sonra gereksizdir; hesap kayıtları durur.
        app.rules.cleanup(Date.now() - 60 * 86_400_000);
        app.printing.cleanup(Date.now() - 30 * 86_400_000);
        app.callerId.cleanup();
      };
      sweep = setInterval(clean, 3_600_000);
      sweep.unref();
      await staff.listen({ host: config.host, port: config.port });
      if (guest && config.guestPort) await guest.listen({ host: config.host, port: config.guestPort });
      await app.network.start();
    },
    stop: async () => {
      clearInterval(sweep);
      live?.close();
      await app.network.stop();
      await staff.close();
      await guest?.close();
      await Promise.allSettled([app.printing.stop(), app.fiscal.stop(), app.callerId.stop(), app.backup.stop(), app.mail.stop()]);
      app.push.stop();
      app.rules.stop();
      app.updates.stop();
      await checkpointer.stop();
      if (sqlite.open) {
        sqlite.pragma('wal_checkpoint(TRUNCATE)');
        sqlite.close();
      }
    },
  };
}
