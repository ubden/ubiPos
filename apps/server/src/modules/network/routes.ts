import { hostname } from 'node:os';
import { type NetworkView, type TrustView, zNetworkSettings } from '@ubipos/contracts';
import { FALLBACK, languageOf } from '@ubipos/i18n';
import { AppError } from '../../kernel/errors.ts';
import type { Router } from '../../kernel/http.ts';
import { translator } from '../../kernel/i18n.ts';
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

  /** Ana ekrana kurulan uygulamanın adı, simgesi ve kısayolları; kişinin dilinde. `pair`: iPhone uygulaması ilk açılışta kendini tanıtır. */
  r.get('/app.webmanifest', { auth: 'none' }, async (_ctx, { query, reply }) => {
    const { code, dir } = languageOf(query.lang ?? app.settings.get('venue')?.language ?? FALLBACK);
    const t = translator(code, 'common');
    const pair = /^[A-Z0-9]{8}$/.test(query.pair ?? '') ? `/?pair=${query.pair}` : '/';
    const icon = (src: string, size: number, purpose = 'any') => ({ src, sizes: `${size}x${size}`, type: 'image/png', purpose });
    const shot = (name: string, form_factor: 'narrow' | 'wide', sizes: string) => ({ src: `/shots/${code}-${name}-${form_factor}.webp`, sizes, type: 'image/webp', form_factor, label: t(`nav.${name}`) });
    await reply.type('application/manifest+json').header('cache-control', 'no-cache').send(JSON.stringify({
      id: '/', name: 'ubiPos', short_name: 'ubiPos', description: t('install.about'), lang: code, dir, start_url: pair, scope: '/', display: 'standalone', background_color: '#14202b', theme_color: '#14202b', categories: ['food', 'business'],
      launch_handler: { client_mode: ['navigate-existing', 'auto'] },
      icons: [icon('/icon-192.png', 192), icon('/icon-512.png', 512), icon('/icon-maskable.png', 512, 'maskable')],
      shortcuts: ['floor', 'quick', 'delivery', 'kitchen'].map((k) => ({ name: t(`nav.${k}`), url: `/${k}`, icons: [icon('/icon-192.png', 192)] })),
      screenshots: [shot('floor', 'narrow', '780x1688'), shot('kitchen', 'narrow', '780x1688'), shot('floor', 'wide', '1280x800')],
    }));
  });

  /** Telefon sertifikayı kurmadan önce giriş yapamayabilir; bu iki uç yalnız herkese açık bilgi verir. */
  r.get('/trust', { auth: 'none' }, (): TrustView => ({ securePort: app.network.securePort, fingerprint: app.network.fingerprint, name: app.settings.get('setupDone') ? app.settings.get('venue').name : '' }));
  r.get('/trust/ubiPos.crt', { auth: 'none' }, async (_ctx, { reply }) => {
    if (!app.network.securePort) throw new AppError('NOT_FOUND', 404, { params: { entity: 'certificate' } });
    await reply.type('application/x-x509-ca-cert').header('cache-control', 'no-store').send(app.network.rootDer());
  });
}
