import { z } from 'zod';
import { zDate, zText } from './common.ts';

const zHost = z.string().trim().regex(/^[A-Za-z0-9.-]{1,200}$/);
const zPort = z.number().int().min(1).max(65_535);
const zSecret = z.string().trim().min(1).max(400);

export const zFiscalAdapter = z.object({ adapter: z.string().min(1).max(40) });
export const zFiscalSimulator = z.object({
  offline: z.boolean(),
  /** Yüzde kaç işlemin başarısız olacağı. */
  failPercent: z.number().int().min(0).max(100),
});
export const zHuginPair = z.object({
  address: zHost, port: zPort.default(4443),
  /** Yazılımı kullanan işletmenin vergi numarası. */
  softwareId: z.string().trim().regex(/^\d{10,11}$/),
  /** Bu bilgisayarın ağ kartı adresi (MAC). */
  hardwareId: z.string().trim().min(4).max(60),
  serialNo: z.string().trim().max(40).default(''),
  /** Cihaz değişti: eski sertifika unutulur ve yenisi kaydedilir. */
  replace: z.boolean().default(false),
});
const zCode = z.string().trim().regex(/^[A-Z_]{0,40}$/).default('');
export const zRegisterOptions = z.object({
  /** Cihazın verdiği fişe ek olarak programın bilgi fişi de basılır. */
  printCopy: z.boolean(),
  /** Belgede yer almayan ödeme türlerinin üreticiden alınan kodları; boşsa o tür cihaza gönderilmez. */
  paymentTypes: z.object({ transfer: zCode, account: zCode, platform: zCode }).default({ transfer: '', account: '', platform: '' }),
});
/** Anahtar açık ağdan şifresiz gitmesin: http yalnız aynı bilgisayar için geçerlidir. */
const zSecureUrl = z.url({ protocol: /^https?$/ }).max(200).refine((u) => /^https:|^http:\/\/(localhost|127\.0\.0\.1)[:/]/.test(u));
export const zFiskalyKeys = z.object({ apiKey: zSecret, apiSecret: zSecret, baseUrl: zSecureUrl.optional() });
export const zEpsonConnect = z.object({
  address: zHost, port: zPort.default(8009), deviceId: z.string().trim().regex(/^[\w-]{1,30}$/).default('local_TSE'),
  /** Geliştirici modülü: sertifikasızdır, satışlar eğitim sayılır. */
  development: z.boolean().default(false),
});
/** Boş bırakılan değerleri sunucu üretir. Daha önce kurulmuş modülde eldeki değerler girilir. */
export const zEpsonSetup = z.object({
  puk: z.string().regex(/^[\x21-\x7e]{6}$/).optional(), adminPin: z.string().regex(/^[\x21-\x7e]{5}$/).optional(), timeAdminPin: z.string().regex(/^[\x21-\x7e]{5}$/).optional(),
});
/** BSI'nin verdiği belge numarası (AEAO zu § 146a, Nr. 1.16.2.2). */
export const BSI_ID = /^BSI-K-TR-\d{4}-\d{4}(-MA-\d{2})?$/;
const zDay = z.union([z.literal(''), zDate]).default('');
export const zFiscalBusiness = z.object({
  street: zText.max(60).default(''), zip: zText.max(10).default(''), city: zText.max(62).default(''),
  taxNumber: zText.max(20).default(''), vatId: zText.max(15).default(''),
  /** Wirtschafts-Identifikationsnummer; verilmişse bildirimde istenir. */
  economicId: zText.max(20).default(''),
  /** Kasanın alındığı ve vergi dairesine bildirildiği gün. */
  purchasedOn: zDay, reportedOn: zDay,
  /** Kullanılan TSE'nin BSI belge numarası. */
  certId: z.union([z.literal(''), zText.regex(BSI_ID)]).default(''),
});
export type FiscalBusiness = z.infer<typeof zFiscalBusiness>;
export const zFiscalResolve = z.object({
  /** check: cihaza sor. sold / not_sold: kasiyer cihazdaki fişe bakarak söyler. */
  action: z.enum(['check', 'sold', 'not_sold']),
  documentNo: zText.max(40).default(''),
  reason: zText.max(200).default(''),
});
export const zAuditExport = z.object({ from: zDate, to: zDate });

export type FiscalKind = 'register' | 'tse';
export interface FiscalRecordView {
  id: string; adapter: string; kind: 'order_open' | 'order_lines' | 'sale' | 'refund' | 'day_close' | 'transfer' | 'cash'; status: 'pending' | 'ok' | 'failed' | 'offline';
  orderId: string | null; billId: string | null; title: string; amount: number | null; documentNo: string | null; error: string | null; startedAt: number; userName: string | null;
}
export interface FiscalOutageView { id: string; adapter: string; reason: string; startedAt: number; endedAt: number | null }
export interface FiscalStep { key: string; done: boolean }
export interface FiscalResolveResult { status: FiscalRecordView['status']; /** Sorgudan kesin yanıt çıkmadıysa kasiyer karar verir. */ unknown: boolean; documentNo: string | null }
/** Bağlantı sınamasının sonucu; ekranda satır satır gösterilir. */
export interface FiscalCheck { serial: string | null; details: { key: string; value: string }[] }
/** Gerçek satıştan önce tamamlanması gerekenler (Almanya). */
export interface FiscalTodo {
  key: 'tse' | 'venue' | 'business' | 'printer' | 'certificate' | 'report';
  done: boolean;
  /** Sertifikanın bittiği gün (epoch ms). */
  until?: number;
  /** Bildirimin son günü. */
  due?: string;
}
/** Sertifikasız TSE'ye gönderilen örnek kayıtların sonucu. */
export const TRIAL_CHECKS = ['number', 'counter', 'time', 'serial', 'signature', 'qr'] as const;
export interface FiscalTrial {
  ok: boolean;
  steps: { key: 'order' | 'sale' | 'refund'; ms: number; number: number | null; failed: (typeof TRIAL_CHECKS)[number][]; error: string | null }[];
}
export interface FiscalView {
  adapter: string; kind: FiscalKind; adapters: string[]; vendors: string[]; training: boolean;
  /** Kurulumu bitmiş ve satışa hazır. */
  ready: boolean;
  posSerial: string;
  simulator: { offline: boolean; failPercent: number };
  register: { printCopy: boolean; paymentTypes: { transfer: string; account: string; platform: string } };
  hugin: { address: string; port: number; softwareId: string; hardwareId: string; serialNo: string; fingerprint: string | null; merchant: string | null } | null;
  fiskaly: { baseUrl: string; hasKeys: boolean; env: 'TEST' | 'LIVE' | null; steps: FiscalStep[]; serial: string | null } | null;
  epson: { address: string; port: number; deviceId: string; development: boolean; hasPins: boolean; steps: FiscalStep[]; serial: string | null } | null;
  business: FiscalBusiness;
  /** Boşsa yapılacak bir şey yoktur. */
  todo: FiscalTodo[];
  /** Bağlı TSE sertifikasız: örnek kayıtla denenebilir. */
  canTry: boolean;
  lastOk: number | null;
  pending: FiscalRecordView[];
  failed: FiscalRecordView[];
  offlineCount: number;
  outages: FiscalOutageView[];
  tseExport: { state: 'running' | 'ready' | 'failed'; at: number; size: number; error: string | null } | null;
  auditExport: 'dsfinvk' | null;
}
