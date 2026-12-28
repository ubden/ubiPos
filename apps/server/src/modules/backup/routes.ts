import { createReadStream } from 'node:fs';
import { type BackupView, zBackupSettings, zBackupTarget, zRestoreRemote } from '@ubipos/contracts';
import { eq } from 'drizzle-orm';
import type { FastifyRequest } from 'fastify';
import { z } from 'zod';
import type { Ctx } from '../../kernel/app.ts';
import { AppError, notFound } from '../../kernel/errors.ts';
import { type Router, zEmpty } from '../../kernel/http.ts';
import { nextSecret } from '../../kernel/secrets.ts';
import { isLocalConsole } from '../auth/service.ts';
import { backupTargets } from './schema.ts';
import { uncPath } from './smb.ts';
import { targetError } from './targets.ts';

const zConfirm = z.object({ confirm: z.literal(true) });

export function backupRoutes(r: Router): void {
  const { app } = r;
  const guard = { perm: 'system.backup' } as const;
  const id = (p: Record<string, string>) => p.id as string;
  const local = (name: string) => {
    const p = app.backup.path(name);
    if (!p) throw notFound('backup');
    return p;
  };
  /** Yedek hazırlanır ve sunucu yeniden başlar; açılışta yerine geçer. */
  const restore = async (ctx: Ctx, name: string) => {
    try {
      await app.backup.stage(local(name));
    } catch (e) {
      if (e instanceof AppError) throw e;
      throw new AppError((e as Error).message === 'BACKUP_FOREIGN' ? 'BACKUP_FOREIGN' : 'BACKUP_CORRUPT');
    }
    ctx.tx(() => ctx.audit('backup.restore', 'backup', name));
    app.restart?.();
    return { restarting: !!app.restart };
  };
  const receive = async (req: FastifyRequest) => {
    const part = await req.file({ limits: { fileSize: 8_000_000_000, files: 1 } });
    if (!part) throw new AppError('BACKUP_FOREIGN');
    try {
      return await app.backup.receive(part.file, part.filename);
    } catch (e) {
      throw new AppError((e as Error).message === 'BACKUP_FOREIGN' ? 'BACKUP_FOREIGN' : 'BACKUP_CORRUPT');
    }
  };
  const remote = async <T>(fn: () => Promise<T>): Promise<T> => {
    try {
      return await fn();
    } catch (e) {
      if (['BACKUP_FOREIGN', 'BACKUP_CORRUPT'].includes((e as Error).message)) throw new AppError((e as Error).message);
      throw new AppError('BACKUP_TARGET', 502, { params: { reason: targetError(e) } });
    }
  };

  r.get('/backups', guard, (): BackupView => ({ files: app.backup.list(), error: app.backup.lastError, ...app.settings.get('backup'), targets: app.backup.targets() }));
  r.action('POST', '/backups', guard, zEmpty, async (ctx) => {
    const f = await app.backup.run('manual');
    ctx.tx(() => ctx.audit('backup.create', 'backup', f.name));
    return f;
  });
  r.put('/backups/settings', guard, zBackupSettings, (ctx, { body }) => {
    app.settings.set('backup', body);
    ctx.audit('backup.settings', 'backup', null, body);
    ctx.emit('settings', 'backup');
  });
  r.get('/backups/:name', guard, (_ctx, { params, reply }) => {
    const p = local(params.name as string);
    reply.header('content-type', 'application/vnd.sqlite3').header('content-disposition', `attachment; filename="${params.name}"`);
    return reply.send(createReadStream(p));
  });
  r.action('POST', '/backups/:name/restore', guard, zConfirm, async (ctx, { params }) => restore(ctx, params.name as string));
  r.action('POST', '/backups/upload', { ...guard, bodyLimit: 8_100_000_000 }, zEmpty, async (ctx, { req }) => {
    const name = await receive(req);
    ctx.tx(() => ctx.audit('backup.upload', 'backup', name));
    ctx.emit('settings', 'backup');
    return { name };
  });
  /** Yeni bilgisayara taşınma: kurulum yapılmadan önce eski yedek yüklenir. */
  r.action('POST', '/setup/restore', { auth: 'none', bodyLimit: 8_100_000_000 }, zEmpty, async (ctx, { req }) => {
    if (app.settings.get('setupDone')) throw new AppError('SETUP_DONE', 409);
    if (!isLocalConsole(req) && !app.config.allowLanSetup) throw new AppError('SETUP_LOCAL_ONLY', 403);
    return restore(ctx, await receive(req));
  });

  // --- Uzak hedefler
  r.put('/backup-targets/:id', guard, zBackupTarget, (ctx, { body, params }) => {
    const { secret, ...rest } = body;
    if (rest.kind === 'smb' && !uncPath(rest.config.path)) throw new AppError('SMB_PATH');
    const old = ctx.db.select().from(backupTargets).where(eq(backupTargets.id, id(params))).get();
    const row = { ...rest, secret: nextSecret(app.secrets, secret, old?.kind === rest.kind ? old.secret : ''), error: null, errorAt: null };
    ctx.db.insert(backupTargets).values({ id: id(params), ...row, createdAt: ctx.now }).onConflictDoUpdate({ target: backupTargets.id, set: { ...row, lastFile: null } }).run();
    ctx.audit('backup.target', 'backup', id(params), { name: rest.name, kind: rest.kind, active: rest.active });
    ctx.emit('settings', 'backup');
    ctx.after(() => void app.backup.sync(id(params)));
  });
  r.delete('/backup-targets/:id', guard, (ctx, { params }) => {
    const old = ctx.db.delete(backupTargets).where(eq(backupTargets.id, id(params))).returning({ name: backupTargets.name }).get();
    if (old) ctx.audit('backup.target_delete', 'backup', id(params), { name: old.name });
    ctx.emit('settings', 'backup');
  });
  r.action('POST', '/backup-targets/:id/test', guard, zBackupTarget, async (ctx, { body, params }) => {
    const old = ctx.db.select().from(backupTargets).where(eq(backupTargets.id, id(params))).get();
    await remote(() => app.backup.test(body, nextSecret(app.secrets, body.secret, old?.kind === body.kind ? old.secret : '')));
    return { ok: true };
  });
  r.action('POST', '/backup-targets/:id/sync', guard, zEmpty, async (_ctx, { params }) => {
    await app.backup.sync(id(params));
    return app.backup.targets().find((t) => t.id === id(params)) ?? null;
  });
  r.get('/backup-targets/:id/files', guard, (_ctx, { params }) => remote(() => app.backup.remoteFiles(id(params))));
  r.action('POST', '/backup-targets/:id/restore', guard, zRestoreRemote, async (ctx, { body, params }) => restore(ctx, await remote(() => app.backup.fetch(id(params), body.name))));
}
