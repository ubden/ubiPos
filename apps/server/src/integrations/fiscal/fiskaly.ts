import { randomInt, randomUUID } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { FiscalCheck, FiscalStep } from '@ubipos/contracts';
import { dot2, dotQty } from '@ubipos/core';
import { type FiscalError as Failure, FiscalError, type TseAdapter, type TseSignature, type TseTransaction } from './adapter.ts';
import type { FiscalConfig, FiskalyConfig, TseModule } from './config.ts';

/** fiskaly SIGN DE v2. Kaynak: https://workspace.fiskaly.com/specs/sign-de-v2.json (2.2.3) */
type Json = Record<string, any>;
interface CallOptions { signal?: AbortSignal | undefined; timeout?: number }
const VAT = ['NORMAL', 'REDUCED_1', 'SPECIAL_RATE_1', 'SPECIAL_RATE_2', 'NULL'] as const;

export class FiskalyClient {
  readonly #base: string;
  readonly #keys: { api_key: string; api_secret: string };
  #token: { access: string; refresh: string; until: number } | null = null;
  env: 'TEST' | 'LIVE' | null = null;
  constructor(c: Pick<FiskalyConfig, 'baseUrl' | 'apiKey' | 'apiSecret'>) {
    this.#base = c.baseUrl.replace(/\/+$/, '');
    this.#keys = { api_key: c.apiKey, api_secret: c.apiSecret };
  }
  async #send(method: string, path: string, body: unknown, token: string | null, o: CallOptions): Promise<Response> {
    const timeout = AbortSignal.timeout(o.timeout ?? 10_000);
    try {
      return await fetch(this.#base + path, {
        method, signal: o.signal ? AbortSignal.any([o.signal, timeout]) : timeout,
        headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
    } catch (e) {
      throw new FiscalError('FISCAL_OFFLINE', false, (e as Error).name === 'TimeoutError' ? 'TIMEOUT' : ((e as { cause?: Error }).cause?.message ?? (e as Error).message));
    }
  }
  async auth(o: CallOptions = {}): Promise<string> {
    // Süresi dolmasına az kalan anahtar satış sırasında değil, önceden yenilenir.
    if (this.#token && this.#token.until - Date.now() > 60_000) return this.#token.access;
    let r = this.#token ? await this.#send('POST', '/auth', { refresh_token: this.#token.refresh }, null, o) : null;
    if (!r?.ok) r = await this.#send('POST', '/auth', this.#keys, null, o);
    if (!r.ok) {
      this.#token = null;
      throw new FiscalError(r.status === 401 ? 'FISCAL_KEYS' : 'FISCAL_REFUSED', true, await reason(r));
    }
    const j = (await r.json()) as Json;
    this.#token = { access: j.access_token, refresh: j.refresh_token, until: j.access_token_expires_at ? j.access_token_expires_at * 1000 : Date.now() + (j.access_token_expires_in ?? 300) * 1000 };
    this.env = j.access_token_claims?.env ?? null;
    return this.#token.access;
  }
  async raw(method: string, path: string, body?: unknown, o: CallOptions = {}): Promise<Response> {
    let r = await this.#send(method, path, body, await this.auth(o), o);
    if (r.status === 401 && this.#token) {
      this.#token = null;
      r = await this.#send(method, path, body, await this.auth(o), o);
    }
    if (!r.ok) throw new FiscalError('FISCAL_REFUSED', true, await reason(r));
    return r;
  }
  async call(method: string, path: string, body?: unknown, o: CallOptions = {}): Promise<Json> {
    return (await (await this.raw(method, path, body, o)).json()) as Json;
  }
}
async function reason(r: Response): Promise<string> {
  const j = (await r.json().catch(() => ({}))) as { code?: string; message?: string };
  return [j.code, j.message].filter(Boolean).join(': ') || `HTTP ${r.status}`;
}

const STEPS = ['keys', 'tss', 'personalized', 'pin', 'initialized', 'client'] as const;
export const fiskalySteps = (c: FiskalyConfig | undefined): FiscalStep[] => STEPS.map((key, i) => ({ key, done: !!c && STEPS.indexOf(c.done) >= i }));
const pin = () => Array.from({ length: 10 }, () => randomInt(10)).join('');

/**
 * TSE'yi kurar. Her adım kaydedilir; yarım kalan kurulum kaldığı yerden sürer.
 * PUK yalnız TSS "CREATED" durumundayken okunabilir, bu yüzden ilk adımda saklanır.
 */
export async function setupFiskaly(start: FiskalyConfig, serialNumber: string, save: (c: FiskalyConfig, m?: TseModule) => void): Promise<FiskalyConfig> {
  let c = start;
  const api = new FiskalyClient(c);
  const step = (patch: Partial<FiskalyConfig>, m?: TseModule) => {
    c = { ...c, ...patch };
    save(c, m);
  };
  const at = () => STEPS.indexOf(c.done);
  if (!c.tssId) step({ tssId: randomUUID() });
  const tss = `/tss/${c.tssId}`;
  if (at() < 1) {
    const made = await api.call('GET', tss).catch((e: Failure) => {
      if (!e.certain) throw e;
      return api.call('PUT', tss, {}, { timeout: 30_000 });
    });
    if (!made.admin_puk) {
      // Önceki denemeden kalan ve PUK'u okunamayan modül kullanılamaz; yenisi açılır.
      step({ tssId: randomUUID() });
      throw new FiscalError('FISCAL_SETUP_RETRY', true);
    }
    step({ done: 'tss', adminPuk: made.admin_puk, env: made._env ?? api.env, serial: made.serial_number });
  }
  if (at() < 2) {
    const { state } = await api.call('GET', tss);
    if (state === 'CREATED') await api.call('PATCH', tss, { state: 'UNINITIALIZED' }, { timeout: 60_000 });
    step({ done: 'personalized' });
  }
  if (at() < 3) {
    const adminPin = c.adminPin ?? pin();
    step({ adminPin });
    await api.call('PATCH', `${tss}/admin`, { admin_puk: c.adminPuk, new_admin_pin: adminPin }, { timeout: 30_000 });
    step({ done: 'pin' });
  }
  if (at() < 5) {
    await api.call('POST', `${tss}/admin/auth`, { admin_pin: c.adminPin });
    if (at() < 4) {
      if ((await api.call('GET', tss)).state !== 'INITIALIZED') await api.call('PATCH', tss, { state: 'INITIALIZED' }, { timeout: 30_000 });
      step({ done: 'initialized' });
    }
    if (!c.clientId) step({ clientId: randomUUID() });
    await api.call('PUT', `${tss}/client/${c.clientId}`, { serial_number: serialNumber }, { timeout: 30_000 });
    await api.call('POST', `${tss}/admin/logout`, {}).catch(() => {});
    const t = await api.call('GET', tss);
    step({ done: 'client', env: t._env ?? api.env, serial: t.serial_number }, { serial: t.serial_number, adapter: 'de-fiskaly', algorithm: t.signature_algorithm ?? '', timeFormat: t.signature_timestamp_format ?? '', publicKey: t.public_key ?? '', certificate: t.certificate ?? '' });
  }
  return c;
}

export class FiskalyAdapter implements TseAdapter {
  readonly kind = 'tse';
  readonly id = 'de-fiskaly';
  readonly exportBlocks = false;
  readonly #c: FiskalyConfig | undefined;
  readonly #api: FiskalyClient | null;
  /** Bitirilemeden kalan işlemler; bağlantı gelince iptal edilir. */
  readonly #left = new Set<string>();
  constructor(config: FiscalConfig, _posSerial: string) {
    this.#c = config.fiskaly;
    this.#api = this.#c ? new FiskalyClient(this.#c) : null;
  }
  get ready(): boolean {
    return this.#c?.done === 'client';
  }
  /** Test ortamının imzası geçersizdir; satışlar eğitim sayılmaya devam eder. */
  get certified(): boolean {
    return this.ready && this.#c?.env === 'LIVE';
  }
  #need(): { api: FiskalyClient; c: FiskalyConfig; tss: string } {
    if (!this.#api || !this.#c || !this.ready) throw new FiscalError('FISCAL_NOT_READY', true);
    return { api: this.#api, c: this.#c, tss: `/tss/${this.#c.tssId}` };
  }

  async sign(tx: TseTransaction, signal: AbortSignal): Promise<TseSignature> {
    const { api, c, tss } = this.#need();
    const url = `${tss}/tx/${tx.id}?tx_revision=`;
    this.#left.add(tx.id);
    await api.call('PUT', `${url}1`, { state: 'ACTIVE', client_id: c.clientId }, { signal });
    const r = await api.call('PUT', `${url}2`, { state: 'FINISHED', client_id: c.clientId, schema: schemaOf(tx) }, { signal });
    this.#left.delete(tx.id);
    return {
      number: Number(r.number), start: r.time_start * 1000, end: (r.time_end ?? r.log?.timestamp) * 1000, counter: String(r.signature.counter), value: r.signature.value, algorithm: r.signature.algorithm,
      timeFormat: r.log?.timestamp_format ?? '', publicKey: r.signature.public_key, serial: r.tss_serial_number, ...(r.qr_code_data ? { qr: r.qr_code_data } : {}),
    };
  }
  async probe(signal: AbortSignal): Promise<void> {
    const { api, tss } = this.#need();
    const t = await api.call('GET', tss, undefined, { signal });
    if (t.state !== 'INITIALIZED') throw new FiscalError('FISCAL_REFUSED', true, String(t.state));
  }
  async maintain(): Promise<void> {
    const { api, c, tss } = this.#need();
    await api.auth();
    for (const id of [...this.#left]) {
      await api.call('PUT', `${tss}/tx/${id}?tx_revision=2`, { state: 'CANCELLED', client_id: c.clientId }).catch((e: Failure) => {
        if (!e.certain) throw e;
      });
      this.#left.delete(id);
    }
  }
  async test(): Promise<FiscalCheck> {
    const { api, tss } = this.#need();
    const t = await api.call('GET', tss);
    return { serial: t.serial_number ?? null, details: [{ key: 'environment', value: t._env ?? api.env ?? '' }, { key: 'state', value: t.state ?? '' }, { key: 'signatures', value: String(t.signature_counter ?? '') }].filter((d) => d.value) };
  }
  async exportArchive(file: string): Promise<void> {
    const { api, tss } = this.#need();
    const path = `${tss}/export/${randomUUID()}`;
    await api.call('PUT', path, {}, { timeout: 30_000 });
    for (let wait = 1000; ; wait = Math.min(wait * 1.5, 15_000)) {
      const { state, exception } = await api.call('GET', path);
      if (state === 'COMPLETED') break;
      if (state === 'ERROR' || state === 'CANCELLED') throw new FiscalError('FISCAL_REFUSED', true, String(exception ?? state));
      await new Promise((ok) => setTimeout(ok, this.pollScale * wait));
    }
    const r = await api.raw('GET', `${path}/file`, undefined, { timeout: 30 * 60_000 });
    if (!r.body) throw new FiscalError('FISCAL_REFUSED', true);
    await pipeline(Readable.fromWeb(r.body as Parameters<typeof Readable.fromWeb>[0]), createWriteStream(file));
  }
  /** Testlerde bekleme kısalır. */
  pollScale = 1;
  close(): void {}
}

function schemaOf(tx: TseTransaction): Json {
  if (tx.order) return { standard_v1: { order: { line_items: tx.order.map((l) => ({ quantity: dotQty(l.qty), text: l.name.replace(/[\r\n]+/g, ' ').slice(0, 255), price_per_unit: dot2(l.price) })) } } };
  if (tx.receipt) {
    const { vat, cash, other } = tx.receipt;
    return { standard_v1: { receipt: {
      receipt_type: 'RECEIPT', amounts_per_vat_rate: vat.map((v, i) => ({ vat_rate: VAT[i], amount: dot2(v) })),
      amounts_per_payment_type: [...(cash ? [{ payment_type: 'CASH', amount: dot2(cash) }] : []), ...(other ? [{ payment_type: 'NON_CASH', amount: dot2(other) }] : [])],
    } } };
  }
  return { raw: { process_type: tx.processType, process_data: Buffer.from(tx.processData, 'utf8').toString('base64') } };
}
