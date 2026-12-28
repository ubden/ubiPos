import { hostname } from 'node:os';
import { type NetworkView, type TrustView, zNetworkSettings } from '@ubipos/contracts';
import { AppError } from '../../kernel/errors.ts';
import type { Router } from '../../kernel/http.ts';
import { lanAddresses } from '../../kernel/net.ts';

export function networkRoutes(r: Router): void {
  const { app } = r;
  const manage = { perm: 'settings.manage' } as const;

  r.get('/network', manage, (): NetworkView => ({
    settings: app.settings.get('network'), port: app.config.port, guestPort: app.config.guestPort, securePort: app.network.securePort ?? app.config.httpsPort, addresses: lanAddresses(), host: hostname(),
    state: app.network.state, fingerprint: app.network.fingerprint, pushDevices: app.push.count(),
  }));
  r.action('PUT', '/network', manage, zNetworkSettings, async (ctx, { body }) => {
    ctx.tx(() => {
      app.settings.set('network', body);
      ctx.audit('settings.update', 'settings', 'network', body);
      ctx.emit('settings');
    });
    await app.network.apply();
    return { state: app.network.state };
  });

  /** Telefon sertifikayı kurmadan önce giriş yapamayabilir; bu iki uç yalnız herkese açık bilgi verir. */
  r.get('/trust', { auth: 'none' }, (): TrustView => ({ securePort: app.network.securePort, fingerprint: app.network.fingerprint, name: app.settings.get('setupDone') ? app.settings.get('venue').name : '' }));
  r.get('/trust/ubiPos.crt', { auth: 'none' }, async (_ctx, { reply }) => {
    if (!app.network.securePort) throw new AppError('NOT_FOUND', 404, { params: { entity: 'certificate' } });
    await reply.type('application/x-x509-ca-cert').header('cache-control', 'no-store').send(app.network.rootDer());
  });
}
