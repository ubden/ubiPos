import { createReadStream } from 'node:fs';
import { z } from 'zod';
import { AppError, notFound } from '../../kernel/errors.ts';
import { type Router, zEmpty } from '../../kernel/http.ts';

export function backupRoutes(r: Router): void {
  const { app } = r;
  const guard = { perm: 'system.backup' } as const;
  r.get('/backups', guard, () => ({ files: app.backup.list(), error: app.backup.lastError, ...app.settings.get('backup') }));
  r.action('POST', '/backups', guard, zEmpty, async (ctx) => {
    const f = await app.backup.run('manual');
    ctx.tx(() => ctx.audit('backup.create', 'backup', f.name));
    return f;
  });
  r.put('/backups/settings', guard, z.object({ hour: z.number().int().min(0).max(23), keep: z.number().int().min(3).max(365), copyTo: z.string().trim().max(400) }), (ctx, { body }) => {
    app.settings.set('backup', body);
    ctx.audit('backup.settings', 'backup', null, body);
  });
  r.get('/backups/:name', guard, (_ctx, { params, reply }) => {
    const p = app.backup.path(params.name as string);
    if (!p) throw notFound('backup');
    reply.header('content-type', 'application/vnd.sqlite3').header('content-disposition', `attachment; filename="${params.name}"`);
    return reply.send(createReadStream(p));
  });
  /** Yedek hazırlanır ve sunucu kapanır; hizmet yöneticisi yeniden başlatınca yerine geçer. */
  r.action('POST', '/backups/:name/restore', guard, z.object({ confirm: z.literal(true) }), async (ctx, { params }) => {
    const p = app.backup.path(params.name as string);
    if (!p) throw notFound('backup');
    try {
      app.backup.stage(p);
    } catch (e) {
      throw new AppError((e as Error).message === 'BACKUP_FOREIGN' ? 'BACKUP_FOREIGN' : 'BACKUP_CORRUPT');
    }
    ctx.tx(() => ctx.audit('backup.restore', 'backup', params.name as string));
    app.restart?.();
    return { restarting: !!app.restart };
  });
}
