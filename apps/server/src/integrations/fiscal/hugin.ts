import { X509Certificate } from 'node:crypto';
import { request } from 'node:https';
import { connect } from 'node:tls';
import type { FiscalCheck } from '@ubipos/contracts';
import { dot2, dotQty, sum } from '@ubipos/core';
import { type CardSlip, FiscalError, type Keep, type RefundDoc, type RegisterAdapter, type SaleDoc, type SalePaymentKind, type SaleState } from './adapter.ts';
import type { FiscalConfig, HuginConfig } from './config.ts';

/**
 * Hugin PC Link: yazarkasa POS'a yerel ağdan HTTPS ile bağlanır.
 * Kaynak: https://api-docs.pclink.hugin.com.tr/openapi.json (1.0.0)
 */
const CARD_WAIT = 150_000;
const QUICK = 10_000;
/** 206: kart çekildi ama fiş bitmedi (kâğıt, pil). Aynı istek yeniden gönderilir. */
const FINISH_TRIES = 3;

interface Reply {
  status: number;
  data: Record<string, any>;
  error: string;
}
export type HuginLink = Pick<HuginConfig, 'address' | 'port' | 'softwareId' | 'hardwareId' | 'serialNo' | 'certificate' | 'fingerprint'>;

/** Cihazın sertifikasını okur; hiçbir veri göndermez. Yalnız ilk eşlemede ve cihaz değişiminde kullanılır. */
export function readCertificate(address: string, port: number): Promise<{ certificate: string; fingerprint: string }> {
  return new Promise((resolve, reject) => {
    const s = connect({ host: address, port, rejectUnauthorized: false, timeout: QUICK }, () => {
      const cert = s.getPeerX509Certificate();
      s.destroy();
      if (cert) resolve({ certificate: cert.toString(), fingerprint: cert.fingerprint256 });
      else reject(new FiscalError('FISCAL_OFFLINE', true));
    });
    s.on('timeout', () => s.destroy(new Error('TIMEOUT')));
    s.on('error', (e) => reject(new FiscalError('FISCAL_OFFLINE', true, e.message)));
  });
}

/** Tek istek. Sertifika kayıtlı olanla aynı değilse bağlantı kurulmaz ve hiçbir veri gitmez. */
export function huginCall(link: HuginLink, method: string, path: string, body?: unknown, timeout = QUICK): Promise<Reply> {
  return new Promise((resolve, reject) => {
    let sent = false;
    const payload = body === undefined ? undefined : JSON.stringify(body);
    const req = request({
      host: link.address, port: link.port, method, path, agent: false, timeout,
      // Cihazın sertifikasında ad tutmaz: ad yerine kayıtlı sertifikanın kendisi aranır, doğrulama açık kalır.
      ca: link.certificate, allowPartialTrustChain: true,
      checkServerIdentity: (_host, cert) => (new X509Certificate(cert.raw).fingerprint256 === link.fingerprint ? undefined : new Error('CERT_CHANGED')),
      headers: {
        'X-SoftwareId': link.softwareId, 'X-HardwareId': link.hardwareId, ...(link.serialNo ? { 'X-SerialNo': link.serialNo } : {}),
        ...(payload === undefined ? {} : { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) }),
      },
    }, (res) => {
      const parts: Buffer[] = [];
      res.on('data', (c: Buffer) => parts.push(c));
      res.on('error', (e) => reject(new FiscalError('FISCAL_UNKNOWN', false, e.message)));
      res.on('end', () => {
        let json: Record<string, any> = {};
        try {
          json = JSON.parse(Buffer.concat(parts).toString('utf8') || '{}') as Record<string, any>;
        } catch {}
        const err = json.error as { code?: string; title?: string; description?: string } | undefined;
        resolve({ status: res.statusCode ?? 0, data: (json.data ?? {}) as Record<string, any>, error: [err?.title, err?.description, err?.code].filter(Boolean).join(' - ') });
      });
    });
    req.on('socket', (s) => s.once('secureConnect', () => {
      sent = true;
    }));
    req.on('timeout', () => req.destroy(new Error('TIMEOUT')));
    req.on('error', (e: Error & { code?: string }) => {
      const certificate = !sent && /CERT|certificate|self.signed|issuer/i.test(`${e.code ?? ''} ${e.message}`);
      reject(certificate ? new FiscalError('FISCAL_CERT_CHANGED', true) : new FiscalError(sent ? 'FISCAL_UNKNOWN' : 'FISCAL_OFFLINE', !sent, e.message));
    });
    req.end(payload);
  });
}
const refused = (r: Reply, code = 'FISCAL_REFUSED') => new FiscalError(code, true, r.error || `HTTP ${r.status}`);

export class HuginAdapter implements RegisterAdapter {
  readonly kind = 'register';
  readonly id = 'tr-hugin';
  readonly abandoned = new Set<string>();
  readonly #link: HuginConfig | undefined;
  readonly #types: FiscalConfig['register']['paymentTypes'];
  constructor(config: FiscalConfig) {
    this.#link = config.hugin;
    this.#types = config.register.paymentTypes;
  }
  /** 206 yanıtından sonraki bekleme. */
  finishDelay = 1500;
  get ready(): boolean {
    return !!this.#link?.fingerprint;
  }
  #call(method: string, path: string, body?: unknown, timeout?: number): Promise<Reply> {
    if (!this.#link) throw new FiscalError('FISCAL_NOT_READY', true);
    return huginCall(this.#link, method, path, body, timeout);
  }

  /** Belgede yazan türler sabittir; havale, cari ve platform kodunu üretici verir. */
  #type(kind: SalePaymentKind, name: string): string {
    const type = kind === 'cash' ? 'CASH' : kind === 'card' ? 'EFT_POS' : kind === 'meal_card' ? 'VOUCHER' : this.#types[kind];
    if (!type) throw new FiscalError('FISCAL_METHOD', true, name);
    return type;
  }
  async #open(retry = true): Promise<string> {
    const r = await this.#call('POST', '/v1/documents', { docCategory: 'SALE' }).catch((e: FiscalError) => {
      // Belge açılmış olsa bile kimliği bilinmiyor; satış yapılmadığı kesindir.
      throw new FiscalError(e.code === 'FISCAL_UNKNOWN' ? 'FISCAL_OFFLINE' : e.code, true, e.detail);
    });
    if (r.status === 200 && typeof r.data.documentId === 'string') return r.data.documentId;
    if (r.status !== 409) throw refused(r, r.status === 503 ? 'FISCAL_BUSY' : 'FISCAL_REFUSED');
    if (!retry || !(await this.#clearOwn())) throw refused(r, 'FISCAL_BUSY');
    return this.#open(false);
  }
  /** Cihazda açık kalan belge, vazgeçtiğimiz bir satışa aitse iptal edilir; başka belgeye dokunulmaz. */
  async #clearOwn(): Promise<boolean> {
    const active = (await this.#status()).activeDocument as { documentId?: string } | undefined;
    if (!active?.documentId || !this.abandoned.has(active.documentId)) return false;
    return (await this.#call('POST', `/v1/documents/${active.documentId}/cancel`)).status === 200;
  }
  async #status(): Promise<Record<string, any>> {
    const r = await this.#call('GET', '/v1/status');
    if (r.status !== 200) throw new FiscalError('FISCAL_BUSY', false, r.error);
    return r.data;
  }

  async sell(doc: SaleDoc, before: SaleState, keep: Keep): Promise<SaleState> {
    const payments: Record<string, unknown>[] = doc.payments.map((p) => ({ type: this.#type(p.kind, p.name), amount: dot2(p.amount) }));
    if (sum(doc.items.map((i) => i.amount)) !== doc.total || sum(doc.payments.map((p) => p.amount)) !== doc.total) throw new FiscalError('FISCAL_REFUSED', true, 'TOTALS');
    const state: SaleState = { ...before, cards: [...(before.cards ?? [])] };
    if (!state.documentId) {
      state.documentId = await this.#open();
      keep(state);
    }
    try {
      return await this.#finish(doc, payments, state, keep);
    } catch (e) {
      if (!(e instanceof FiscalError) || !e.certain) throw e;
      // Kart çekildiyse "satış olmadı" denemez; bağlantı kopsa da sonuç sorulacaktır.
      if (state.cards?.length) throw new FiscalError('FISCAL_UNFINISHED', false, e.detail);
      this.abandoned.add(state.documentId);
      throw e;
    }
  }
  async #finish(doc: SaleDoc, payments: Record<string, unknown>[], state: SaleState, keep: Keep): Promise<SaleState> {
    const base = `/v1/documents/${state.documentId}`;
    const cards = doc.payments.filter((p) => p.kind === 'card');
    // Tek kart doğrudan bitirme isteğiyle çekilir; birden çok kart önce tek tek çekilir.
    if (cards.length > 1) {
      for (const [i, card] of cards.entries()) {
        if (state.cards?.[i]) continue;
        const r = await this.#call('POST', `${base}/payments/EFT_POS`, { amount: dot2(card.amount), detailedResponse: true }, CARD_WAIT);
        if (r.status !== 200) return this.#giveUp(state, r, keep);
        state.cards?.push(slip(r.data, card.amount));
        keep(state);
      }
    } else for (const p of payments) if (p.type === 'EFT_POS') p.detailedResponse = true;

    const body = {
      saleType: 'RECEIPT', referenceCode: doc.reference, payments,
      items: doc.items.map((i) => ({ name: i.name, amount: dot2(i.amount), vatRate: i.rateBp / 100, ...(i.qty > 0 ? { quantity: dotQty(i.qty) } : {}) })),
    };
    for (let n = 1; ; n++) {
      const r = await this.#call('PUT', base, body, CARD_WAIT);
      const eft = (r.data.eftPayment ?? (r.status === 206 ? r.data : null)) as Record<string, any> | null;
      if (cards.length === 1 && eft?.transactionId !== undefined && !state.cards?.length) state.cards = [slip(eft, (cards[0] as { amount: number }).amount)];
      if (r.status === 200) return { ...state, sold: true, documentNo: typeof r.data.receiptNo === 'string' ? r.data.receiptNo : null };
      if (r.status !== 206) return this.#giveUp(state, r, keep);
      keep(state);
      // Kart çekildi, fiş çıkmadı: satış geri alınmaz, kasiyer kâğıdı takıp yeniden dener.
      if (n === FINISH_TRIES) throw new FiscalError('FISCAL_UNFINISHED', false, r.error);
      await new Promise((ok) => setTimeout(ok, this.finishDelay));
    }
  }

  /** Cihaz reddetti: çekilmiş kartlar ve açık belge geri alınır. Geri alınamazsa sonuç belirsiz kalır. */
  async #giveUp(state: SaleState, why: Reply, keep: Keep): Promise<never> {
    try {
      while (state.cards?.length) {
        const r = await this.#call('POST', `/v1/pos/transactions/${state.cards.at(-1)?.transactionId}/void`, undefined, CARD_WAIT);
        if (r.status !== 200) throw refused(r);
        state.cards = state.cards.slice(0, -1);
        keep(state);
      }
      const r = await this.#call('POST', `/v1/documents/${state.documentId}/cancel`);
      if (r.status !== 200 && (await this.check(state)) !== 'not_sold') throw refused(r);
    } catch (e) {
      throw new FiscalError(state.cards?.length ? 'FISCAL_UNFINISHED' : 'FISCAL_UNKNOWN', false, why.error || (e as FiscalError).detail);
    }
    throw refused(why);
  }
  async check(state: SaleState): Promise<'sold' | 'not_sold' | 'open' | 'unknown'> {
    if (!state.documentId) return 'not_sold';
    const s = await this.#status();
    const seen = ((s.lastDocuments ?? []) as { documentId?: string; documentStatus?: string }[]).find((d) => d.documentId === state.documentId);
    if (seen?.documentStatus === 'COMPLETED') return 'sold';
    if (seen?.documentStatus === 'CANCELLED') return 'not_sold';
    if ((s.activeDocument as { documentId?: string } | undefined)?.documentId === state.documentId) return 'open';
    // Cihaz yalnız son üç belgeyi söyler; araya başka satış girdiyse kararı kasiyer verir.
    return 'unknown';
  }
  async cancel(state: SaleState): Promise<void> {
    const r = await this.#call('POST', `/v1/documents/${state.documentId}/cancel`);
    if (r.status !== 200) throw new FiscalError('FISCAL_UNKNOWN', false, r.error);
  }

  /** Nakit iadenin cihazda karşılığı yoktur; kart iadesi, çekilen işlem üzerinden yapılır. */
  async refund(doc: RefundDoc, keep: Keep): Promise<SaleState> {
    if (doc.kind !== 'card') return { sold: true, documentNo: null };
    const slips = doc.cards.filter((c) => !c.returned);
    const exact = slips.find((c) => c.amount === doc.amount);
    if (exact) {
      const r = await this.#call('POST', `/v1/pos/transactions/${exact.transactionId}/void`, undefined, CARD_WAIT);
      if (r.status === 200) return { sold: true, documentNo: String(r.data.transactionId ?? ''), cards: [{ ...exact, returned: true }] };
    }
    const from = exact ?? slips.find((c) => c.amount > doc.amount);
    if (!from?.bankReferenceNo || from.bankId === undefined) throw new FiscalError('FISCAL_REFUND_CARD', true);
    // Gün sonundan önce kısmi iade isteği cihazda işlemin tamamını iptal eder.
    if (!exact && !doc.settled) throw new FiscalError('FISCAL_REFUND_PARTIAL', true);
    keep({ cards: [from] });
    const r = await this.#call('POST', '/v1/pos/refunds', { amount: dot2(doc.amount), bankId: from.bankId, bankReferenceNo: from.bankReferenceNo }, CARD_WAIT);
    if (r.status !== 200 && r.status !== 206) throw refused(r, 'FISCAL_REFUND_CARD');
    return { sold: true, documentNo: String(r.data.transactionId ?? ''), cards: [{ ...from, returned: !!exact }] };
  }

  /** Banka gün sonu bu cihazlarda Z raporuyla kendiliğinden alınır; ayrıca çağrılmaz. */
  async closeDay(): Promise<{ documentNo: string | null }> {
    const r = await this.#call('POST', '/v1/reports/Z/print', undefined, CARD_WAIT);
    if (r.status !== 200) throw refused(r, r.status === 409 ? 'FISCAL_BUSY' : 'FISCAL_REFUSED');
    const no = r.data.zNo ?? r.data.reportNo;
    return { documentNo: no === undefined ? null : String(no) };
  }
  async test(): Promise<FiscalCheck> {
    const r = await this.#call('GET', '/v1/settings');
    if (r.status !== 200) throw refused(r);
    const s = await this.#status();
    return {
      serial: typeof r.data.serialNo === 'string' ? r.data.serialNo : null,
      details: [
        { key: 'merchant', value: merchantName(r.data) ?? '' }, { key: 'departments', value: ((r.data.departments ?? []) as { vatRate?: number }[]).map((d) => `%${d.vatRate}`).join(', ') },
        { key: 'state', value: String(s.state ?? '') },
      ].filter((d) => d.value),
    };
  }
  close(): void {}
}

const slip = (d: Record<string, any>, amount: number): CardSlip => ({
  transactionId: String(d.transactionId), amount, ...(d.bankId === undefined ? {} : { bankId: Number(d.bankId) }), ...(d.bankReferenceNo ? { bankReferenceNo: String(d.bankReferenceNo) } : {}),
});
const merchantName = (d: Record<string, any>): string | null => {
  const m = d.merchant as { taxId?: string; header?: string[] } | undefined;
  return m ? [m.header?.[0], m.taxId].filter(Boolean).join(', ') || null : null;
};

/** İlk eşleme: sertifika kaydedilir, sonra cihaz bilgisi artık sabitlenmiş bağlantıyla okunur. */
export async function pairHugin(input: Pick<HuginConfig, 'address' | 'port' | 'softwareId' | 'hardwareId' | 'serialNo'>, old: HuginConfig | undefined, replace: boolean): Promise<HuginConfig> {
  const cert = await readCertificate(input.address, input.port);
  if (old && !replace && old.fingerprint !== cert.fingerprint) throw new FiscalError('FISCAL_CERT_CHANGED', true);
  const link: HuginConfig = { ...input, ...cert, merchant: null };
  const r = await huginCall(link, 'GET', '/v1/settings');
  if (r.status !== 200) throw refused(r);
  const serialNo = typeof r.data.serialNo === 'string' ? r.data.serialNo : '';
  if (input.serialNo && serialNo && input.serialNo !== serialNo) throw new FiscalError('FISCAL_SERIAL', true, serialNo);
  return { ...link, serialNo: serialNo || input.serialNo, merchant: merchantName(r.data) };
}
