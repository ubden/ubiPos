import { type UpdateView, zUpdateSettings } from '@ubipos/contracts';
import { type Router, zEmpty } from '../../kernel/http.ts';

export function updateRoutes(r: Router): void {
  const { app } = r;
  const guard = { perm: 'settings.manage' } as const;
  r.get('/updates', guard, (): UpdateView => app.updates.view());
  r.action('POST', '/updates/check', guard, zEmpty, () => app.updates.check());
  r.action('POST', '/updates/install', guard, zEmpty, async (ctx) => {
    await app.updates.install();
    ctx.tx(() => ctx.audit('system.update_start', 'system', null, { to: app.updates.view().release?.version ?? '' }));
  });
  r.put('/updates/settings', guard, zUpdateSettings, (ctx, { body }) => {
    app.settings.set('updates', body);
    ctx.audit('settings.update', 'settings', 'updates', body);
    ctx.emit('settings', 'updates');
  });
}
