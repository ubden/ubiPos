import { createHash, randomUUID } from 'node:crypto';
import type { FiscalCheck } from '@ubipos/contracts';
import { type App, Ctx } from '../../kernel/app.ts';
import { type CardSlip, FiscalError, type Keep, type RefundDoc, type RegisterAdapter, type SaleDoc, type SaleState, type TseAdapter, type TseSignature, type TseTransaction } from './adapter.ts';
import { fiscalConfig } from './config.ts';

/** Denenen arıza: `offline` hiç yanıt vermez, `failPercent` oranında işlem başarısız olur. */
function trouble(app: App): 'offline' | 'fail' | null {
  const { offline, failPercent } = fiscalConfig(app).simulator;
  return offline ? 'offline' : Math.random() * 100 < failPercent ? 'fail' : null;
}
const counter = (app: App, key: string): number => new Ctx(app).next(`fiscal:sim:${key}`);
const CHECK: FiscalCheck = { serial: 'SIMULATOR', details: [] };

/** Yazarkasa gibi davranır: satışı kendi yapar, bazen yanıtı yolda kaybolur. */
export class RegisterSimulator implements RegisterAdapter {
  readonly kind = 'register';
  readonly id = 'simulator';
  readonly ready = true;
  readonly abandoned = new Set<string>();
  readonly #app: App;
  readonly #sold: Map<string, string>;
  constructor(app: App, sold: Map<string, string>) {
    this.#app = app;
    this.#sold = sold;
  }
  async sell(doc: SaleDoc, state: SaleState, keep: Keep): Promise<SaleState> {
    const t = trouble(this.#app);
    if (t === 'offline') throw new FiscalError('FISCAL_OFFLINE', true);
    const next: SaleState = { ...state, documentId: state.documentId ?? randomUUID() };
    keep(next);
    // Arızaların yarısı ret, yarısı "sattı ama yanıtı gelmedi" olur; ikisi de denenebilsin.
    if (t === 'fail' && Math.random() < 0.5) throw new FiscalError('FISCAL_REFUSED', true, 'SIMULATOR');
    const documentNo = `0001_${String(counter(this.#app, 'receipt')).padStart(4, '0')}`;
    this.#sold.set(next.documentId as string, documentNo);
    if (t === 'fail') throw new FiscalError('FISCAL_UNKNOWN', false, 'SIMULATOR');
    const cards: CardSlip[] = doc.payments.filter((p) => p.kind === 'card').map((p) => ({ transactionId: randomUUID(), amount: p.amount }));
    return { ...next, sold: true, documentNo, cards };
  }
  async check(state: SaleState): Promise<'sold' | 'not_sold' | 'unknown'> {
    if (fiscalConfig(this.#app).simulator.offline) throw new FiscalError('FISCAL_OFFLINE', false);
    if (!state.documentId) return 'not_sold';
    return this.#sold.has(state.documentId) ? 'sold' : 'unknown';
  }
  async cancel(): Promise<void> {}
  async refund(_doc: RefundDoc): Promise<SaleState> {
    if (trouble(this.#app)) throw new FiscalError('FISCAL_OFFLINE', true);
    return { sold: true, documentNo: null };
  }
  async closeDay(): Promise<{ documentNo: string | null }> {
    if (trouble(this.#app)) throw new FiscalError('FISCAL_OFFLINE', true);
    return { documentNo: String(counter(this.#app, 'z')) };
  }
  async test(): Promise<FiscalCheck> {
    if (fiscalConfig(this.#app).simulator.offline) throw new FiscalError('FISCAL_OFFLINE', true);
    return CHECK;
  }
  close(): void {}
}

/** TSE gibi davranır; imzası geçersizdir ve eğitim kipini kaldırmaz. */
export class TseSimulator implements TseAdapter {
  readonly kind = 'tse';
  readonly id = 'simulator';
  readonly ready = true;
  readonly certified = false;
  readonly exportBlocks = false;
  readonly #app: App;
  constructor(app: App) {
    this.#app = app;
  }
  async sign(tx: TseTransaction, signal: AbortSignal): Promise<TseSignature> {
    const start = Date.now();
    const t = trouble(this.#app);
    // Çevrimdışı modül yanıt vermez; süre dolunca kesinti sayılır.
    if (t === 'offline') await new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason), { once: true }));
    if (t) throw new FiscalError('FISCAL_OFFLINE', true, 'SIMULATOR');
    const number = counter(this.#app, 'tx');
    const hash = (s: string) => createHash('sha512').update(s).digest('base64');
    return {
      number, start, end: Date.now(), counter: String(number * 2), value: hash(`${number}:${tx.processData}`), algorithm: 'ecdsa-plain-SHA256', timeFormat: 'unixTime',
      publicKey: hash('SIMULATOR'), serial: createHash('sha256').update('SIMULATOR').digest('hex'),
    };
  }
  async probe(): Promise<void> {
    if (fiscalConfig(this.#app).simulator.offline) throw new FiscalError('FISCAL_OFFLINE', true);
  }
  async test(): Promise<FiscalCheck> {
    await this.probe();
    return CHECK;
  }
  async exportArchive(): Promise<void> {
    throw new FiscalError('FISCAL_NOT_AVAILABLE', true);
  }
  close(): void {}
}
