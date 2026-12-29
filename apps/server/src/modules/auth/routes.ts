import {
  APPROVABLE, type Bootstrap, DEFAULT_ROLES, type DeviceView, OWNER_LOCKED, type Permission, type RoleView, type UserView, zApprove, zLogin, zPairClaim, zPairCreate, zRoleInput, zUserInput,
} from '@ubipos/contracts';
import { newId } from '@ubipos/core';
import { and, asc, desc, eq, gt, isNull, lt } from 'drizzle-orm';
import type { FastifyRequest } from 'fastify';
import { z } from 'zod';
import { countryOf, type Ctx } from '../../kernel/app.ts';
import { hashPin, pairingCode, sha256, token } from '../../kernel/crypto.ts';
import { AppError, must } from '../../kernel/errors.ts';
import { type Router, zEmpty } from '../../kernel/http.ts';
import { registers } from '../cash/schema.ts';
import { devices, pairings, roles, sessions, userAreas, users } from './schema.ts';
import { type Auth, clearCookie, DEVICE_COOKIE, isLocalConsole, SESSION_COOKIE, setCookie } from './service.ts';

const PAIRING_MS = 10 * 60_000;

/** Sunucunun kendi ekranı kodsuz eşlenir. Ekranı olmayan sunucuda (Docker) izin verildiyse, kurulumu yapan ilk cihaz da. */
const maySelfPair = (ctx: Ctx, req: FastifyRequest): boolean => isLocalConsole(req) || (ctx.app.config.allowLanSetup && !ctx.db.select({ id: devices.id }).from(devices).limit(1).get());
function createDevice(ctx: Ctx, input: { name: string; mode: 'register' | 'waiter' | 'kitchen' | 'terminal'; stationId: string | null }): string {
  const value = token();
  const register = input.mode === 'register' || input.mode === 'terminal' ? ctx.db.select().from(registers).where(isNull(registers.archivedAt)).orderBy(asc(registers.sort)).get() : undefined;
  const id = newId();
  ctx.db.insert(devices).values({ id, name: input.name, mode: input.mode, tokenHash: sha256(value), stationId: input.stationId, registerId: register?.id ?? null, createdAt: ctx.now, lastSeenAt: ctx.now }).run();
  ctx.audit('device.pair', 'device', id, { name: input.name, mode: input.mode });
  ctx.emit('devices', id);
  return value;
}

export function authRoutes(r: Router, auth: Auth): void {
  const { app } = r;
  /** iPhone'da ana ekrana eklenen uygulama Safari'nin çerezini görmez: telefon, yerini uygulamaya bırakan tek kullanımlık bir kod alır. */
  const moves = new Map<string, { deviceId: string; until: number }>();

  r.get('/bootstrap', { auth: 'none' }, (ctx, { req }): Bootstrap => {
    const setupDone = app.settings.get('setupDone');
    const venue = setupDone ? app.settings.get('venue') : null;
    const profile = setupDone ? countryOf(app) : null;
    const demo = app.settings.get('demo');
    return {
      serverId: app.settings.get('serverId'), version: app.config.version, setupDone,
      venue: venue && profile ? {
        name: venue.name, country: profile.code, venueType: venue.venueType, currency: profile.currency, timeZone: profile.timeZone, language: venue.language,
        dayStartMinutes: venue.dayStartMinutes, training: app.fiscal.training, demo: !!demo, collectAll: app.fiscal.collectsAtOnce, receiptRequired: app.fiscal.receiptRequired,
      } : null,
      device: ctx.device,
      securePort: app.network.securePort, push: app.push.enabled,
      canSelfPair: maySelfPair(ctx, req),
      user: ctx.user ? { id: ctx.user.id, name: ctx.user.name, color: ctx.db.select({ c: users.color }).from(users).where(eq(users.id, ctx.user.id)).get()?.c ?? '#1746a2', language: ctx.user.language, permissions: [...ctx.user.permissions], isOwner: ctx.user.isOwner, areaIds: ctx.user.areaIds } : null,
      // Kişi listesi yalnızca eşlenmiş cihaza görünür.
      users: ctx.device ? ctx.db.select({ id: users.id, name: users.name, color: users.color, roleName: roles.name, roleKey: roles.key, pinLength: users.pinLength }).from(users).innerJoin(roles, eq(roles.id, users.roleId)).where(eq(users.active, true)).orderBy(asc(roles.sort), asc(users.name)).all().map((u) => (demo?.pins[u.id] ? { ...u, demoPin: demo.pins[u.id] } : u)) : [],
    };
  });

  r.post('/auth/self-pair', { auth: 'none' }, z.object({ name: z.string().max(60).default('Kasa') }), (ctx, { body, req, reply }) => {
    if (ctx.device) return { ok: true };
    if (!maySelfPair(ctx, req)) throw new AppError('PAIRING_REQUIRED', 403);
    setCookie(req, reply, DEVICE_COOKIE, createDevice(ctx, { name: body.name, mode: 'register', stationId: null }));
    return { ok: true };
  });
  r.post('/auth/pair', { auth: 'none' }, zPairClaim, (ctx, { body, req, reply }) => {
    const code = body.code.toUpperCase().replace(/[^A-Z0-9]/g, '');
    const move = moves.get(sha256(code));
    if (move && move.until > ctx.now) {
      const value = token();
      const d = ctx.db.update(devices).set({ tokenHash: sha256(value), lastSeenAt: ctx.now }).where(and(eq(devices.id, move.deviceId), isNull(devices.revokedAt))).returning().get();
      if (d) {
        ctx.after(() => moves.delete(sha256(code)));
        ctx.audit('device.move', 'device', d.id, { name: d.name });
        ctx.emit('devices', d.id);
        setCookie(req, reply, DEVICE_COOKIE, value);
        return { ok: true, mode: d.mode };
      }
    }
    const p = ctx.db.delete(pairings).where(and(eq(pairings.codeHash, sha256(code)), gt(pairings.expiresAt, ctx.now))).returning().get();
    if (!p) throw new AppError('PAIRING_INVALID', 400);
    setCookie(req, reply, DEVICE_COOKIE, createDevice(ctx, p));
    return { ok: true, mode: p.mode };
  });

  r.post('/auth/move', { auth: 'device' }, zEmpty, (ctx) => {
    for (const [k, m] of moves) if (m.until < ctx.now) moves.delete(k);
    const code = pairingCode();
    if (ctx.device) moves.set(sha256(code), { deviceId: ctx.device.id, until: ctx.now + PAIRING_MS });
    return { code, expiresAt: ctx.now + PAIRING_MS };
  });

  r.action('POST', '/auth/login', { auth: 'device' }, zLogin, async (ctx, { body, req, reply }) => {
    const { token: value, actor } = await auth.login(ctx, body.userId, body.pin);
    setCookie(req, reply, SESSION_COOKIE, value, 16 * 3600);
    return { id: actor.id, name: actor.name };
  });
  r.post('/auth/logout', { auth: 'device' }, zEmpty, (_ctx, { req, reply }) => {
    auth.logout(req.cookies[SESSION_COOKIE]);
    clearCookie(reply, SESSION_COOKIE);
    return { ok: true };
  });
  r.action('POST', '/auth/approve', {}, zApprove, async (ctx, { body }) => {
    if (!APPROVABLE.includes(body.permission)) throw new AppError('NOT_APPROVABLE', 400);
    return auth.approve(ctx, body.pin, body.permission);
  });

  // --- Cihazlar
  r.get('/devices', { perm: 'devices.manage' }, (ctx): DeviceView[] =>
    ctx.db.select().from(devices).where(isNull(devices.revokedAt)).orderBy(desc(devices.lastSeenAt)).all()
      .map((d) => ({ id: d.id, name: d.name, mode: d.mode, stationId: d.stationId, registerId: d.registerId, createdAt: d.createdAt, lastSeenAt: d.lastSeenAt, current: d.id === ctx.device?.id })));
  r.post('/devices/pairings', { perm: 'devices.manage' }, zPairCreate, (ctx, { body }) => {
    const code = pairingCode();
    ctx.db.delete(pairings).where(lt(pairings.expiresAt, ctx.now)).run();
    ctx.db.insert(pairings).values({ codeHash: sha256(code), ...body, createdBy: ctx.user?.id ?? null, expiresAt: ctx.now + PAIRING_MS }).run();
    return { code, expiresAt: ctx.now + PAIRING_MS };
  });
  r.patch('/devices/:id', { perm: 'devices.manage' }, z.object({ name: z.string().trim().min(1).max(60).optional(), stationId: z.string().nullable().optional(), registerId: z.string().nullable().optional() }), (ctx, { body, params }) => {
    must(ctx.db.update(devices).set(body).where(eq(devices.id, params.id as string)).returning({ id: devices.id }).get(), 'device');
    ctx.emit('devices', params.id);
  });
  r.delete('/devices/:id', { perm: 'devices.manage' }, (ctx, { params }) => {
    const id = params.id as string;
    must(ctx.db.update(devices).set({ revokedAt: ctx.now }).where(eq(devices.id, id)).returning({ id: devices.id }).get(), 'device');
    ctx.db.delete(sessions).where(eq(sessions.deviceId, id)).run();
    ctx.audit('device.revoke', 'device', id);
    ctx.emit('devices', id);
  });

  // --- Kişiler ve roller
  /** Kimse kendisinde olmayan yetkiyi dağıtamaz; işletme sahibinin kaydına yalnız kendisi dokunur. */
  const guardGrant = (ctx: Ctx, permissions: readonly Permission[]) => {
    if (!ctx.user?.isOwner && permissions.some((p) => !ctx.has(p))) throw new AppError('GRANT_TOO_HIGH', 403);
  };
  r.get('/users', { perm: 'users.manage' }, (ctx): UserView[] => {
    const areas = ctx.db.select().from(userAreas).all();
    return ctx.db.select().from(users).orderBy(desc(users.active), asc(users.name)).all().map((u) => ({
      id: u.id, name: u.name, color: u.color, roleId: u.roleId, language: u.language, active: u.active, isOwner: u.isOwner, grants: u.grants, denies: u.denies,
      areaIds: areas.filter((a) => a.userId === u.id).map((a) => a.areaId),
    }));
  });
  r.get('/roles', { perm: 'users.manage' }, (ctx): RoleView[] => ctx.db.select().from(roles).orderBy(asc(roles.sort)).all().map((x) => ({ id: x.id, key: x.key, name: x.name, permissions: x.permissions })));

  const saveUser = async (ctx: Ctx, id: string, body: z.output<typeof zUserInput>) => {
    const pinHash = body.pin ? await hashPin(body.pin) : null;
    return ctx.tx(() => {
      const old = ctx.db.select().from(users).where(eq(users.id, id)).get();
      if (!old && !pinHash) throw new AppError('PIN_REQUIRED', 400);
      const role = must(ctx.db.select().from(roles).where(eq(roles.id, body.roleId)).get(), 'role');
      if (old?.isOwner && ctx.user?.id !== id) throw new AppError('OWNER_ONLY', 403);
      if (!old?.isOwner) guardGrant(ctx, [...role.permissions, ...body.grants].filter((p) => !body.denies.includes(p)));
      if (old?.isOwner && !body.active) throw new AppError('OWNER_LOCKED', 400);
      const denies = old?.isOwner ? body.denies.filter((p) => !OWNER_LOCKED.includes(p)) : body.denies;
      // PIN'i değişen örnek kişinin eski PIN'i giriş ekranında durmaz.
      const demo = app.settings.get('demo');
      if (pinHash && demo?.pins[id]) app.settings.set('demo', { pins: Object.fromEntries(Object.entries(demo.pins).filter(([k]) => k !== id)) });
      const row = { name: body.name, color: body.color, roleId: old?.isOwner ? old.roleId : body.roleId, language: body.language, active: body.active, grants: body.grants, denies };
      if (old) ctx.db.update(users).set({ ...row, ...(pinHash ? { pinHash, pinLength: body.pin?.length ?? 4 } : {}) }).where(eq(users.id, id)).run();
      else ctx.db.insert(users).values({ id, ...row, pinHash: pinHash as string, pinLength: body.pin?.length ?? 4, createdAt: ctx.now }).run();
      ctx.db.delete(userAreas).where(eq(userAreas.userId, id)).run();
      if (body.areaIds.length) ctx.db.insert(userAreas).values(body.areaIds.map((areaId) => ({ userId: id, areaId }))).run();
      // PIN değişince veya kişi kapatılınca açık oturumları düşür.
      if (old && (pinHash || !body.active)) ctx.db.delete(sessions).where(eq(sessions.userId, id)).run();
      ctx.audit(old ? 'user.update' : 'user.create', 'user', id, { name: body.name, role: role.name, active: body.active, pinChanged: !!pinHash, ...(body.grants.length ? { grants: body.grants } : {}), ...(denies.length ? { denies } : {}) });
      ctx.emit('users', id);
      return { id };
    });
  };
  r.action('PUT', '/users/:id', { perm: 'users.manage' }, zUserInput, (ctx, { body, params }) => saveUser(ctx, params.id as string, body));

  r.put('/roles/:id', { perm: 'users.manage' }, zRoleInput, (ctx, { body, params }) => {
    const id = params.id as string;
    const old = ctx.db.select().from(roles).where(eq(roles.id, id)).get();
    if (old?.key === 'owner') throw new AppError('OWNER_LOCKED', 400);
    guardGrant(ctx, body.permissions);
    if (old) ctx.db.update(roles).set({ name: body.name, permissions: body.permissions }).where(eq(roles.id, id)).run();
    else ctx.db.insert(roles).values({ id, name: body.name, permissions: body.permissions, sort: 100 }).run();
    ctx.audit(old ? 'role.update' : 'role.create', 'role', id, { name: body.name, permissions: body.permissions });
    ctx.emit('users', id);
    return { id };
  });
  r.delete('/roles/:id', { perm: 'users.manage' }, (ctx, { params }) => {
    const id = params.id as string;
    const role = must(ctx.db.select().from(roles).where(eq(roles.id, id)).get(), 'role');
    if (role.key) throw new AppError('BUILTIN_ROLE', 400);
    if (ctx.db.select().from(users).where(eq(users.roleId, id)).get()) throw new AppError('ROLE_IN_USE', 409);
    ctx.db.delete(roles).where(eq(roles.id, id)).run();
    ctx.audit('role.delete', 'role', id, { name: role.name });
    ctx.emit('users', id);
  });
  r.post('/roles/:id/reset', { perm: 'users.manage' }, zEmpty, (ctx, { params }) => {
    const role = must(ctx.db.select().from(roles).where(eq(roles.id, params.id as string)).get(), 'role');
    const permissions = role.key ? DEFAULT_ROLES[role.key] : undefined;
    if (!permissions) throw new AppError('BUILTIN_ROLE', 400);
    guardGrant(ctx, permissions);
    ctx.db.update(roles).set({ permissions: [...permissions] }).where(eq(roles.id, role.id)).run();
    ctx.audit('role.reset', 'role', role.id);
    ctx.emit('users', role.id);
  });
}
