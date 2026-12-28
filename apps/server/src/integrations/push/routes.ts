import { zPushGone, zPushSubscription } from '@ubipos/contracts';
import type { Router } from '../../kernel/http.ts';
import { zEmpty } from '../../kernel/http.ts';
import { translator } from '../../kernel/i18n.ts';

export function pushRoutes(r: Router): void {
  const { app } = r;
  r.get('/push/key', {}, () => ({ key: app.push.publicKey() }));
  r.put('/push/subscription', {}, zPushSubscription, (ctx, { body }) => app.push.subscribe(ctx, body));
  r.post('/push/unsubscribe', { auth: 'device' }, zPushGone, (ctx, { body }) => app.push.unsubscribe(ctx, body.endpoint));
  r.post('/push/test', {}, zEmpty, (ctx) => {
    const t = translator(ctx.lang, 'common');
    ctx.after(() => app.push.notify({ userIds: [ctx.user?.id as string] }, { title: t('push.testTitle'), body: t('push.testBody'), tag: 'test', url: '/me' }));
  });
}
