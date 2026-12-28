import {
  CALLER_ID_DEFAULTS, type CallerIdSettings, type MailSettings, type NetworkSettings, type OrderSettings, type PrivacySettings, presetTemplate, type QrMenuSettings, type ReceiptSettings, type ReleaseView, type Section, type TemplateKind, type UpdateSettings, type VenueSettings, zMailSettings, zOrderSettings, zPrivacySettings,
  zQrMenu, zReceiptSettings, zUpdateSettings,
} from '@ubipos/contracts';
import type { CountryCode } from '@ubipos/core';
import { settings } from '../modules/system/schema.ts';
import type { Db } from '../db/client.ts';

export interface SettingsMap {
  serverId: string;
  setupDone: boolean;
  /** Demo verisiyle kurulan işletme; örnek kişilerin PIN'leri giriş ekranında yazar. */
  demo: { pins: Record<string, string> } | null;
  country: CountryCode;
  venue: VenueSettings;
  receipt: ReceiptSettings;
  templates: Record<TemplateKind, Section[]>;
  orders: OrderSettings;
  privacy: PrivacySettings;
  fiscal: { adapter: string; config: Record<string, unknown> };
  qrMenu: QrMenuSettings;
  /** `key` ve `secret` şifrelidir; yanıtlarda dönmez. */
  callerId: CallerIdSettings;
  network: NetworkSettings;
  /** Bildirim anahtarı; gizli yarısı şifrelidir. */
  push: { publicKey: string; privateKey: string } | null;
  backup: { hour: number; keep: number };
  /** `secret` şifrelidir; yanıtlarda dönmez. */
  mail: MailSettings & { secret: string };
  updates: UpdateSettings;
  /** `version` en son çalışan sürümdür; `tried` kurma denemesinin, `startedAt` süren güncellemenin zamanı. */
  updateState: { version: string; release: ReleaseView | null; checkedAt: number | null; tried: number | null; startedAt: number | null };
}

const DEFAULTS: { [K in keyof SettingsMap]?: () => SettingsMap[K] } = {
  setupDone: () => false,
  demo: () => null,
  receipt: () => zReceiptSettings.parse({}),
  templates: () => ({ receipt: presetTemplate('receipt'), pre_bill: presetTemplate('pre_bill'), kitchen: presetTemplate('kitchen') }),
  orders: () => zOrderSettings.parse({ voidReasons: [], compReasons: [] }),
  privacy: () => zPrivacySettings.parse({}),
  fiscal: () => ({ adapter: 'none', config: {} }),
  qrMenu: () => zQrMenu.parse({}),
  callerId: () => CALLER_ID_DEFAULTS,
  network: () => ({ secure: false, push: false }),
  push: () => null,
  backup: () => ({ hour: 4, keep: 14 }),
  mail: () => ({ ...zMailSettings.parse({}), secret: '' }),
  updates: () => zUpdateSettings.parse({}),
  updateState: () => ({ version: '', release: null, checkedAt: null, tried: null, startedAt: null }),
};

export class Settings {
  #cache = new Map<string, unknown>();
  #db: Db;
  constructor(db: Db) {
    this.#db = db;
    this.reload();
  }
  reload(): void {
    this.#cache.clear();
    for (const row of this.#db.select().from(settings).all()) this.#cache.set(row.key, row.value);
  }
  get<K extends keyof SettingsMap>(key: K): SettingsMap[K] {
    if (this.#cache.has(key)) return this.#cache.get(key) as SettingsMap[K];
    const make = DEFAULTS[key];
    if (!make) throw new Error(`setting "${key}" is not set`);
    return make();
  }
  has(key: keyof SettingsMap): boolean {
    return this.#cache.has(key);
  }
  set<K extends keyof SettingsMap>(key: K, value: SettingsMap[K]): void {
    const row = { key, value, updatedAt: Date.now() };
    this.#db.insert(settings).values(row).onConflictDoUpdate({ target: settings.key, set: { value: row.value, updatedAt: row.updatedAt } }).run();
    this.#cache.set(key, value);
  }
}
