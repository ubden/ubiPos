import type { DeviceMode, FloorView, Permission, ServerEvent, Topic } from '@ubipos/contracts';
import { businessDate, COUNTRIES, type CountryProfile } from '@ubipos/core';
import { sql } from 'drizzle-orm';
import type { Config } from '../config.ts';
import type { Db, Sqlite } from '../db/client.ts';
import type { CallerIdService } from '../integrations/callerid/service.ts';
import type { FiscalService } from '../integrations/fiscal/service.ts';
import type { MailService } from '../integrations/mail/service.ts';
import type { PrintService } from '../integrations/printing/service.ts';
import type { PushService } from '../integrations/push/service.ts';
import { auditLog, counters } from '../modules/system/schema.ts';
import type { BackupService } from '../modules/backup/service.ts';
import type { NetworkService } from '../modules/network/service.ts';
import type { RuleService } from '../modules/rules/service.ts';
import type { UpdateService } from '../modules/updates/service.ts';
import type { Bus } from './bus.ts';
import type { Commands } from './commands.ts';
import { AppError } from './errors.ts';
import type { LiveView } from './live-view.ts';
import type { Secrets } from './secrets.ts';
import type { Settings } from './settings.ts';

export interface Logger {
  info(obj: unknown, msg?: string): void;
  warn(obj: unknown, msg?: string): void;
  error(obj: unknown, msg?: string): void;
}

export interface App {
  config: Config;
  sqlite: Sqlite;
  db: Db;
  bus: Bus;
  commands: Commands;
  settings: Settings;
  secrets: Secrets;
  log: Logger;
  printing: PrintService;
  fiscal: FiscalService;
  callerId: CallerIdService;
  push: PushService;
  network: NetworkService;
  mail: MailService;
  backup: BackupService;
  rules: RuleService;
  updates: UpdateService;
  floor: LiveView<FloorView>;
  /** Sunucuyu aynı süreçte yeniden başlatır; geri yükleme ve ağ ayarı için. */
  restart?: () => void;
}

export interface Actor {
  id: string;
  name: string;
  isOwner: boolean;
  language: string | null;
  roleId: string;
  permissions: ReadonlySet<Permission>;
  areaIds: string[];
}
export interface DeviceInfo {
  id: string;
  name: string;
  mode: DeviceMode;
  stationId: string | null;
  registerId: string | null;
}

export const countryOf = (app: App): CountryProfile => COUNTRIES[app.settings.get('country')];
export const today = (app: App, at = Date.now()): string =>
  businessDate(at, countryOf(app).timeZone, app.settings.get('venue').dayStartMinutes);

/** Bir isteğin bağlamı. Komutlarda tüm iş tek veritabanı işlemindedir; olaylar ancak işlem bitince yayımlanır. */
export class Ctx {
  readonly app: App;
  readonly now: number;
  readonly user: Actor | null;
  readonly device: DeviceInfo | null;
  approver: { id: string; name: string; permission: Permission } | null = null;
  #events: ServerEvent[] = [];
  #after: (() => void)[] = [];

  constructor(app: App, user: Actor | null = null, device: DeviceInfo | null = null, now = Date.now()) {
    this.app = app;
    this.user = user;
    this.device = device;
    this.now = now;
  }
  get db(): Db {
    return this.app.db;
  }
  get businessDate(): string {
    return today(this.app, this.now);
  }
  get lang(): string {
    return this.user?.language ?? this.app.settings.get('venue').language;
  }
  emit(topic: Topic, id?: string, extra?: { type: string; data?: unknown; to?: string[] }): void {
    if (!extra && this.#events.some((e) => e.topic === topic && e.id === id && !e.type)) return;
    this.#events.push({ topic, ...(id ? { id } : {}), ...extra });
  }
  /** İşlem başarıyla bittikten sonra çalışır (yazıcıyı uyandırmak gibi). */
  after(fn: () => void): void {
    this.#after.push(fn);
  }
  has(permission: Permission): boolean {
    return this.user?.permissions.has(permission) ?? (this.device?.mode === 'kitchen' && permission === 'kitchen.view');
  }
  /** Yetki yoksa yönetici onayı aranır; o da yoksa ekran PIN sorar. */
  require(permission: Permission): void {
    if (this.has(permission)) return;
    if (this.approver?.permission === permission) return;
    throw new AppError('FORBIDDEN', 403, { permission });
  }
  audit(action: string, entity: string, entityId: string | null, details?: Record<string, unknown>): void {
    this.db.insert(auditLog).values({
      at: this.now, businessDate: this.app.settings.has('venue') ? this.businessDate : new Date(this.now).toISOString().slice(0, 10),
      userId: this.user?.id ?? null, userName: this.user?.name ?? null, approverId: this.approver?.id ?? null, approverName: this.approver?.name ?? null,
      deviceId: this.device?.id ?? null, action, entity, entityId, details: details ?? null,
    }).run();
    this.app.rules.onAudit(this, action, entity, entityId, details);
  }
  /** Boşluksuz artan sayaç. */
  next(key: string): number {
    const row = this.db.insert(counters).values({ key, value: 1 }).onConflictDoUpdate({ target: counters.key, set: { value: sql`${counters.value} + 1` } })
      .returning({ value: counters.value }).get();
    return row.value;
  }
  /** İşlem geri alınırsa o sırada biriken olaylar da atılır. */
  mark(): [events: number, after: number] {
    return [this.#events.length, this.#after.length];
  }
  reset([events, after]: [events: number, after: number]): void {
    this.#events.length = events;
    this.#after.length = after;
  }
  tx<T>(fn: () => T): T {
    const mark = this.mark();
    try {
      return this.app.sqlite.transaction(fn).immediate();
    } catch (e) {
      this.reset(mark);
      throw e;
    }
  }
  flush(): void {
    const events = this.#events;
    const after = this.#after;
    this.#events = [];
    this.#after = [];
    this.app.bus.publish(events);
    for (const fn of after) fn();
  }
  /** İşlemi yapar ve olayları hemen yayımlar; istek dışındaki işler için. */
  run<T>(fn: () => T): T {
    const out = this.tx(fn);
    this.flush();
    return out;
  }
}
