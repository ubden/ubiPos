import { createHash, randomUUID } from 'node:crypto';
import { createServer as createHttp, type IncomingMessage, type ServerResponse } from 'node:http';
import { createServer as createHttps } from 'node:https';
import { type AddressInfo, createServer as createTcp, type Socket } from 'node:net';
import type { BillView, CatalogView, FiscalView, FloorView, OrderView } from '@ubipos/contracts';
import { newId } from '@ubipos/core';
import { fiscalRecords } from '../src/integrations/fiscal/schema.ts';
import { printJobs } from '../src/integrations/printing/schema.ts';
import type { Harness } from './helpers.ts';

/** Mali testlerin ortak kasası: sipariş açar, öder ve kayıtları okur. */
export async function till(h: Harness) {
  const o = h.owner;
  const { app } = h.server;
  const cat = await o.get<CatalogView>('/catalog');
  const product = (name: string) => cat.products.find((p) => p.name === name) ?? (() => { throw new Error(name); })();
  const linesOf = (lines: [string, number][]) => ({ lines: lines.map(([name, qty]) => ({ id: newId(), productId: product(name).id, qty })) });
  return {
    cat, product,
    add: (x: OrderView, lines: [string, number][]) => o.req('POST', `/orders/${x.id}/lines`, linesOf(lines)),
    send: (x: OrderView) => o.post<OrderView>(`/orders/${x.id}/send`, {}),
    open: async (lines: [string, number][], type: 'dine_in' | 'takeaway' = 'dine_in'): Promise<OrderView> => {
      const t = (await o.get<FloorView>('/floor')).tables.find((x) => x.state === 'free');
      const x = await o.post<OrderView>('/orders', { id: newId(), type, ...(type === 'dine_in' ? { tableId: t?.id } : {}), guests: 2 });
      return o.post<OrderView>(`/orders/${x.id}/lines`, linesOf(lines));
    },
    pay: (methodId: string, amount: number, extra: object = {}) => ({ id: newId(), methodId, amount, ...extra }),
    settle: (x: OrderView, payments: object[], extra: object = {}) => o.req('POST', `/orders/${x.id}/settle`, { billId: newId(), expectedTotal: x.due.total, payments, ...extra }),
    bill: (id: string) => o.get<BillView>(`/bills/${id}`),
    status: () => o.get<FiscalView>('/fiscal/status'),
    records: () => app.db.select().from(fiscalRecords).all(),
    /** Hesabın basılan fişi; imza beklenir. */
    receipt: async (billId: string) => {
      await app.fiscal.idle();
      return app.db.select().from(printJobs).all().find((j) => j.dedupeKey === `bill:${billId}#0`);
    },
  };
}

/** Yalnız bu testlerde kullanılan, kendi kendine imzalı iki sertifika. */
export const CERTS = {
  a: { cert: `-----BEGIN CERTIFICATE-----
MIIBhzCCAS2gAwIBAgIUKYarj2J2VgTyjFM/dWh83lhFMHcwCgYIKoZIzj0EAwIw
GDEWMBQGA1UEAwwNUENMSU5LIFRFU1QgYTAgFw0yNjEyMjgxMzMwMDVaGA8yMTI2
MTIwNDEzMzAwNVowGDEWMBQGA1UEAwwNUENMSU5LIFRFU1QgYTBZMBMGByqGSM49
AgEGCCqGSM49AwEHA0IABG/6qkTzzDNWejXF1WZd8TgZFAa4rUd1NL8BsasodrcR
lqkmtasXVx3V4D5xYGjWiQS+7TY28rOYheb2nzKMTBajUzBRMB0GA1UdDgQWBBQm
CJfu7xwaIYUnudE36Q9MoIWo5DAfBgNVHSMEGDAWgBQmCJfu7xwaIYUnudE36Q9M
oIWo5DAPBgNVHRMBAf8EBTADAQH/MAoGCCqGSM49BAMCA0gAMEUCIFWlRwbhPzLa
occg1JQSCCnf6yACJ4FPj3vuo5rkOOoqAiEAxZBXPCKWoYcg7Np6d9j6dYLv/UT6
VGJrKCaaZaxTsK4=
-----END CERTIFICATE-----`, key: `-----BEGIN PRIVATE KEY-----
MIGHAgEAMBMGByqGSM49AgEGCCqGSM49AwEHBG0wawIBAQQgoxFKppCl4b9Wzj68
5XzRDgtpO5Q7WBlC/PiCeMHUnQqhRANCAARv+qpE88wzVno1xdVmXfE4GRQGuK1H
dTS/AbGrKHa3EZapJrWrF1cd1eA+cWBo1okEvu02NvKzmIXm9p8yjEwW
-----END PRIVATE KEY-----` },
  b: { cert: `-----BEGIN CERTIFICATE-----
MIIBhjCCAS2gAwIBAgIUGjgRA4CBhV7q2uOiQhZopE36NRgwCgYIKoZIzj0EAwIw
GDEWMBQGA1UEAwwNUENMSU5LIFRFU1QgYjAgFw0yNjEyMjgxMzMwMDVaGA8yMTI2
MTIwNDEzMzAwNVowGDEWMBQGA1UEAwwNUENMSU5LIFRFU1QgYjBZMBMGByqGSM49
AgEGCCqGSM49AwEHA0IABCnMSLDt+ny9Zc9x47/gpr2kDeOLmb/MGeuBIH9OGapU
NdPz6RdqCM9P91SfJUqH2SHnP7Mypm4Dagod98NFOG6jUzBRMB0GA1UdDgQWBBRN
lDixZT8ZZIg98ukzuhElNcbnEjAfBgNVHSMEGDAWgBRNlDixZT8ZZIg98ukzuhEl
NcbnEjAPBgNVHRMBAf8EBTADAQH/MAoGCCqGSM49BAMCA0cAMEQCIAl+6stKp4zE
aiNqmYKM/9XorKV7byFMXa3i5SxQsnddAiBOpD3OLdSFJj8Q0fwNirTVANkVQ6XL
GKvEVNKa3pjqJw==
-----END CERTIFICATE-----`, key: `-----BEGIN PRIVATE KEY-----
MIGHAgEAMBMGByqGSM49AgEGCCqGSM49AwEHBG0wawIBAQQgeSeLBQS6VSPDBa27
k40RqKZRBaxX6c3IlNGCTBjaloOhRANCAAQpzEiw7fp8vWXPceO/4Ka9pA3ji5m/
zBnrgSB/ThmqVDXT8+kXagjPT/dUnyVKh9kh5z+zMqZuA2oKHffDRThu
-----END PRIVATE KEY-----` },
};
type Json = Record<string, any>;
const readBody = async (req: IncomingMessage): Promise<Json> => {
  const parts: Buffer[] = [];
  for await (const c of req) parts.push(c as Buffer);
  return JSON.parse(Buffer.concat(parts).toString('utf8') || '{}') as Json;
};
const listen = (s: { listen: (port: number, host: string, cb: () => void) => unknown; address: () => unknown }, port = 0) => new Promise<number>((ok) => s.listen(port, '127.0.0.1', () => ok((s.address() as AddressInfo).port)));

/** Belgedeki uçları ve kuralları taklit eden yazarkasa: aynı anda tek açık belge, son üç belge sorgulanır. */
export async function fakeHugin(which: 'a' | 'b' = 'a') {
  const state = {
    active: null as null | { documentId: string; cards: string[] }, done: [] as { documentId: string; documentStatus: string; receiptNo?: string; body?: Json }[], sales: 0, charges: [] as { id: string; amount: string; void?: boolean }[], refunds: [] as Json[], z: 0,
    /** Sıradaki bitirme isteğinde olacaklar. lost: satar ama yanıt yolda kaybolur. */
    finish: [] as ('ok' | 'refuse' | 'lost' | 'paper')[], cards: [] as ('ok' | 'refuse')[], zFails: false, headers: {} as Json, log: [] as string[], onFinish: null as null | (() => Promise<void>),
  };
  const s = createHttps(CERTS[which], async (req: IncomingMessage, res: ServerResponse) => {
    const body = await readBody(req);
    const url = req.url ?? '';
    state.headers = req.headers;
    state.log.push(`${req.method} ${url}`);
    const send = (status: number, data: Json) => res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(data));
    const fail = (status: number, title: string) => send(status, { error: { code: 'E1', title, description: '' } });
    const charge = (amount: string) => {
      const id = String(1000 + state.charges.length);
      state.charges.push({ id, amount });
      return { transactionId: id, bankId: 46, bankReferenceNo: `REF${id}` };
    };
    if (url === '/v1/settings') return send(200, { data: { serialNo: 'FT1234567', merchant: { taxId: '1234567890', header: ['DENEME LOKANTASI'] }, departments: [{ vatRate: 1 }, { vatRate: 10 }, { vatRate: 20 }] } });
    if (url === '/v1/status') return send(200, { data: { state: 'IDLE', lastDocuments: state.done.slice(-3), ...(state.active ? { activeDocument: { documentId: state.active.documentId } } : {}) } });
    if (url === '/v1/documents' && req.method === 'POST') {
      if (state.active) return fail(409, 'DOCUMENT OPEN');
      state.active = { documentId: randomUUID(), cards: [] };
      return send(200, { data: { documentId: state.active.documentId } });
    }
    if (url === '/v1/reports/Z/print') {
      if (state.zFails) return fail(503, 'PAPER');
      return send(200, { data: { zNo: ++state.z } });
    }
    if (url === '/v1/pos/refunds') {
      state.refunds.push(body);
      return send(200, { data: { transactionId: 'R1' } });
    }
    const undo = /^\/v1\/pos\/transactions\/(\w+)\/void$/.exec(url);
    if (undo) {
      const c = state.charges.find((x) => x.id === undo[1] && !x.void);
      if (!c) return fail(404, 'NO TRANSACTION');
      c.void = true;
      return send(200, { data: { transactionId: c.id } });
    }
    const m = /^\/v1\/documents\/([\w-]+)(\/.+)?$/.exec(url);
    const doc = state.active;
    if (!m || !doc || doc.documentId !== m[1]) return fail(404, 'NO DOCUMENT');
    if (m[2] === '/cancel') {
      state.done.push({ documentId: m[1] as string, documentStatus: 'CANCELLED' });
      state.active = null;
      return send(200, { data: {} });
    }
    if (m[2] === '/payments/EFT_POS') {
      if (state.cards.shift() === 'refuse') return fail(400, 'CARD DECLINED');
      const c = charge(body.amount as string);
      doc.cards.push(c.transactionId);
      return send(200, { data: c });
    }
    await state.onFinish?.();
    const how = state.finish.shift() ?? 'ok';
    if (how === 'refuse') return fail(400, 'CARD DECLINED');
    const card = (body.payments as Json[]).find((p) => p.type === 'EFT_POS');
    const eft = card && !doc.cards.length ? charge(card.amount as string) : null;
    if (eft) doc.cards.push(eft.transactionId);
    if (how === 'paper') return send(206, { data: eft ?? {}, error: { title: 'NO PAPER' } });
    const receiptNo = `0001_${String(++state.sales).padStart(4, '0')}`;
    state.done.push({ documentId: m[1] as string, documentStatus: 'COMPLETED', receiptNo, body });
    state.active = null;
    if (how === 'lost') return void req.socket.destroy();
    return send(200, { data: { receiptNo, ...(eft ? { eftPayment: eft } : {}) } });
  });
  let port = await listen(s);
  return {
    state, get port() { return port; },
    close: () => new Promise<void>((ok) => {
      s.closeAllConnections();
      s.close(() => ok());
    }),
    /** Cihaz kapanıp aynı adreste yeniden açılır. */
    reopen: async () => {
      port = await listen(s, port);
    },
  };
}

/** fiskaly SIGN DE v2: TSS kurulumu, işlem imzası ve dışa aktarma. Sıra ve yetki kuralları belgedeki gibidir. */
export async function fakeFiskaly(env: 'TEST' | 'LIVE' = 'LIVE') {
  const KEY = { api_key: 'deneme-key', api_secret: 'deneme-secret' };
  const state = {
    tss: new Map<string, Json>(), tx: new Map<string, Json>(), exports: new Map<string, number>(), auths: 0, number: 0, counter: 100, admin: false,
    /** down: bağlantı kopar. hang: yanıt hiç gelmez. */
    mode: 'ok' as 'ok' | 'down' | 'hang', failStep: null as string | null, log: [] as string[], token: '',
  };
  const s = createHttp(async (req, res) => {
    const body = await readBody(req);
    const url = new URL(req.url ?? '', 'http://x');
    const path = url.pathname.replace('/api/v2', '');
    state.log.push(`${req.method} ${path}${url.search}`);
    if (state.mode === 'down') return void req.socket.destroy();
    if (state.mode === 'hang') return;
    const send = (status: number, data: Json) => res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(data));
    const fail = (status: number, code: string) => send(status, { status_code: status, error: 'x', code, message: code });
    if (path === '/auth') {
      if (!(body.refresh_token ? body.refresh_token === `r-${state.token}` : body.api_key === KEY.api_key && body.api_secret === KEY.api_secret)) return fail(401, 'E_UNAUTHORIZED');
      state.token = randomUUID();
      state.auths++;
      return send(200, { access_token: state.token, refresh_token: `r-${state.token}`, access_token_claims: { env }, access_token_expires_in: 300, access_token_expires_at: Math.floor(Date.now() / 1000) + 300 });
    }
    if (req.headers.authorization !== `Bearer ${state.token}`) return fail(401, 'E_UNAUTHORIZED');
    if (state.failStep && `${req.method} ${path}`.endsWith(state.failStep)) {
      state.failStep = null;
      return fail(503, 'E_BUSY');
    }
    const [, , id = '', part, sub = '', file] = path.split('/');
    let tss = state.tss.get(id);
    if (!part) {
      if (req.method === 'PUT') {
        if (tss) return fail(409, 'E_TSS_CONFLICT');
        tss = { _id: id, _env: env, state: 'CREATED', serial_number: createHash('sha256').update(id).digest('hex'), admin_puk: 'PUK-1234567', signature_algorithm: 'ecdsa-plain-SHA256', signature_timestamp_format: 'unixTime', public_key: 'BPUBKEY==', certificate: 'C'.repeat(1500) };
        state.tss.set(id, tss);
        return send(200, tss);
      }
      if (!tss) return fail(404, 'E_TSS_NOT_FOUND');
      if (req.method === 'PATCH') {
        if (body.state === 'INITIALIZED' && !state.admin) return fail(401, 'E_NOT_ADMIN');
        tss.state = body.state;
      }
      const { pin: _pin, admin_puk, ...rest } = tss;
      return send(200, tss.state === 'CREATED' ? { ...rest, admin_puk } : rest);
    }
    if (!tss) return fail(404, 'E_TSS_NOT_FOUND');
    if (part === 'admin' && !sub) {
      if (tss.state !== 'UNINITIALIZED' || body.admin_puk !== tss.admin_puk || body.new_admin_pin.length < 6) return fail(400, 'E_BAD_PUK');
      tss.pin = body.new_admin_pin;
      return send(200, {});
    }
    if (part === 'admin' && sub === 'auth') {
      if (body.admin_pin !== tss.pin) return fail(401, 'E_BAD_PIN');
      state.admin = true;
      return send(200, {});
    }
    if (part === 'admin') {
      state.admin = false;
      return send(200, {});
    }
    if (part === 'client') {
      if (!state.admin || tss.state !== 'INITIALIZED') return fail(401, 'E_NOT_ADMIN');
      if (!/^[A-Za-z0-9 '()+,\-./:=?]{1,70}$/.test(body.serial_number)) return fail(400, 'E_BAD_SERIAL');
      tss.client = sub;
      tss.clientSerial = body.serial_number;
      return send(200, {});
    }
    if (part === 'tx') {
      if (tss.state !== 'INITIALIZED' || body.client_id !== tss.client) return fail(400, 'E_CLIENT');
      const revision = Number(url.searchParams.get('tx_revision'));
      const old = state.tx.get(sub);
      if (revision !== (old?.revision ?? 0) + 1) return fail(409, 'E_TX_UPSERT');
      const tx = { ...old, revision, state: body.state, schema: body.schema, number: old?.number ?? ++state.number, time_start: old?.time_start ?? Math.floor(Date.now() / 1000), time_end: Math.floor(Date.now() / 1000), tss_serial_number: tss.serial_number, _env: env, log: { timestamp_format: 'unixTime', timestamp: Math.floor(Date.now() / 1000) }, signature: { value: Buffer.from(`sig${state.counter}`).toString('base64'), algorithm: 'ecdsa-plain-SHA256', counter: String(++state.counter), public_key: 'BPUBKEY==' } } as Json;
      const receipt = body.schema?.standard_v1?.receipt;
      // Belgedeki örneğin biçimi: DSFinV-K Ek I, on iki alan.
      if (receipt) {
        const at = (s: number) => new Date(s * 1000).toISOString();
        const data = `Beleg^${receipt.amounts_per_vat_rate.map((v: Json) => v.amount).join('_')}^${receipt.amounts_per_payment_type.map((p: Json) => `${p.amount}:${p.payment_type === 'CASH' ? 'Bar' : 'Unbar'}`).join('_')}`;
        tx.qr_code_data = ['V0', tss.clientSerial, 'Kassenbeleg-V1', data, tx.number, tx.signature.counter, at(tx.time_start), at(tx.time_end), tx.signature.algorithm, 'unixTime', tx.signature.value, tx.signature.public_key].join(';');
      }
      state.tx.set(sub, tx);
      return send(200, tx);
    }
    if (part === 'export') {
      if (file) return void res.writeHead(200, { 'content-type': 'application/x-tar' }).end(Buffer.from('TAR'));
      const n = (state.exports.get(sub) ?? 0) + 1;
      state.exports.set(sub, n);
      return send(200, { state: n > 2 ? 'COMPLETED' : 'PENDING' });
    }
    return fail(404, 'E_ROUTE');
  });
  const port = await listen(s);
  return {
    state, keys: { apiKey: KEY.api_key, apiSecret: KEY.api_secret, baseUrl: `http://127.0.0.1:${port}/api/v2` },
    close: () => new Promise<void>((ok) => {
      s.closeAllConnections();
      s.close(() => ok());
    }),
  };
}

const unxml = (s: string) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
const toXml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
/** Epson yazıcıdaki TSE: ePOS-Device XML (her ileti `\0` ile biter) içinde JSON işlevleri. */
export async function fakeEpson() {
  const state = {
    initialized: false, selfTest: true, untilSelfTest: 80_000, time: false, secret: 'EPSONKEY', pins: {} as Json, clients: [] as string[], admin: false, timeAdmin: null as string | null, started: new Map<number, string>(), finished: [] as Json[], number: 0, counter: 0,
    exporting: 0, challenge: '', opened: 0, log: [] as string[], mode: 'ok' as 'ok' | 'hang' | 'inUse', failOnce: null as { fn: string; result: string } | null,
  };
  const key = Buffer.from('EPSON-PUBLIC-KEY');
  const run = (fn: string, input: Json): Json | string => {
    const text = (b: string) => Buffer.from(b, 'base64').toString('utf8');
    const proof = createHash('sha256').update(state.challenge + state.secret).digest('base64');
    const log = () => new Date().toISOString().replace(/\.\d+Z/, 'Z');
    if (state.failOnce?.fn === fn) {
      const { result } = state.failOnce;
      state.failOnce = null;
      return result;
    }
    if (state.exporting && !['GetExportData', 'FinalizeExport', 'CancelExport'].includes(fn)) return 'OTHER_ERROR_CURRENTLY_EXPORTING';
    switch (fn) {
      case 'GetStorageInfo':
        return { vendorType: 'TSE1', tseInformation: { tseInitializationState: state.initialized ? 'INITIALIZED' : 'UNINITIALIZED', hasValidTime: state.time, hasPassedSelfTest: state.selfTest, timeUntilNextSelfTest: state.untilSelfTest, createdSignatures: state.counter, certificateExpirationDate: '2031-05-01T00:00:00Z', serialNumber: createHash('sha256').update(key).digest('base64'), tsePublicKey: key.toString('base64'), signatureAlgorithm: 'ecdsa-plain-SHA384' } };
      case 'SetUp':
        if (state.initialized) return 'OTHER_ERROR_TSE_ALREADY_SET_UP';
        if (input.puk?.length !== 6 || input.adminPin?.length !== 5 || input.timeAdminPin?.length !== 5) return 'JSON_ERROR_INVALID_PARAMETER_RANGE';
        state.initialized = true;
        state.pins = input;
        return {};
      case 'RunTSESelfTest':
        Object.assign(state, { selfTest: true, untilSelfTest: 90_000, timeAdmin: null });
        return {};
      case 'GetChallenge':
        state.challenge = randomUUID().slice(0, 16);
        return { challenge: state.challenge };
      case 'AuthenticateUserForAdmin':
        if (input.hash !== proof) return 'OTHER_ERROR_HOST_AUTHENTICATION_FAILED';
        if (input.pin !== state.pins.adminPin) return 'TSE1_ERROR_AUTHENTICATION_FAILED';
        state.admin = true;
        return {};
      case 'AuthenticateUserForTimeAdmin':
        if (input.hash !== proof) return 'OTHER_ERROR_HOST_AUTHENTICATION_FAILED';
        if (input.pin !== state.pins.timeAdminPin) return 'TSE1_ERROR_AUTHENTICATION_FAILED';
        if (!state.clients.includes(input.clientId)) return 'TSE1_ERROR_CLIENT_NOT_REGISTERED';
        state.timeAdmin = input.clientId;
        return {};
      case 'LogOutForAdmin':
        state.admin = false;
        return {};
      case 'UpdateTime':
        if (!(input.userId === 'Administrator' ? state.admin : state.timeAdmin === input.userId)) return 'OTHER_ERROR_UNAUTHENTICATED_TIME_ADMIN_USER';
        if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/.test(input.newDateTime)) return 'JSON_ERROR_INVALID_TIME_FORMAT';
        state.time = true;
        return {};
      case 'GetLogMessageCertificate':
        return { logMessageCertificate: Buffer.from('-----BEGIN CERTIFICATE-----\nQUJD\nREVG\n-----END CERTIFICATE-----\n-----BEGIN CERTIFICATE-----\nWFla\n-----END CERTIFICATE-----').toString('base64') };
      case 'GetStartedTransactionList':
        return { startedTransactionNumberList: [...state.started.keys()] };
      case 'StartTransaction':
      case 'FinishTransaction': {
        if (state.timeAdmin !== input.clientId) return 'OTHER_ERROR_UNAUTHENTICATED_TIME_ADMIN_USER';
        if (!state.selfTest) return 'TSE1_ERROR_WRONG_STATE_NEEDS_SELF_TEST';
        const out = { logTime: log(), signatureCounter: ++state.counter, signature: Buffer.from(`sig${state.counter}`).toString('base64') };
        if (fn === 'StartTransaction') {
          state.started.set(++state.number, input.clientId);
          return { ...out, transactionNumber: state.number, serialNumber: createHash('sha256').update(key).digest('base64') };
        }
        if (!state.started.delete(input.transactionNumber)) return 'TSE1_ERROR_NO_TRANSACTION_IN_PROGRESS';
        state.finished.push({ type: input.processType, data: text(input.processData), number: input.transactionNumber });
        return out;
      }
    }
    if (!state.admin) return 'OTHER_ERROR_UNAUTHENTICATED_ADMIN_USER';
    switch (fn) {
      case 'RegisterSecretKey':
        state.secret = input.secretKey;
        return {};
      case 'GetRegisteredClientList':
        return { registeredClientIdList: state.clients };
      case 'RegisterClient':
        state.clients.push(input.clientId);
        return {};
      case 'ArchiveExport':
        state.exporting = 3;
        return { tarExportSize: 6 };
      case 'GetExportData':
        return { exportData: Buffer.from(['', 'EF', 'CD', 'AB'][state.exporting--] ?? '').toString('base64'), exportStatus: state.exporting ? 'EXPORT_INCOMPLETE' : 'EXPORT_COMPLETE' };
      case 'FinalizeExport':
        return input.deleteData === false ? {} : 'JSON_ERROR_INVALID_PARAMETER';
    }
    return 'JSON_ERROR_UNEXPECTED_FUNCTION';
  };
  const sockets = new Set<Socket>();
  let holder: string | null = null;
  const s = createTcp((socket) => {
    sockets.add(socket);
    const id = randomUUID().slice(0, 8);
    const send = (x: string) => socket.write(`${x}\0`);
    let rest = '';
    socket.on('error', () => {});
    socket.on('close', () => sockets.delete(socket));
    socket.setEncoding('utf8');
    send(`<connect><data><client_id>${id}</client_id><protocol_version>2</protocol_version></data></connect>`);
    socket.on('data', (chunk) => {
      const parts = (rest + chunk).split('\0');
      rest = parts.pop() ?? '';
      for (const x of parts) {
        const get = (t: string) => unxml(new RegExp(`<${t}>([\\s\\S]*?)</${t}>`).exec(x)?.[1] ?? '');
        if (state.mode === 'hang') continue;
        if (x.startsWith('<disconnect>')) {
          if (holder === get('client_id')) holder = null;
          send('<disconnect><code>OK</code></disconnect>');
        } else if (x.startsWith('<open_device>')) {
          // Eski bağlantı kapatılmadıysa cihaz onda kalır.
          const code = holder || state.mode === 'inUse' ? 'DEVICE_IN_USE' : 'OK';
          if (code === 'OK') {
            holder = id;
            state.opened++;
          }
          send(`<open_device><device_id>local_TSE</device_id><code>${code}</code><data_id>1</data_id></open_device>`);
        } else if (x.startsWith('<device_data>')) {
          const q = JSON.parse(get('requestdata')) as Json;
          state.log.push(q.function);
          const out = run(q.function, q.input);
          const result = typeof out === 'string' ? { result: out, function: q.function } : { result: 'EXECUTION_OK', function: q.function, output: out };
          // Yanıt iki parçada gelir: istemci `\0` görene kadar beklemelidir.
          const reply = `<device_data><sequence>0</sequence><device_id>local_TSE</device_id><data><type>operateresult</type><success>true</success><code>SUCCESS</code><resultdata>${toXml(JSON.stringify(result))}</resultdata></data><data_id>2</data_id></device_data>`;
          socket.write(reply.slice(0, 50));
          setImmediate(() => socket.destroyed || send(reply.slice(50)));
        }
      }
    });
  });
  const port = await listen(s);
  return {
    state, port,
    /** Ağ kopar: yazıcı eski bağlantıyı bir süre açık sanır. */
    cut: () => {
      for (const x of sockets) x.destroy();
    },
    close: () => new Promise<void>((ok) => {
      for (const x of sockets) x.destroy();
      s.close(() => ok());
    }),
  };
}
