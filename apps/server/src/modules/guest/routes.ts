import { type QrCardView, type QrMenuView, zGuestAccept, zGuestReject, zQrMenu } from '@ubipos/contracts';
import { languageOf } from '@ubipos/i18n';
import { isNull } from 'drizzle-orm';
import QRCode from 'qrcode';
import { type Router, zEmpty } from '../../kernel/http.ts';
import { lanInterfaces } from '../../kernel/net.ts';
import { tables } from '../floor/schema.ts';
import { buildMenu, MenuCache, menuAddress, minuteOf, qrMenu } from './menu.ts';
import { acceptOrder, answerCalls, pendingOrders, rejectOrder } from './service.ts';

/** Karekodun dolu kareleri tek çizgi yolu olarak: ekranda, baskıda ve PNG'de aynı yol kullanılır. */
function qrPath(text: string): { size: number; path: string } {
  const { modules: m } = QRCode.create(text, { errorCorrectionLevel: 'M' });
  let path = '';
  for (let y = 0; y < m.size; y++) {
    for (let x = 0; x < m.size; x++) {
      if (!m.get(y, x)) continue;
      let w = 1;
      while (x + w < m.size && m.get(y, x + w)) w++;
      path += `M${x} ${y}h${w}v1h-${w}z`;
      x += w;
    }
  }
  return { size: m.size, path };
}

export function guestAdminRoutes(r: Router): void {
  const { app } = r;
  const manage = { perm: 'catalog.manage' } as const;
  const guest = { perm: 'guest.manage' } as const;
  const menu = new MenuCache(app);

  r.get('/qr-menu', manage, (_ctx, { req }): QrMenuView => ({
    settings: qrMenu(app), venueLogo: app.settings.get('venue').logoId, port: app.config.guestPort, // Güvenli açılan yönetim ekranı yalnız güvenli önizleme gösterebilir.
    previewPort: req.protocol === 'https' ? (app.network.securePort ? app.config.guestHttpsPort : 0) : Number(process.env.UBIPOS_MENU_PORT) || app.config.guestPort, addresses: lanInterfaces(),
  }));
  r.put('/qr-menu', manage, zQrMenu, (ctx, { body }) => {
    app.settings.set('qrMenu', body);
    const { wifiPassword: _, ...seen } = body;
    ctx.audit('qr_menu.update', 'settings', 'qrMenu', seen);
    ctx.emit('settings');
    ctx.emit('guest');
  });
  /** Önizleme, kapalı görsel ve fiyatları da taşır; gösterip göstermemeye ekrandaki ayar karar verir. Logo ve telefon işletmenin kendisininkidir. */
  r.get('/qr-menu/preview', manage, (_ctx, { query }) => buildMenu(app, languageOf(query.lang ?? app.settings.get('venue').language).code, { ...qrMenu(app), showImages: true, showPrices: true, logoId: null, phone: '' }, minuteOf(app)));
  r.get('/qr-menu/cards', { anyPerm: ['floor.manage', 'catalog.manage'] }, (ctx): { base: string; cards: QrCardView[] } => {
    const base = menuAddress(app);
    const list = ctx.db.select().from(tables).where(isNull(tables.archivedAt)).all().sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
    return { base, cards: list.map((t) => ({ id: t.id, areaId: t.areaId, name: t.name, url: `${base}/t/${t.qrToken}`, ...qrPath(`${base}/t/${t.qrToken}`) })) };
  });

  r.get('/guest/orders', guest, (ctx) => pendingOrders(ctx, menu));
  r.post('/guest/orders/:id/accept', guest, zGuestAccept, (ctx, { body, params }) => ({ orderId: acceptOrder(ctx, params.id as string, body.exclude).orderId }));
  r.post('/guest/orders/:id/reject', guest, zGuestReject, (ctx, { body, params }) => rejectOrder(ctx, params.id as string, body.reason));
  r.post('/tables/:id/calls/answer', { anyPerm: ['orders.take', 'guest.manage'] }, zEmpty, (ctx, { params }) => answerCalls(ctx, params.id as string));
}
