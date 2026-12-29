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
  /** BSI belge numarası; vergi dairesine bildirilir. */
  certId?: string;
}
export interface FiscalConfig {
  simulator: { offline: boolean; failPercent: number };
  register: { printCopy: boolean; paymentTypes: { transfer: string; account: string; platform: string } };
  hugin?: HuginConfig;
  fiskaly?: FiskalyConfig;
  epson?: EpsonConfig;
  business: FiscalBusiness;
  /** Bildirimin yapıldığı andaki TSE; TSE değişince yeniden bildirmek gerekir. */
  reportedFor?: string;
  modules: TseModule[];
}
const defaults = (): FiscalConfig => ({
  simulator: { offline: false, failPercent: 0 }, register: { printCopy: false, paymentTypes: { transfer: '', account: '', platform: '' } },
  business: { street: '', zip: '', city: '', taxNumber: '', vatId: '', economicId: '', purchasedOn: '', reportedOn: '', certId: '' }, modules: [],
});

/**
 * fiskaly parolası veritabanında şifrelidir; başka bilgisayara geri yüklenince yeniden yazılır.
 * TSE'nin PIN ve PUK'ları bilerek düz durur: kaybolurlarsa modüle bir daha girilemez, yedekle birlikte taşınmalıdırlar.
 */
export function fiscalConfig(app: App): FiscalConfig {
  const base = defaults();
  const saved = app.settings.get('fiscal').config as Partial<FiscalConfig>;
  const c = { ...base, ...saved, business: { ...base.business, ...saved.business } };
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
  const { modules } = fiscalConfig(app);
  const certId = modules.find((x) => x.serial === m.serial)?.certId;
  patchConfig(app, { modules: [...modules.filter((x) => x.serial !== m.serial), certId ? { ...m, certId } : m] });
}
/** Şu an seçili bağlantının modülü. */
export function currentModule(app: App): TseModule | undefined {
  const { adapter } = app.settings.get('fiscal');
  return fiscalConfig(app).modules.findLast((m) => m.adapter === adapter);
}
/** Belge numarası modülündür, işletmenin değil: TSE değişince yenisi istenir. */
export function saveBusiness(app: App, { certId, ...business }: FiscalBusiness): void {
  const old = fiscalConfig(app);
  const now = currentModule(app);
  patchConfig(app, {
    business: { ...business, certId: '' },
    modules: old.modules.map((m) => (m.serial === now?.serial ? { ...m, certId } : m)),
    ...(business.reportedOn === old.business.reportedOn ? {} : { reportedFor: business.reportedOn ? (now?.serial ?? '') : '' }),
  });
}
/** Kasanın seri numarası: kurulum boyunca değişmez, içinde `/` ve `_` olamaz (DSFinV-K). */
export const posSerial = (app: App): string => `QRA-${createHash('sha256').update(app.settings.get('serverId')).digest('hex').slice(0, 12).toUpperCase()}`;
