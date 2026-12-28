import rateLimit from '@fastify/rate-limit';
import { zCallerIdSave, zHandleCall, zTestCall } from '@ubipos/contracts';
import { type Router, zEmpty } from '../../kernel/http.ts';
import { handleCall, recentCalls } from './calls.ts';

export function callerIdRoutes(r: Router): void {
  const { app } = r;
  const settings = { perm: 'settings.manage' } as const;
  const guard = { perm: 'delivery.manage' } as const;

  r.get('/calls', guard, (ctx, { query }) => {
    // Kurye rolü arayanları görmez.
    ctx.require('orders.take');
    return recentCalls(ctx, { live: query.live === '1' });
  });
  r.post('/calls/:id/handle', guard, zHandleCall, (ctx, { body, params }) => {
    ctx.require('orders.take');
    handleCall(ctx, params.id as string, body.orderId);
  });

  r.get('/callerid', settings, () => app.callerId.view());
  r.put('/callerid', settings, zCallerIdSave, (ctx, { body }) => app.callerId.save(ctx, body));
  r.get('/callerid/address', settings, () => ({ path: app.callerId.hookPath() }));
  // Komut yanıtları tekrar için saklanır; anahtar oraya düşmesin diye bu uç `action` olarak yazılır.
  r.action('POST', '/callerid/address', settings, zEmpty, async (ctx) => ({ path: ctx.tx(() => app.callerId.renewHook(ctx)) }));
  r.post('/callerid/test', settings, zTestCall, (ctx, { body }) => ctx.after(() => void app.callerId.test(body)));

  /** Santral ve telefon uygulamaları giriş yapamaz; adresteki gizli anahtar yeter. */
  void r.raw.register(async (f) => {
    await f.register(rateLimit, { max: 60, timeWindow: 60_000 });
    f.addContentTypeParser('application/x-www-form-urlencoded', { parseAs: 'string' }, (_req, body, done) => done(null, Object.fromEntries(new URLSearchParams(String(body)))));
    // Bozuk veya türü yazılmamış gövde deneme isteği sayılır.
    f.removeContentTypeParser(['application/json', 'text/plain']);
    f.addContentTypeParser('*', { parseAs: 'string' }, (_req, body, done) => {
      try {
        done(null, JSON.parse(String(body)));
      } catch {
        done(null, {});
      }
    });
    f.route({
      method: ['GET', 'POST'], url: '/api/callerid/hook/:key', bodyLimit: 8192,
      // Adres gizlidir; günlüğe yazılmaz.
      logLevel: 'silent',
      handler: async (req) => {
        app.callerId.hook((req.params as { key: string }).key, req.query, req.body);
        return { ok: true };
      },
    });
  });
}
