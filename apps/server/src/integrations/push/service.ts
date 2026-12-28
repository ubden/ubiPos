import type { Permission, PushSubscriptionInput, ServerEvent } from '@ubipos/contracts';
import { and, eq, isNull, ne, sql } from 'drizzle-orm';
import type { App, Ctx } from '../../kernel/app.ts';
import { AppError } from '../../kernel/errors.ts';
import { translator } from '../../kernel/i18n.ts';
import { devices, roles, users } from '../../modules/auth/schema.ts';
import { pushSubscriptions } from './schema.ts';
import { type Keys, makeKeys, send } from './webpush.ts';

export interface PushMessage { title: string; body: string; tag?: string; url?: string }
export type PushTo = { roleIds: string[] } | { userIds: string[] } | { permission: Permission };
const RETRY_MS = [2_000, 15_000];

/** Ekranı kapalı telefona bildirim. Yerel ağdaki anlık uyarının yerine geçmez, internet yoksa sessizce atlanır. */
export class PushService {
  readonly app: App;
  /** Yalnız tarayıcı üreticilerinin bildirim sunucularına istek gider. */
  readonly hosts: RegExp[] = [/^fcm\.googleapis\.com$/, /\.push\.services\.mozilla\.com$/, /\.push\.apple\.com$/, /\.notify\.windows\.com$/];
  #off: (() => void) | undefined;
  #jobs = new Set<Promise<void>>();
  #stopped = false;

  constructor(app: App) {
    this.app = app;
  }
  start(): void {
    this.#stopped = false;
    this.#off = this.app.bus.on((events) => {
      if (this.enabled) for (const e of events) if (e.type) this.#onEvent(e);
    });
  }
  stop(): void {
    this.#stopped = true;
    this.#off?.();
  }
  /** Testler gönderimin bitmesini bekler. */
  async settled(): Promise<void> {
    while (this.#jobs.size) await Promise.allSettled([...this.#jobs]);
  }
  get enabled(): boolean {
    return this.app.settings.get('network').push;
  }
  count(): number {
    return this.app.db.select({ n: sql<number>`count(*)` }).from(pushSubscriptions).get()?.n ?? 0;
  }
  #keys(): Keys {
    const saved = this.app.settings.get('push');
    const secret = saved && this.app.secrets.open(saved.privateKey);
    if (saved && secret) return { publicKey: saved.publicKey, privateKey: secret };
    const made = makeKeys();
    this.app.settings.set('push', { publicKey: made.publicKey, privateKey: this.app.secrets.seal(made.privateKey) });
    return made;
  }
  publicKey(): string {
    return this.#keys().publicKey;
  }
  subscribe(ctx: Ctx, input: PushSubscriptionInput): void {
    if (!this.enabled) throw new AppError('PUSH_OFF', 409);
    if (!this.hosts.some((h) => h.test(new URL(input.endpoint).host)) || Buffer.from(input.p256dh, 'base64url').length !== 65) throw new AppError('BAD_REQUEST', 400);
    const row = { ...input, userId: ctx.user?.id as string, deviceId: ctx.device?.id as string, createdAt: ctx.now, failedAt: null };
    ctx.db.insert(pushSubscriptions).values(row).onConflictDoUpdate({ target: pushSubscriptions.endpoint, set: row }).run();
    // Bir cihazın tek aboneliği olur; tarayıcı adresi yenilediğinde eskisi kalmaz.
    ctx.db.delete(pushSubscriptions).where(and(eq(pushSubscriptions.deviceId, row.deviceId), ne(pushSubscriptions.endpoint, input.endpoint))).run();
  }
  unsubscribe(ctx: Ctx, endpoint: string): void {
    ctx.db.delete(pushSubscriptions).where(and(eq(pushSubscriptions.endpoint, endpoint), eq(pushSubscriptions.deviceId, ctx.device?.id ?? ''))).run();
  }

  notify(to: PushTo, message: PushMessage): void {
    this.#send(to, () => message);
  }
  #onEvent(e: ServerEvent): void {
    const d = (e.data ?? {}) as Record<string, string | null | undefined>;
    const say = (key: string, params: Record<string, string>) => (lang: string) => translator(lang, 'common')(`alerts.${key}`, params);
    const table = (lang: string) => translator(lang, 'floor')('table', { name: d.table ?? '' });
    if (e.type === 'ticket_ready' && d.waiterId) this.#send({ userIds: [d.waiterId] }, (l) => ({ title: say('ready', { what: d.title ?? '' })(l), body: d.station ?? '', tag: `ready:${d.ticketId}`, url: `/order/${d.orderId}` }));
    else if (e.type === 'guest_call') this.#send(d.waiterId ? { userIds: [d.waiterId] } : { permission: 'orders.take' }, (l) => ({ title: say(d.kind === 'bill' ? 'guestBill' : 'guestCall', { table: table(l) })(l), body: '', tag: `call:${d.table}`, url: '/floor' }));
    else if (e.type === 'guest_order' && !d.auto) this.#send({ permission: 'guest.manage' }, (l) => ({ title: say('guestOrder', { table: table(l) })(l), body: '', tag: `guest:${d.table}`, url: '/floor' }));
  }
  #send(to: PushTo, message: (lang: string) => PushMessage): void {
    if (!this.enabled || this.#stopped) return;
    const { db } = this.app;
    const wants = (u: typeof users.$inferSelect, role: Permission[]) =>
      'userIds' in to ? to.userIds.includes(u.id) : 'roleIds' in to ? !to.roleIds.length || to.roleIds.includes(u.roleId) : u.isOwner || (!u.denies.includes(to.permission) && (role.includes(to.permission) || u.grants.includes(to.permission)));
    const rows = db.select({ s: pushSubscriptions, u: users, role: roles.permissions }).from(pushSubscriptions)
      .innerJoin(users, eq(users.id, pushSubscriptions.userId)).innerJoin(roles, eq(roles.id, users.roleId)).innerJoin(devices, eq(devices.id, pushSubscriptions.deviceId))
      .where(and(eq(users.active, true), isNull(devices.revokedAt))).all().filter((r) => wants(r.u, r.role));
    if (!rows.length) return;
    const keys = this.#keys();
    for (const { s, u } of rows) {
      const job = this.#deliver(s, JSON.stringify(message(u.language ?? this.app.settings.get('venue').language)), keys).catch((err) => this.app.log.error(err));
      this.#jobs.add(job);
      void job.finally(() => this.#jobs.delete(job));
    }
  }
  async #deliver(s: typeof pushSubscriptions.$inferSelect, text: string, keys: Keys): Promise<void> {
    for (const wait of [...RETRY_MS, 0]) {
      const { result, why } = await send(s, text, keys);
      if (this.#stopped) return;
      const mine = eq(pushSubscriptions.endpoint, s.endpoint);
      if (result === 'gone') return void this.app.db.delete(pushSubscriptions).where(mine).run();
      if (result === 'ok') return void (s.failedAt && this.app.db.update(pushSubscriptions).set({ failedAt: null }).where(mine).run());
      if (result === 'refused' || !wait) this.app.log.warn({ host: new URL(s.endpoint).host, why }, 'bildirim gönderilemedi');
      if (result === 'refused' || !wait) return void this.app.db.update(pushSubscriptions).set({ failedAt: Date.now() }).where(mine).run();
      await new Promise((r) => setTimeout(r, wait).unref());
    }
  }
}
