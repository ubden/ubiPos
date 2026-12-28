import cookie from '@fastify/cookie';
import rateLimit from '@fastify/rate-limit';
import { zGuestCall, zGuestOrder } from '@ubipos/contracts';
import { languageOf } from '@ubipos/i18n';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { type App, Ctx } from './kernel/app.ts';
import { sha256, token } from './kernel/crypto.ts';
import { AppError, notFound } from './kernel/errors.ts';
import { scaledImage } from './modules/guest/images.ts';
import { MenuCache } from './modules/guest/menu.ts';
import { callStaff, guestTable, orderStatus, submitOrder } from './modules/guest/service.ts';
import { baseServer, serveSpa } from './server.ts';

const COOKIE = 'qg';
const LOOPBACK = /^(::ffff:)?127\.|^::1$/;
const local = (req: FastifyRequest) => LOOPBACK.test(req.socket.remoteAddress ?? '');

/** Tünelden gelen isteklerde bağlanan hep bu bilgisayardır; asıl adres vekilin eklediği son değerdir. */
export function guestIp(req: FastifyRequest): string {
  const forwarded = req.headers['x-forwarded-for'];
  const last = (Array.isArray(forwarded) ? forwarded.join() : forwarded)?.split(',').at(-1)?.trim();
  return local(req) && last ? last : (req.socket.remoteAddress ?? 'x');
}
const hostname = (req: FastifyRequest) => /^(\[[\da-f:]+\]|[\w.-]+)(:\d+)?$/i.exec(req.headers.host ?? '')?.[1] ?? 'localhost';

/** Tek işlem: kayıt, olay ve fiş birlikte. */
function inOne<T>(app: App, fn: (ctx: Ctx) => T): T {
  const ctx = new Ctx(app);
  return ctx.run(() => fn(ctx));
}

/** Misafir menüsü ayrı kapıdan sunulur; personel uçları burada hiç yoktur. Kapı 0 ise açılmaz. */
export async function createGuestServer(app: App): Promise<FastifyInstance | null> {
  if (!app.config.guestPort) return null;
  const f = baseServer(app.config);
  const menu = new MenuCache(app);
  f.addHook('onClose', async () => menu.close());
  await f.register(cookie);
  await f.register(rateLimit, { global: false, timeWindow: 60_000, keyGenerator: guestIp });

  // Yönetim ekranındaki önizleme dışında menü başka sayfanın içine konamaz.
  const staffOrigins = (req: FastifyRequest) => {
    const h = hostname(req);
    const dev = process.env.UBIPOS_WEB_PORT;
    return [`http://${h}:${app.config.port}`, `https://${h}:${app.network.securePort ?? app.config.httpsPort}`, ...(dev ? [`http://${h}:${dev}`] : [])].join(' ');
  };
  f.addHook('onSend', async (req, reply) => {
    const preview = (req.query as Record<string, unknown> | undefined)?.preview !== undefined;
    reply.removeHeader('x-frame-options');
    reply.header('content-security-policy', `default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self'; connect-src 'self'; img-src 'self' data:${preview ? ` ${staffOrigins(req)}` : ''}; manifest-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors ${preview ? staffOrigins(req) : "'none'"}`)
      .header('referrer-policy', 'no-referrer').header('permissions-policy', 'camera=(), microphone=(), geolocation=()');
  });

  const ready = () => {
    if (!app.settings.get('setupDone')) throw new AppError('SETUP_REQUIRED', 503);
  };
  const limit = (max: number) => ({ config: { rateLimit: { max } } });
  const guestOf = (req: FastifyRequest): string | null => {
    const v = req.cookies[COOKIE];
    return v && v.length >= 20 && v.length <= 64 ? sha256(v) : null;
  };
  /** Çerezde yalnız rastgele bir değer vardır; kişisel bilgi tutulmaz. */
  const ensureGuest = (req: FastifyRequest, reply: FastifyReply): string => {
    const known = guestOf(req);
    if (known) return known;
    const value = token(18);
    reply.setCookie(COOKIE, value, { httpOnly: true, sameSite: 'strict', path: '/api', maxAge: 12 * 3600, secure: local(req) && req.headers['x-forwarded-proto'] === 'https' });
    return sha256(value);
  };
  /** Başka bir sitenin sayfası misafir adına istek gönderemesin. */
  const sameSite = (req: FastifyRequest) => {
    if (req.headers['sec-fetch-site'] === 'cross-site') throw new AppError('BAD_ORIGIN', 403);
  };

  f.get('/api/menu', limit(120), async (req, reply) => {
    ready();
    const asked = String((req.query as { lang?: string }).lang ?? app.settings.get('venue').language);
    const m = menu.get(languageOf(asked).code);
    reply.header('etag', m.etag).header('cache-control', 'no-cache').header('vary', 'accept-encoding');
    if (req.headers['if-none-match']?.includes(m.etag)) return reply.status(304).send();
    const accept = String(req.headers['accept-encoding'] ?? '');
    const enc = /\bbr\b/.test(accept) ? 'br' : /\bgzip\b/.test(accept) ? 'gzip' : null;
    if (enc) reply.header('content-encoding', enc);
    return reply.type('application/json; charset=utf-8').send(enc ? m[enc] : m.json);
  });

  f.get('/api/table/:token', limit(120), async (req, reply) => {
    ready();
    const { token: code } = req.params as { token: string };
    const view = guestTable(app, code, guestOf(req));
    ensureGuest(req, reply);
    return reply.header('cache-control', 'no-store').send(view);
  });

  // Sayaç hem adrese hem masaya bakar: aynı ağdaki masalar birbirini kilitlemez.
  const perTable = (max: number) => ({ config: { rateLimit: { max, hook: 'preHandler' as const, keyGenerator: (req: FastifyRequest) => `${guestIp(req)}|${String((req.body as { token?: unknown } | undefined)?.token ?? '')}` } }, bodyLimit: 24_000 });
  f.post('/api/order', perTable(8), async (req, reply) => {
    ready();
    sameSite(req);
    const body = zGuestOrder.parse(req.body);
    const guest = ensureGuest(req, reply);
    const row = inOne(app, (ctx) => submitOrder(ctx, menu, guest, body));
    return orderStatus(app, row);
  });
  f.post('/api/call', perTable(10), async (req, reply) => {
    ready();
    sameSite(req);
    const body = zGuestCall.parse(req.body);
    const guest = ensureGuest(req, reply);
    inOne(app, (ctx) => callStaff(ctx, body.token, body.kind));
    return guestTable(app, body.token, guest);
  });

  f.get('/api/image/:id', limit(900), async (req, reply) => {
    const { id } = req.params as { id: string };
    if (!menu.isPublicFile(id)) throw notFound('file');
    const img = await scaledImage(app, id, Number((req.query as { w?: string }).w) || 900);
    if (!img) throw notFound('file');
    return reply.header('cache-control', 'public, max-age=31536000, immutable').type(img.mime).send(img.data);
  });

  await serveSpa(f, app.config.menuDir);
  return f;
}
