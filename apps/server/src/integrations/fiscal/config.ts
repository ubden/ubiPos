import { createHash } from 'node:crypto';
import type { FiscalBusiness } from '@ubipos/contracts';
import type { App } from '../../kernel/app.ts';

export interface HuginConfig {
  address: string;
  port: number;
  softwareId: string;
  hardwareId: string;
  serialNo: string;
  /** İlk eşlemede kaydedilen cihaz sertifikası (PEM) ve SHA-256 parmak izi. */
  certificate: string;
  fingerprint: string;
  merchant: string | null;
}
export const FISKALY_URL = 'https://kassensichv-middleware.fiskaly.com/api/v2';
export interface FiskalyConfig {
  baseUrl: string;
  apiKey: string;
  apiSecret: string;
  env: 'TEST' | 'LIVE' | null;
  /** Son tamamlanan kurulum adımı; yarım kalan kurulum buradan sürer. */
  done: 'keys' | 'tss' | 'personalized' | 'pin' | 'initialized' | 'client';
  tssId?: string;
  clientId?: string;
  adminPuk?: string;
  adminPin?: string;
  serial?: string;
}
export interface EpsonConfig {
  address: string;
  port: number;
  deviceId: string;
  development: boolean;
  done: 'connected' | 'setup' | 'client';
  puk?: string;
  adminPin?: string;
  timeAdminPin?: string;
  /** Yazıcıya kaydedilen sekiz karakterlik eşleme anahtarı. */
  secretKey?: string;
  serial?: string;
}
/** Kullanılmış her TSE'nin künyesi; denetim dışa aktarımı eski imzalar için de buna bakar. */
export interface TseModule {
  serial: string;
  adapter: string;
  algorithm: string;
  timeFormat: string;
  publicKey: string;
  certificate: string;
}
export interface FiscalConfig {
  simulator: { offline: boolean; failPercent: number };
  register: { printCopy: boolean; paymentTypes: { transfer: string; account: string; platform: string } };
  hugin?: HuginConfig;
  fiskaly?: FiskalyConfig;
  epson?: EpsonConfig;
  business: FiscalBusiness;
  modules: TseModule[];
}
const defaults = (): FiscalConfig => ({
  simulator: { offline: false, failPercent: 0 }, register: { printCopy: false, paymentTypes: { transfer: '', account: '', platform: '' } },
  business: { street: '', zip: '', city: '', taxNumber: '', vatId: '' }, modules: [],
});

/**
 * fiskaly parolası veritabanında şifrelidir; başka bilgisayara geri yüklenince yeniden yazılır.
 * TSE'nin PIN ve PUK'ları bilerek düz durur: kaybolurlarsa modüle bir daha girilemez, yedekle birlikte taşınmalıdırlar.
 */
export function fiscalConfig(app: App): FiscalConfig {
  const c = { ...defaults(), ...(app.settings.get('fiscal').config as Partial<FiscalConfig>) };
  return c.fiskaly ? { ...c, fiskaly: { ...c.fiskaly, apiSecret: app.secrets.open(c.fiskaly.apiSecret) ?? '' } } : c;
}
export function patchConfig(app: App, patch: Partial<FiscalConfig>): FiscalConfig {
  const { adapter } = app.settings.get('fiscal');
  const next = { ...fiscalConfig(app), ...patch };
  const stored = next.fiskaly ? { ...next, fiskaly: { ...next.fiskaly, apiSecret: next.fiskaly.apiSecret && app.secrets.seal(next.fiskaly.apiSecret) } } : next;
  app.settings.set('fiscal', { adapter, config: stored as unknown as Record<string, unknown> });
  return next;
}
export function rememberModule(app: App, m: TseModule): void {
  patchConfig(app, { modules: [...fiscalConfig(app).modules.filter((x) => x.serial !== m.serial), m] });
}
/** Kasanın seri numarası: kurulum boyunca değişmez, içinde `/` ve `_` olamaz (DSFinV-K). */
export const posSerial = (app: App): string => `QRA-${createHash('sha256').update(app.settings.get('serverId')).digest('hex').slice(0, 12).toUpperCase()}`;
