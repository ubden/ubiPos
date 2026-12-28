import { type Permission, PERMISSIONS } from '@ubipos/contracts';
import { and, eq, gt, isNull, lt, sql } from 'drizzle-orm';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { relaxed } from '../../db/client.ts';
import { type Actor, type App, Ctx, type DeviceInfo } from '../../kernel/app.ts';
import { sha256, token, verifyPin } from '../../kernel/crypto.ts';
import { AppError } from '../../kernel/errors.ts';
import type { ContextFactory } from '../../kernel/http.ts';
import { approvals, devices, roles, sessions, userAreas, users } from './schema.ts';

export const DEVICE_COOKIE = 'qa_d';
export const SESSION_COOKIE = 'qa_s';
const SESSION_MS = 16 * 3_600_000;
const APPROVAL_MS = 60_000;
const YEAR_S = 400 * 24 * 3600;

const secure = (req: FastifyRequest) => req.protocol === 'https';
export function setCookie(req: FastifyRequest, reply: FastifyReply, name: string, value: string, maxAge = YEAR_S): void {
  reply.setCookie(name, value, { httpOnly: true, sameSite: 'strict', path: '/', maxAge, secure: secure(req) });
}
export function clearCookie(reply: FastifyReply, name: string): void {
  reply.clearCookie(name, { path: '/' });
}

/** İstek sunucunun kendi ekranından mı geliyor? Tünel ve vekil sunucudan gelenler sayılmaz. */
export function isLocalConsole(req: FastifyRequest): boolean {
  const ip = req.socket.remoteAddress ?? '';
  const loopback = ip === '127.0.0.1' || ip === '::1' || ip === '::ffff:127.0.0.1';
  const host = (req.headers.host ?? '').replace(/:\d+$/, '');
  const proxied = req.headers['x-forwarded-for'] ?? req.headers['cf-connecting-ip'] ?? req.headers.forwarded;
  return loopback && !proxied && (host === 'localhost' || host === '127.0.0.1' || host === '[::1]');
}

export class Auth {
  readonly #app: App;
  #devices = new Map<string, DeviceInfo | null>();
  #actors = new Map<string, Actor>();
  #seen = new Map<string, number>();
  /** Cihaz başına hatalı PIN denemeleri. */
  #tries = new Map<string, { count: number; until: number }>();
  /** Her istekte çalıştığı için hazır sorgudur. */
  readonly #findSession;

  constructor(app: App) {
    this.#app = app;
    this.#findSession = app.db.select().from(sessions).where(and(eq(sessions.tokenHash, sql.placeholder('hash')), eq(sessions.deviceId, sql.placeholder('device')), gt(sessions.expiresAt, sql.placeholder('now')))).prepare();
    app.bus.on((events) => {
      if (events.some((e) => e.topic === 'users' || e.topic === 'devices')) this.reset();
    });
  }
  reset(): void {
    this.#devices.clear();
    this.#actors.clear();
  }

  device(tokenValue: string | undefined): DeviceInfo | null {
    if (!tokenValue) return null;
    const hash = sha256(tokenValue);
    let info = this.#devices.get(hash);
    if (info === undefined) {
      const d = this.#app.db.select().from(devices).where(and(eq(devices.tokenHash, hash), isNull(devices.revokedAt))).get();
      info = d ? { id: d.id, name: d.name, mode: d.mode, stationId: d.stationId, registerId: d.registerId } : null;
      this.#devices.set(hash, info);
    }
    if (info) {
      const now = Date.now();
      if (now - (this.#seen.get(info.id) ?? 0) > 60_000) {
        this.#seen.set(info.id, now);
        const { id } = info;
        relaxed(this.#app.sqlite, () => this.#app.db.update(devices).set({ lastSeenAt: now }).where(eq(devices.id, id)).run());
      }
    }
    return info;
  }

  actor(userId: string): Actor | null {
    const cached = this.#actors.get(userId);
    if (cached) return cached;
    const db = this.#app.db;
    const row = db.select({ u: users, r: roles }).from(users).innerJoin(roles, eq(roles.id, users.roleId)).where(and(eq(users.id, userId), eq(users.active, true))).get();
    if (!row) return null;
    const set = new Set<Permission>(row.u.isOwner ? PERMISSIONS : row.r.permissions);
    if (!row.u.isOwner) {
      for (const p of row.u.grants) set.add(p);
      for (const p of row.u.denies) set.delete(p);
    }
    const areaIds = db.select().from(userAreas).where(eq(userAreas.userId, userId)).all().map((a) => a.areaId);
    const actor: Actor = { id: row.u.id, name: row.u.name, isOwner: row.u.isOwner, roleId: row.u.roleId, language: row.u.language, permissions: set, areaIds };
    this.#actors.set(userId, actor);
    return actor;
  }

  session(tokenValue: string | undefined, deviceId: string): Actor | null {
    if (!tokenValue) return null;
    const hash = sha256(tokenValue);
    const now = Date.now();
    const s = this.#findSession.get({ hash, device: deviceId, now });
    if (!s) return null;
    if (now - s.lastSeenAt > 60_000) relaxed(this.#app.sqlite, () => this.#app.db.update(sessions).set({ lastSeenAt: now, expiresAt: now + SESSION_MS }).where(eq(sessions.tokenHash, hash)).run());
    return this.actor(s.userId);
  }

  #throttle(deviceId: string): void {
    const t = this.#tries.get(deviceId);
    if (t && t.until > Date.now()) throw new AppError('TOO_MANY_TRIES', 429, { params: { seconds: Math.ceil((t.until - Date.now()) / 1000) } });
  }
  #failed(deviceId: string): never {
    const count = (this.#tries.get(deviceId)?.count ?? 0) + 1;
    const wait = count < 5 ? 0 : Math.min(15 * 2 ** (count - 5), 900) * 1000;
    this.#tries.set(deviceId, { count, until: Date.now() + wait });
    throw new AppError('WRONG_PIN', 401);
  }

  async login(ctx: Ctx, userId: string, pin: string): Promise<{ token: string; actor: Actor }> {
    const device = ctx.device;
    if (!device) throw new AppError('DEVICE_REQUIRED', 401);
    this.#throttle(device.id);
    const u = this.#app.db.select().from(users).where(and(eq(users.id, userId), eq(users.active, true))).get();
    if (!u || !(await verifyPin(pin, u.pinHash))) this.#failed(device.id);
    this.#tries.delete(device.id);
    const actor = this.actor(userId);
    if (!actor) throw new AppError('WRONG_PIN', 401);
    const value = token();
    this.#app.db.delete(sessions).where(lt(sessions.expiresAt, ctx.now)).run();
    this.#app.db.insert(sessions).values({ tokenHash: sha256(value), userId, deviceId: device.id, createdAt: ctx.now, lastSeenAt: ctx.now, expiresAt: ctx.now + SESSION_MS }).run();
    return { token: value, actor };
  }
  logout(tokenValue: string | undefined): void {
    if (tokenValue) this.#app.db.delete(sessions).where(eq(sessions.tokenHash, sha256(tokenValue))).run();
  }

  /** Yetkisi olan herhangi birinin PIN'i; kişi seçtirmeden tek adımda onay verir. */
  async approve(ctx: Ctx, pin: string, permission: Permission): Promise<{ token: string; approver: string }> {
    const deviceId = ctx.device?.id ?? 'x';
    this.#throttle(deviceId);
    for (const u of this.#app.db.select().from(users).where(eq(users.active, true)).all()) {
      const actor = this.actor(u.id);
      if (!actor?.permissions.has(permission)) continue;
      if (await verifyPin(pin, u.pinHash)) {
        this.#tries.delete(deviceId);
        const value = token(18);
        this.#app.db.delete(approvals).where(lt(approvals.expiresAt, ctx.now - 86_400_000)).run();
        this.#app.db.insert(approvals).values({ tokenHash: sha256(value), approverId: u.id, permission, expiresAt: ctx.now + APPROVAL_MS }).run();
        return { token: value, approver: u.name };
      }
    }
    return this.#failed(deviceId);
  }
  #useApproval(value: string, now: number): Ctx['approver'] {
    const row = this.#app.db.update(approvals).set({ usedAt: now }).where(and(eq(approvals.tokenHash, sha256(value)), isNull(approvals.usedAt), gt(approvals.expiresAt, now))).returning().get();
    if (!row) return null;
    const a = this.actor(row.approverId);
    return a ? { id: a.id, name: a.name, permission: row.permission } : null;
  }

  readonly context: ContextFactory = async (req, guard) => {
    // Başka bir siteden gelen istek çerezlerimizi kullanamasın.
    const origin = req.headers.origin;
    if (req.method !== 'GET' && origin && new URL(origin).host !== req.headers.host) throw new AppError('BAD_ORIGIN', 403);
    const level = guard.auth ?? 'user';
    const device = this.device(req.cookies[DEVICE_COOKIE]);
    const user = device ? this.session(req.cookies[SESSION_COOKIE], device.id) : null;
    const ctx = new Ctx(this.#app, user, device);
    if (level === 'none') return ctx;
    if (!device) throw new AppError('DEVICE_REQUIRED', 401);
    if (level === 'user' && !user && !(device.mode === 'kitchen' && (guard.perm === 'kitchen.view' || guard.anyPerm?.includes('kitchen.view')))) throw new AppError('LOGIN_REQUIRED', 401);
    const approval = req.headers['x-approval'];
    if (typeof approval === 'string') ctx.approver = this.#useApproval(approval, ctx.now);
    return ctx;
  };
}
