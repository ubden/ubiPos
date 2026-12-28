import { createHash, randomInt } from 'node:crypto';
import { open } from 'node:fs/promises';
import { connect, type Socket } from 'node:net';
import type { FiscalCheck, FiscalStep } from '@ubipos/contracts';
import { FiscalError, type TseAdapter, type TseSignature, type TseTransaction } from './adapter.ts';
import type { EpsonConfig, FiscalConfig, TseModule } from './config.ts';

/**
 * Epson yazıcıdaki TSE, yerel ağdan. Kaynaklar (Epson): "ePOS-Device XML User's Manual Rev. Z" (taşıma katmanı),
 * "JSON Specifications for Epson ePOS SDK, GermanyFiscalElement" (işlevler) ve SDK örneği (alan adları).
 *
 * Bu belgelerden DOĞRULANAMAYAN noktalar; gerçek cihazla denenmelidir:
 *  - `TIME_FORMAT`: karekoddaki zaman biçimi yanıtta yer almaz, "unixTime" varsayıldı.
 *  - SetUp alan adları: belge `adminPIN`, Epson'un örnek kodu `adminPin` yazar; örnek kod esas alındı.
 *  - StartTransaction boş processType ile gönderilir (DSFinV-K böyle ister); belge boş değerden söz etmez.
 *  - Geliştirici modülünü tanımanın yolu yazmıyor; bu yüzden ayarda elle işaretlenir.
 */
const TIME_FORMAT = 'unixTime';
const ADMIN = 'Administrator';
const DEFAULT_SECRET = 'EPSONKEY';
const ABORTED = 'AVBelegabbruch^0.00_0.00_0.00_0.00_0.00^';
/** Öz sınama en uzun 60 sn sürer; Epson 120 sn bekleme ister. */
const LONG = 120_000;
const HOUR = 3600;
type Json = Record<string, any>;

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');
const unesc = (s: string) => s.replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(Number.parseInt(h, 16))).replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
const tag = (xml: string, name: string): string | null => {
  const m = new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`).exec(xml);
  return m ? unesc(m[1] as string) : null;
};
const root = (xml: string): string => /<([\w-]+)[\s/>]/.exec(xml.replace(/<\?[^>]*\?>/, ''))?.[1] ?? '';
const b64 = (s: string) => Buffer.from(s, 'utf8').toString('base64');
const utc = (ms: number) => new Date(ms).toISOString().replace(/\.\d{3}Z$/, 'Z');
const secret = (n: number, from = '0123456789') => Array.from({ length: n }, () => from[randomInt(from.length)]).join('');
const known = (e: unknown, ...codes: string[]) => e instanceof FiscalError && codes.some((c) => e.detail.includes(c));

interface Waiter { root: string; resolve(xml: string): void; reject(e: Error): void }

/** Tek TCP bağlantısı: her ileti `\0` ile biter, aynı anda tek istek gider. */
class Link {
  readonly #to: { address: string; port: number; deviceId: string };
  #socket: Socket | null = null;
  #waiter: Waiter | null = null;
  #early: string[] = [];
  #client: string | null = null;
  #sequence = 0;
  constructor(to: { address: string; port: number; deviceId: string }) {
    this.#to = to;
  }
  get up(): boolean {
    return this.#socket !== null;
  }
  /** Yarım kalan isteğin geç yanıtı sonrakine karışmasın diye bağlantı atılır. */
  drop(why: Error = new FiscalError('FISCAL_OFFLINE', false, 'CLOSED')): void {
    const w = this.#waiter;
    this.#waiter = null;
    this.#early = [];
    this.#socket?.destroy();
    this.#socket = null;
    w?.reject(why);
  }
  #ask(message: string | null, want: string, timeout: number, signal?: AbortSignal): Promise<string> {
    return new Promise((resolve, reject) => {
      const stop = () => this.drop(signal?.reason instanceof Error ? signal.reason : new FiscalError('FISCAL_OFFLINE', false, 'TIMEOUT'));
      const timer = setTimeout(stop, timeout);
      signal?.addEventListener('abort', stop, { once: true });
      const end = () => {
        clearTimeout(timer);
        signal?.removeEventListener('abort', stop);
      };
      this.#waiter = {
        root: want,
        resolve: (xml) => { end(); resolve(xml); },
        reject: (e) => { end(); reject(e); },
      };
      if (signal?.aborted) return stop();
      if (!this.#socket) return this.drop();
      const early = this.#early.findIndex((x) => root(x) === want);
      if (early >= 0) this.#take(this.#early.splice(early, 1)[0] as string);
      if (message !== null) this.#socket.write(`${message}\0`);
    });
  }
  #take(xml: string): void {
    const w = this.#waiter;
    if (w && root(xml) === w.root) {
      this.#waiter = null;
      w.resolve(xml);
    } else if (root(xml) === 'connect') this.#early.push(xml);
  }
  async open(signal?: AbortSignal): Promise<void> {
    if (this.#socket) return;
    const { address, port, deviceId } = this.#to;
    const socket = connect({ host: address, port });
    socket.setKeepAlive(true, 30_000);
    await new Promise<void>((resolve, reject) => {
      const fail = (e: Error) => {
        socket.destroy();
        reject(new FiscalError('FISCAL_OFFLINE', true, e.message));
      };
      const stop = () => fail(new Error('TIMEOUT'));
      const timer = setTimeout(stop, 4000);
      signal?.addEventListener('abort', stop, { once: true });
      socket.once('error', fail);
      socket.once('connect', () => {
        clearTimeout(timer);
        signal?.removeEventListener('abort', stop);
        socket.off('error', fail);
        resolve();
      });
      socket.once('close', () => clearTimeout(timer));
    });
    let rest = Buffer.alloc(0);
    const gone = (e?: Error) => {
      if (this.#socket === socket) this.drop(new FiscalError('FISCAL_OFFLINE', false, e?.message ?? 'CLOSED'));
    };
    socket.on('error', gone);
    socket.on('close', () => gone());
    socket.on('data', (chunk) => {
      rest = Buffer.concat([rest, chunk]);
      for (let i = rest.indexOf(0); i >= 0; i = rest.indexOf(0)) {
        const xml = rest.subarray(0, i).toString('utf8');
        rest = rest.subarray(i + 1);
        this.#take(xml);
      }
    });
    this.#socket = socket;
    const old = this.#client;
    this.#client = tag(await this.#ask(null, 'connect', 5000, signal), 'client_id');
    // Kopan eski bağlantı TSE'yi tutuyor olabilir; Epson yeniden bağlanınca onun kapatılmasını ister.
    if (old) await this.#ask(`<disconnect><data><client_id>${esc(old)}</client_id></data></disconnect>`, 'disconnect', 5000, signal);
    const code = tag(await this.#ask(`<open_device><device_id>${esc(deviceId)}</device_id><data><type>type_storage</type><buffer>false</buffer></data></open_device>`, 'open_device', 10_000, signal), 'code');
    if (code !== 'OK') {
      this.drop();
      throw new FiscalError(code === 'DEVICE_IN_USE' ? 'FISCAL_BUSY' : 'FISCAL_REFUSED', true, code ?? '');
    }
  }
  /** Bir TSE işlevini çalıştırır; hata kodunu olduğu gibi taşır. */
  async run(name: string, input: Json, o: { signal?: AbortSignal | undefined; timeout?: number } = {}): Promise<Json> {
    await this.open(o.signal);
    const timeout = o.timeout ?? 10_000;
    const request = { storage: name === 'GetStorageInfo' ? { type: 'COMMON', vendor: '' } : { type: 'TSE', vendor: 'TSE1' }, function: name, input, compress: { required: false, type: '' } };
    const xml = await this.#ask(
      `<device_data><sequence>${++this.#sequence}</sequence><device_id>${esc(this.#to.deviceId)}</device_id><data><type>operate</type><timeout>${timeout}</timeout><requestdata>${esc(JSON.stringify(request))}</requestdata></data></device_data>`,
      'device_data', timeout + 2000, o.signal,
    );
    const code = tag(xml, 'code');
    if (code !== 'SUCCESS') {
      // Yazıcı isteği TSE'ye iletemedi; oturumun durumu belirsizdir.
      this.drop();
      throw new FiscalError('FISCAL_OFFLINE', false, code ?? 'NO_CODE');
    }
    let result: Json;
    try {
      result = JSON.parse(tag(xml, 'resultdata') ?? '') as Json;
    } catch {
      throw new FiscalError('FISCAL_REFUSED', false, 'BAD_JSON');
    }
    if (result.result !== 'EXECUTION_OK') throw new FiscalError('FISCAL_REFUSED', true, `${name}: ${result.result}`);
    return (result.output ?? {}) as Json;
  }
  async close(): Promise<void> {
    if (this.#socket && this.#client && !this.#waiter) await this.#ask(`<disconnect><data><client_id>${esc(this.#client)}</client_id></data></disconnect>`, 'disconnect', 1000).catch(() => {});
    this.#client = null;
    this.drop();
  }
}

/** Yazıcının verdiği rastgele metin, kayıtlı anahtarla birlikte özetlenir. */
async function proof(link: Link, userId: string, secretKey: string, signal?: AbortSignal): Promise<string> {
  const { challenge } = await link.run('GetChallenge', { userId }, { signal });
  return createHash('sha256').update(`${challenge}${secretKey}`).digest('base64');
}
async function asAdmin<T>(link: Link, c: EpsonConfig, fn: () => Promise<T>): Promise<T> {
  await link.run('AuthenticateUserForAdmin', { userId: ADMIN, pin: c.adminPin, hash: await proof(link, ADMIN, c.secretKey ?? DEFAULT_SECRET) });
  try {
    return await fn();
  } finally {
    await link.run('LogOutForAdmin', { userId: ADMIN }).catch(() => {});
  }
}
const setTime = (link: Link, userId: string, signal?: AbortSignal) => link.run('UpdateTime', { userId, newDateTime: utc(Date.now()), useTimeSync: false }, { signal });
const hex = (base64: string) => Buffer.from(base64, 'base64').toString('hex');
const moduleOf = (info: Json, certificate: string): TseModule => ({ serial: hex(info.serialNumber ?? ''), adapter: 'de-epson', algorithm: info.signatureAlgorithm ?? '', timeFormat: TIME_FORMAT, publicKey: info.tsePublicKey ?? '', certificate });

const STEPS = ['connected', 'setup', 'client'] as const;
export const epsonSteps = (c: EpsonConfig | undefined): FiscalStep[] => STEPS.map((key, i) => ({ key, done: !!c && STEPS.indexOf(c.done) >= i }));

/** Yazıcıya ulaşılıyor mu, içinde TSE var mı? */
export async function connectEpson(c: Pick<EpsonConfig, 'address' | 'port' | 'deviceId'>): Promise<{ serial: string; state: string }> {
  const link = new Link(c);
  try {
    const out = await link.run('GetStorageInfo', {});
    const info = (out.tseInformation ?? {}) as Json;
    if (!info.serialNumber) throw new FiscalError('FISCAL_REFUSED', true, String(out.vendorType ?? 'NO_TSE'));
    return { serial: hex(info.serialNumber), state: String(info.tseInitializationState) };
  } finally {
    await link.close();
  }
}

/** Kurulum: PUK ve PIN'ler önce kaydedilir, sonra modüle yazılır; yarıda kalırsa kaybolmazlar. */
export async function setupEpson(start: EpsonConfig, given: { puk?: string | undefined; adminPin?: string | undefined; timeAdminPin?: string | undefined }, clientId: string, save: (c: EpsonConfig, m?: TseModule) => void): Promise<EpsonConfig> {
  let c = start;
  const step = (patch: Partial<EpsonConfig>, m?: TseModule) => {
    c = { ...c, ...patch };
    save(c, m);
  };
  const link = new Link(c);
  try {
    const info = ((await link.run('GetStorageInfo', {})).tseInformation ?? {}) as Json;
    step({ puk: given.puk ?? c.puk ?? secret(6), adminPin: given.adminPin ?? c.adminPin ?? secret(5), timeAdminPin: given.timeAdminPin ?? c.timeAdminPin ?? secret(5) });
    if (info.tseInitializationState === 'UNINITIALIZED') await link.run('SetUp', { puk: c.puk, adminPin: c.adminPin, timeAdminPin: c.timeAdminPin }, { timeout: LONG });
    else if (info.tseInitializationState !== 'INITIALIZED') throw new FiscalError('FISCAL_REFUSED', true, String(info.tseInitializationState));
    else if (!info.hasPassedSelfTest) await link.run('RunTSESelfTest', {}, { timeout: LONG });
    step({ done: 'setup' });
    // Varsayılan eşleme anahtarı herkesçe bilinir; Epson kurulumdan sonra değiştirilmesini ister.
    const key = c.secretKey ?? secret(8, 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789');
    step({ secretKey: key });
    await asAdmin(link, c, async () => {}).catch(async (e) => {
      if (!known(e, 'HOST_AUTHENTICATION_FAILED')) throw e;
      await asAdmin(link, { ...c, secretKey: DEFAULT_SECRET }, () => link.run('RegisterSecretKey', { userId: ADMIN, secretKey: key }));
    });
    await asAdmin(link, c, async () => {
      await setTime(link, ADMIN);
      const { registeredClientIdList } = await link.run('GetRegisteredClientList', {});
      if (!(registeredClientIdList as string[] | undefined)?.includes(clientId)) await link.run('RegisterClient', { clientId });
    });
    const cert = await link.run('GetLogMessageCertificate', {});
    const after = ((await link.run('GetStorageInfo', {})).tseInformation ?? {}) as Json;
    const m = moduleOf(after, leaf(cert.logMessageCertificate ?? ''));
    step({ done: 'client', serial: m.serial }, m);
    return c;
  } finally {
    await link.close();
  }
}
/** Yanıt, imza sertifikasıyla başlayan bir PEM zinciridir; dışa aktarımda yalnız ilki gerekir. */
function leaf(base64: string): string {
  const pem = Buffer.from(base64, 'base64').toString('utf8');
  return (/-----BEGIN CERTIFICATE-----([\s\S]*?)-----END CERTIFICATE-----/.exec(pem)?.[1] ?? '').replace(/\s+/g, '');
}

export class EpsonAdapter implements TseAdapter {
  readonly kind = 'tse';
  readonly id = 'de-epson';
  /** Dışa aktarma sürerken yazıcı başka işlev kabul etmez. */
  readonly exportBlocks = true;
  readonly #c: EpsonConfig | undefined;
  readonly #clientId: string;
  readonly #link: Link | null;
  readonly #module: TseModule | undefined;
  #loggedIn = false;
  /** Başlayıp bitmeyen işlem kalmış olabilir. */
  #dirty = true;
  constructor(config: FiscalConfig, posSerial: string) {
    this.#c = config.epson;
    this.#clientId = posSerial;
    this.#link = this.#c ? new Link(this.#c) : null;
    this.#module = config.modules.find((m) => m.serial === this.#c?.serial);
  }
  get ready(): boolean {
    return this.#c?.done === 'client';
  }
  get certified(): boolean {
    return this.ready && !this.#c?.development;
  }
  #need(): { link: Link; c: EpsonConfig } {
    if (!this.#link || !this.#c || !this.ready) throw new FiscalError('FISCAL_NOT_READY', true);
    return { link: this.#link, c: this.#c };
  }
  /** TimeAdmin oturumu bağlantı başına bir kez açılır; saat de o sırada ayarlanır. */
  async #login(link: Link, c: EpsonConfig, signal?: AbortSignal): Promise<void> {
    if (this.#loggedIn && link.up) return;
    this.#loggedIn = false;
    await link.open(signal);
    await link.run('AuthenticateUserForTimeAdmin', { clientId: this.#clientId, pin: c.timeAdminPin, hash: await proof(link, this.#clientId, c.secretKey ?? DEFAULT_SECRET, signal) }, { signal });
    await setTime(link, this.#clientId, signal);
    this.#loggedIn = true;
  }
  /** Oturum düşmüşse, saat silinmişse veya boştaki bağlantı kopmuşsa bir kez yeniden açıp dener. */
  async #as<T>(fn: (link: Link) => Promise<T>, signal?: AbortSignal): Promise<T> {
    const { link, c } = this.#need();
    const old = link.up;
    try {
      await this.#login(link, c, signal);
      return await fn(link);
    } catch (e) {
      const lost = old && !link.up && !signal?.aborted && !known(e, 'TIMEOUT');
      if (!lost && !known(e, 'UNAUTHENTICATED_TIME_ADMIN_USER', 'USER_NOT_LOGGED_IN', 'NO_TIME_SET', 'POWER_CYCLE_DETECTED')) throw e;
      this.#loggedIn = false;
      await this.#login(link, c, signal);
      return fn(link);
    }
  }
  async sign(tx: TseTransaction, signal: AbortSignal): Promise<TseSignature> {
    const clientId = this.#clientId;
    return this.#as(async (link) => {
      // Önceki işlem yarım kaldıysa bu işlemin başarısı onu unutturmaz.
      const before = this.#dirty;
      this.#dirty = true;
      const start = await link.run('StartTransaction', { clientId, processData: '', processType: '', additionalData: '' }, { signal });
      const end = await link.run('FinishTransaction', { clientId, transactionNumber: start.transactionNumber, processData: b64(tx.processData), processType: tx.processType, additionalData: '' }, { signal });
      this.#dirty = before;
      return {
        number: Number(start.transactionNumber), start: Date.parse(start.logTime), end: Date.parse(end.logTime), counter: String(end.signatureCounter), value: String(end.signature),
        algorithm: this.#module?.algorithm ?? '', timeFormat: TIME_FORMAT, publicKey: this.#module?.publicKey ?? '', serial: hex(start.serialNumber ?? ''),
      };
    }, signal);
  }
  async #info(link: Link, signal?: AbortSignal): Promise<Json> {
    return ((await link.run('GetStorageInfo', {}, { signal })).tseInformation ?? {}) as Json;
  }
  async probe(signal: AbortSignal): Promise<void> {
    await this.#as(async (link) => {
      const i = await this.#info(link, signal);
      if (!i.hasPassedSelfTest) throw new FiscalError('FISCAL_REFUSED', true, 'SELF_TEST');
      if (hex(i.serialNumber ?? '') !== this.#c?.serial) throw new FiscalError('FISCAL_REFUSED', true, 'OTHER_TSE');
    }, signal);
  }
  /**
   * Öz sınama en geç 25 saatte bir gerekir ve bir dakika sürebilir. Satış yokken erkenden yapılır;
   * hiç boşluk bulunamazsa süre dolmadan iki saat önce mecburen yapılır.
   */
  async maintain(idle: boolean): Promise<void> {
    const { link } = this.#need();
    const i = await this.#info(link).catch(() => this.#info(link));
    const left = Number(i.timeUntilNextSelfTest ?? 0);
    if (!i.hasPassedSelfTest || left < (idle ? 14 : 2) * HOUR) {
      this.#loggedIn = false;
      await link.run('RunTSESelfTest', {}, { timeout: LONG });
    }
    await this.#as(async (l) => {
      if (idle) await setTime(l, this.#clientId);
      if (!this.#dirty) return;
      // Yarım kalan işlem açık bırakılamaz; "belge iptal edildi" olarak kapatılır.
      const { startedTransactionNumberList: open } = await l.run('GetStartedTransactionList', { clientId: this.#clientId });
      for (const transactionNumber of (open ?? []) as number[]) {
        await l.run('FinishTransaction', { clientId: this.#clientId, transactionNumber, processData: b64(ABORTED), processType: 'Kassenbeleg-V1', additionalData: '' });
      }
      this.#dirty = false;
    });
  }
  async test(): Promise<FiscalCheck> {
    return this.#as(async (link) => {
      const i = await this.#info(link);
      return { serial: hex(i.serialNumber ?? ''), details: [
        { key: 'state', value: String(i.tseInitializationState ?? '') }, { key: 'certificateUntil', value: String(i.certificateExpirationDate ?? '').slice(0, 10) },
        { key: 'signatures', value: i.createdSignatures === undefined ? '' : String(i.createdSignatures) }, { key: 'selfTestHours', value: String(Math.floor(Number(i.timeUntilNextSelfTest ?? 0) / HOUR)) },
      ].filter((d) => d.value) };
    });
  }
  async exportArchive(file: string): Promise<void> {
    const { link, c } = this.#need();
    this.#loggedIn = false;
    const out = await open(file, 'w');
    try {
      await asAdmin(link, c, async () => {
        await setTime(link, ADMIN);
        await link.run('ArchiveExport', {}, { timeout: 60_000 });
        try {
          for (;;) {
            const part = await link.run('GetExportData', {}, { timeout: 60_000 });
            await out.write(Buffer.from(part.exportData ?? '', 'base64'));
            if (part.exportStatus === 'EXPORT_COMPLETE') break;
            if (!part.exportData) await new Promise((ok) => setTimeout(ok, 200));
          }
          // Kayıtlar modülden silinmez; saklama yükümlülüğü sürer.
          await link.run('FinalizeExport', { deleteData: false }, { timeout: 60_000 });
        } catch (e) {
          await link.run('CancelExport', {}).catch(() => {});
          throw e;
        }
      });
    } finally {
      await out.close();
    }
  }
  close(): void {
    void this.#link?.close();
  }
}
