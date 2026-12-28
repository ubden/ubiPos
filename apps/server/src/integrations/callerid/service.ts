import { timingSafeEqual } from 'node:crypto';
import { CALLER_ID_DEFAULTS, type CallerIdSave, type CallerIdSettings, type CallerIdView, type CallSourceId, type SourceHealth, type zTestCall } from '@ubipos/contracts';
import { newId } from '@ubipos/core';
import { and, desc, eq, gt, inArray, sql } from 'drizzle-orm';
import type { z } from 'zod';
import { type App, Ctx } from '../../kernel/app.ts';
import { sha256, token } from '../../kernel/crypto.ts';
import { AppError } from '../../kernel/errors.ts';
import { nextSecret } from '../../kernel/secrets.ts';
import { calls, customerPhones } from '../../modules/customers/schema.ts';
import { findByPhone, normalizePhone } from '../../modules/customers/service.ts';
import type { CallEvent, CallerSource } from './adapter.ts';
import { announce, type CallRow, forgetCalls } from './calls.ts';
import { CidshowSource, dllPathOk } from './cidshow.ts';
import { FritzboxSource } from './fritzbox.ts';
import { NetgsmSource } from './netgsm.ts';
import { flatten, WebhookSource } from './webhook.ts';

/** Aynı arama iki kaynaktan veya santralin birkaç dahilisinden bu süre içinde yeniden bildirilebilir. */
const SAME_MS = 10_000;
const HOUR = 3_600_000;
const OFF: SourceHealth = { state: 'off', code: null, detail: null, lastAt: null };
type Live = Exclude<CallSourceId, 'simulator'>;

export class CallerIdService {
  readonly app: App;
  readonly #sources = new Map<Live, { key: string; source: CallerSource }>();
  /** Birleştirilen aramanın öbür kimliği: sonraki haberleri de aynı kayda gider. */
  readonly #alias = new Map<string, string>();
  constructor(app: App) {
    this.app = app;
  }
  get config(): CallerIdSettings {
    const s = this.app.settings.get('callerId');
    const d = CALLER_ID_DEFAULTS;
    return { webhook: { ...d.webhook, ...s.webhook }, cidshow: { ...d.cidshow, ...s.cidshow }, netgsm: { ...d.netgsm, ...s.netgsm }, fritzbox: { ...d.fritzbox, ...s.fritzbox } };
  }
  start(): void {
    this.cleanup();
    this.apply();
  }
  async stop(): Promise<void> {
    for (const { source } of this.#sources.values()) source.stop();
    this.#sources.clear();
  }
  cleanup(now = Date.now()): void {
    if (this.app.settings.get('setupDone')) forgetCalls(this.app, now);
  }

  /** Ayarı değişen kaynak kapanıp yeniden açılır, diğerlerine dokunulmaz. */
  apply(): void {
    const c = this.config;
    const wanted: Record<Live, (() => CallerSource) | null> = {
      webhook: c.webhook.on ? () => new WebhookSource() : null,
      cidshow: c.cidshow.on ? () => new CidshowSource({ dllPath: c.cidshow.dllPath }) : null,
      netgsm: c.netgsm.on ? () => new NetgsmSource({ username: c.netgsm.username, password: this.app.secrets.open(c.netgsm.secret) ?? '' }) : null,
      fritzbox: c.fritzbox.on && c.fritzbox.host ? () => new FritzboxSource(c.fritzbox.host) : null,
    };
    for (const id of Object.keys(wanted) as Live[]) {
      const key = JSON.stringify(c[id]);
      const old = this.#sources.get(id);
      const make = wanted[id];
      if (make && old?.key === key) continue;
      old?.source.stop();
      this.#sources.delete(id);
      if (make) this.use(id, make(), key);
    }
  }
  /** Kaynağı bağlar; testler sahte kaynağı buradan verir. */
  use(id: Live, source: CallerSource, key = ''): void {
    this.#sources.set(id, { key, source });
    source.start((e) => {
      try {
        this.receive(e);
      } catch (err) {
        this.app.log.error(err, 'arayan numara');
      }
    });
  }

  /** Aramayı kaydeder ve ekranlara duyurur. Aynı aramanın tekrar gelen haberi yeni kart açmaz. */
  receive(e: CallEvent): string | null {
    if (!this.app.settings.get('setupDone')) return null;
    const ctx = new Ctx(this.app, null, null, e.at);
    return ctx.run(() => {
      const n = e.number ? normalizePhone(this.app, e.number) : null;
      const alias = e.callId ? `${e.source}/${e.callId}` : null;
      const known = this.#find(ctx, e, alias, n?.normalized ?? null);
      if (known) {
        if (alias && known.externalId !== e.callId) this.#remember(alias, known.id);
        return this.#progress(ctx, known, e);
      }
      // Başlangıcını duymadığımız aramanın sonu bir şey anlatmaz.
      if (e.type !== 'ringing' && e.type !== 'missed') return null;
      const row = ctx.db.insert(calls).values({
        id: newId(), source: e.source, externalId: e.callId ?? null, line: e.line.slice(0, 40), number: n?.display ?? null, normalized: n?.normalized ?? null, name: e.name ?? null, customerId: n ? findByPhone(ctx, n.normalized) : null, status: e.type, at: e.at,
      }).returning().get();
      announce(ctx, row);
      return row.id;
    });
  }
  #find(ctx: Ctx, e: CallEvent, alias: string | null, normalized: string | null): CallRow | undefined {
    const { db } = ctx;
    if (e.callId && alias) {
      const id = this.#alias.get(alias);
      const hit = db.select().from(calls).where(and(...(id ? [eq(calls.id, id)] : [eq(calls.source, e.source), eq(calls.externalId, e.callId)]), gt(calls.at, e.at - 12 * HOUR))).orderBy(desc(calls.at)).get();
      if (hit) return hit;
      if (e.type === 'answered' || e.type === 'ended') return undefined;
    }
    // Art arda denenen arama her seferinde kart açar.
    if (e.source === 'simulator') return undefined;
    // Kimliksiz kaynakta aramanın sonu numaradan bulunur.
    const since = e.type === 'ringing' ? e.at - SAME_MS : e.at - 2 * HOUR;
    return db.select().from(calls).where(gt(calls.at, since)).orderBy(desc(calls.at)).limit(50).all().find((c) => {
      const sameLine = c.source !== e.source || !c.line || !e.line || c.line === e.line.slice(0, 40);
      if (e.type !== 'ringing' && c.status !== 'ringing' && c.status !== 'answered') return false;
      return normalized ? c.normalized === normalized && sameLine : !c.normalized && c.source === e.source && c.line === e.line.slice(0, 40);
    });
  }
  #progress(ctx: Ctx, c: CallRow, e: CallEvent): string {
    const done = c.status === 'ended' || c.status === 'missed';
    // Çalarken kapanan arama cevapsızdır.
    const status = e.type === 'ringing' || done ? c.status : e.type === 'ended' || e.type === 'missed' ? (c.status === 'answered' ? 'ended' : 'missed') : e.type;
    const name = c.name ?? e.name ?? null;
    if (status === c.status && name === c.name) return c.id;
    announce(ctx, ctx.db.update(calls).set({ status, name }).where(eq(calls.id, c.id)).returning().get());
    return c.id;
  }
  #remember(alias: string, id: string): void {
    this.#alias.set(alias, id);
    if (this.#alias.size > 200) this.#alias.delete(this.#alias.keys().next().value as string);
  }

  /** Deneme araması: numara yazılmadıysa kayıtlı bir müşteri seçilir. */
  test(input: z.output<typeof zTestCall>): string | null {
    const number = input.hidden ? null : input.number || (this.app.db.select({ raw: customerPhones.raw }).from(customerPhones).orderBy(sql`random()`).get()?.raw ?? null);
    return this.receive({ source: 'simulator', callId: newId(), line: '1', number, at: Date.now(), type: 'ringing', raw: null });
  }

  /** Adresteki anahtar doğruysa isteği işler. Kapalıyken ve yanlış anahtarda yanıt aynıdır. */
  hook(key: string, ...parts: unknown[]): void {
    const { on, key: sealed } = this.config.webhook;
    const real = sealed ? this.app.secrets.open(sealed) : null;
    const same = timingSafeEqual(Buffer.from(sha256(key)), Buffer.from(sha256(real ?? token(24))));
    const source = this.#sources.get('webhook')?.source;
    if (!on || !real || !same || !(source instanceof WebhookSource)) throw new AppError('NOT_FOUND', 404, { params: { entity: 'route' } });
    source.take(flatten(...parts));
  }
  hookPath(): string | null {
    const key = this.app.secrets.open(this.config.webhook.key);
    return key ? `/api/callerid/hook/${key}` : null;
  }
  renewHook(ctx: Ctx): string {
    const c = this.config;
    this.app.settings.set('callerId', { ...c, webhook: { ...c.webhook, key: this.app.secrets.seal(token(24)) } });
    ctx.audit('settings.callerid_key', 'settings', 'callerId');
    ctx.emit('settings', 'callerId');
    ctx.after(() => this.apply());
    return this.hookPath() as string;
  }

  save(ctx: Ctx, input: CallerIdSave): void {
    const old = this.config;
    if (input.cidshow.dllPath && !dllPathOk(input.cidshow.dllPath)) throw new AppError('BAD_DLL_PATH');
    if (input.fritzbox.on && !input.fritzbox.host) throw new AppError('ADDRESS_MISSING');
    const secret = nextSecret(this.app.secrets, input.netgsm.password, old.netgsm.secret);
    if (input.netgsm.on && (!input.netgsm.username || !secret)) throw new AppError('LOGIN_MISSING');
    this.app.settings.set('callerId', {
      webhook: { on: input.webhook.on, key: old.webhook.key && this.app.secrets.open(old.webhook.key) ? old.webhook.key : this.app.secrets.seal(token(24)) },
      cidshow: input.cidshow, netgsm: { on: input.netgsm.on, username: input.netgsm.username, secret }, fritzbox: input.fritzbox,
    });
    ctx.audit('settings.callerid', 'settings', 'callerId', { on: (['webhook', 'cidshow', 'netgsm', 'fritzbox'] as const).filter((k) => input[k].on) });
    ctx.emit('settings', 'callerId');
    ctx.after(() => this.apply());
  }
  view(): CallerIdView {
    const c = this.config;
    const ids: Live[] = ['webhook', 'cidshow', 'netgsm', 'fritzbox'];
    // Sunucu yeniden başlasa da son haberin ne zaman geldiği bilinsin.
    const last = new Map(this.app.db.select({ source: calls.source, at: sql<number>`max(${calls.at})` }).from(calls).where(inArray(calls.source, ids)).groupBy(calls.source).all().map((x) => [x.source, x.at]));
    const health = (id: Live): SourceHealth => {
      const h = this.#sources.get(id)?.source.health() ?? OFF;
      return { ...h, lastAt: h.lastAt ?? last.get(id) ?? null };
    };
    return {
      webhook: { on: c.webhook.on, health: health('webhook') }, cidshow: { on: c.cidshow.on, dllPath: c.cidshow.dllPath, supported: process.platform === 'win32', health: health('cidshow') },
      netgsm: { on: c.netgsm.on, username: c.netgsm.username, hasPassword: !!c.netgsm.secret, health: health('netgsm') }, fritzbox: { on: c.fritzbox.on, host: c.fritzbox.host, health: health('fritzbox') },
    };
  }
}
