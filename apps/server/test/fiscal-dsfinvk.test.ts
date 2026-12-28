import { inflateRawSync } from 'node:zlib';
import type { BillView, ClosureView, OrderView, Quote, SessionView } from '@ubipos/contracts';
import { newId, sum } from '@ubipos/core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { zip } from '../src/kernel/zip.ts';
import { DSFINVK_24 } from '../src/integrations/fiscal/dsfinvk-tables.ts';
import { fakeFiskaly, till } from './fiscal-fakes.ts';
import { type Client, type Harness, harness } from './helpers.ts';

/** Küçük ZIP okuyucu: merkezî dizinden gider. */
function unzip(b: Buffer): Map<string, string> {
  const end = b.lastIndexOf(Buffer.from([0x50, 0x4b, 5, 6]));
  const files = new Map<string, string>();
  let p = b.readUInt32LE(end + 16);
  for (let i = 0; i < b.readUInt16LE(end + 10); i++) {
    const [method, size, nameLength, extra, comment, at] = [b.readUInt16LE(p + 10), b.readUInt32LE(p + 20), b.readUInt16LE(p + 28), b.readUInt16LE(p + 30), b.readUInt16LE(p + 32), b.readUInt32LE(p + 42)];
    const name = b.subarray(p + 46, p + 46 + nameLength).toString('utf8');
    const from = at + 30 + b.readUInt16LE(at + 26) + b.readUInt16LE(at + 28);
    const raw = b.subarray(from, from + size);
    files.set(name, (method ? inflateRawSync(raw) : raw).toString('utf8'));
    p += 46 + nameLength + extra + comment;
  }
  return files;
}
function csv(text: string): Record<string, string>[] {
  const rows = text.split('\r\n').slice(0, -1).map((line) => [...line.matchAll(/(?:^|;)(?:"((?:[^"]|"")*)"|([^;]*))/g)].map((m) => m[1]?.replaceAll('""', '"') ?? m[2] ?? ''));
  const [head, ...rest] = rows as [string[], ...string[][]];
  return rest.map((r) => Object.fromEntries(head.map((k, i) => [k, r[i] ?? ''])));
}
/** "-12,30" → -1230 */
const cents = (s: string | undefined) => {
  expect(s).toMatch(/^-?\d+,\d\d$/);
  return Number(s!.replace(',', ''));
};

let h: Harness;
let o: Client;
let t: Awaited<ReturnType<typeof till>>;
let f: Awaited<ReturnType<typeof fakeFiskaly>>;
let files: Map<string, string>;
let closures: ClosureView[];
const sheet = (name: string, z?: number) => csv(files.get(`${name}.csv`)!).filter((r) => z === undefined || r.Z_NR === String(z));
let refund: BillView;
let sold: BillView;
let outage: string;
const customer = newId();

beforeAll(async () => {
  h = await harness({ country: 'DE', language: 'de' });
  o = h.owner;
  t = await till(h);
  f = await fakeFiskaly();
  await o.post('/fiscal/fiskaly/keys', f.keys);
  await o.post('/fiscal/fiskaly/setup');
  await o.put('/fiscal/adapter', { adapter: 'de-fiskaly' });
  await o.put('/fiscal/business', { street: 'Hauptstraße 1', zip: '10115', city: 'Berlin; Mitte', taxNumber: '12/345/67890', vatId: 'DE123456789' });
  h.server.app.fiscal.tse.timeoutMs = 300;
  h.server.app.fiscal.tse.retryMs = 1;
  const names = t.cat.products.map((p) => p.name);
  let s = 7;
  const rnd = (n: number) => {
    s = (s * 1664525 + 1013904223) % 4294967296;
    return Math.floor((s / 4294967296) * n);
  };
  const [reg] = await o.get('/registers');
  await o.put(`/customers/${customer}`, { name: 'Weber "GmbH"', phones: [], addresses: [], creditLimit: 1_000_000 });

  for (let day = 0; day < 2; day++) {
    const session = newId();
    await o.post('/cash/sessions', { id: session, registerId: reg.id, openingFloat: 15_000 });
    for (let k = 0; k < 14; k++) {
      let x = await t.open(Array.from({ length: 1 + rnd(4) }, () => [names[rnd(names.length)]!, (1 + rnd(5)) * 500] as [string, number]), k % 5 === 4 ? 'takeaway' : 'dine_in');
      if (k % 3 === 0) x = await t.send(x);
      if (k === 3) x = await o.post<OrderView>(`/orders/${x.id}/lines/${x.lines[0]!.id}/void`, { qty: 500, reason: 'falsch' });
      if (k % 4 === 1) x = await o.post<OrderView>(`/orders/${x.id}/discount`, { discount: { kind: 'percent', bp: 1 + rnd(3000) }, reason: 'Aktion' });
      if (k === 6) x = await o.post<OrderView>(`/orders/${x.id}/lines/${x.lines[0]!.id}/comp`, { reason: 'Kulanz' });
      if (k === 8 && x.lines.length > 1) {
        const pick = `${x.lines[0]!.id}:${x.lines[0]!.qty}`;
        const q = await o.get<Quote>(`/orders/${x.id}/quote?lines=${pick}`);
        await o.post(`/orders/${x.id}/settle`, { billId: newId(), expectedTotal: q.remaining, payments: [t.pay('pay-card', q.remaining)], selection: [{ lineId: x.lines[0]!.id, qty: x.lines[0]!.qty }] });
        x = await o.get<OrderView>(`/orders/${x.id}`);
      }
      if (k === 10) f.state.mode = 'down';
      const total = x.due.total;
      const part = rnd(total);
      const pays = k === 5 ? [t.pay('pay-account', total)] : total === 0 ? [] : [t.pay('pay-cash', part, { tip: k % 4 === 0 ? 150 : 0, tipFor: 'staff' }), t.pay('pay-card', total - part, { tip: k % 6 === 0 ? 333 : 0, tipFor: 'owner' })].filter((p) => p.amount > 0);
      const r = await t.settle(x, pays, k === 5 ? { customerId: customer } : {});
      expect(r.status, JSON.stringify(r.body)).toBe(200);
      await h.server.app.fiscal.idle();
      if (k === 10) {
        outage = r.body.billId;
        f.state.mode = 'ok';
        await h.server.app.fiscal.tse.probe();
      }
      if (k === 1 && day === 0) sold = await t.bill(r.body.billId);
      if (k === 2 && day === 1) refund = await o.post<BillView>(`/bills/${sold.id}/refund`, { id: newId(), methodId: 'pay-cash', reason: 'Reklamation' });
    }
    if (day === 1) await o.post(`/customers/${customer}/collect`, { id: newId(), methodId: 'pay-cash', amount: 700 });
    for (const [kind, amount] of [['in', 5000], ['out', 1200], ['expense', 999], ['bank', 3000]] as const) await o.post(`/cash/sessions/${session}/movements`, { id: newId(), kind, amount, category: 'Markt', note: 'a;b' });
    const { expected } = await o.get<SessionView>(`/cash/sessions/${session}`);
    await o.post(`/cash/sessions/${session}/close`, { counted: expected - 137 });
    await o.post('/cash/day/close', { id: newId(), print: false });
    await h.server.app.fiscal.idle();
  }
  closures = (await o.get<ClosureView[]>('/cash/closures')).sort((a, b) => a.zNumber - b.zNumber);
  const date = closures[0]!.businessDate;
  const r = await o.req('GET', `/fiscal/dsfinvk?from=${date}&to=${closures[1]!.businessDate}`);
  expect(r.status).toBe(200);
  expect(r.headers['content-disposition']).toMatch(/^attachment; filename="DSFinV-K_QRA-/);
  files = unzip(r.body as unknown as Buffer);
}, 120_000);
afterAll(async () => {
  await h.close();
  await f.close();
});

describe('DSFinV-K 2.4', () => {
  it('bütün dosyalar vardır; index.xml sütunları CSV başlıklarıyla birebirdir', () => {
    expect([...files.keys()]).toEqual([...DSFINVK_24.tables.map((x) => x.url), 'index.xml', 'gdpdu-01-09-2004.dtd']);
    const index = files.get('index.xml')!;
    const tables = [...index.matchAll(/<Table>([\s\S]*?)<\/Table>/g)].map((m) => m[1]!);
    expect(tables).toHaveLength(20);
    for (const x of tables) {
      const url = /<URL>(.*?)<\/URL>/.exec(x)![1]!;
      const columns = [...x.matchAll(/<VariableColumn>\s*<Name>(.*?)<\/Name>/g)].map((m) => m[1]);
      const lines = files.get(url)!.split('\r\n');
      expect(lines[0]!.split(';'), url).toEqual(columns);
      expect(columns.slice(0, 3)).toEqual(['Z_KASSE_ID', 'Z_ERSTELLUNG', 'Z_NR']);
      expect(lines.at(-1)).toBe('');
      expect(files.get(url)!.replaceAll('\r\n', '')).not.toMatch(/[\r\n]/);
      for (const row of csv(files.get(url)!)) expect(Object.keys(row)).toHaveLength(columns.length);
    }
  });
  it('ciro, vergi, ödeme ve kasa toplamları gün özetiyle kuruşu kuruşuna aynıdır', () => {
    const KEY: Record<number, string> = { 1900: '1', 700: '2' };
    expect(closures).toHaveLength(2);
    for (const { zNumber, summary } of closures) {
      const cases = sheet('businesscases', zNumber);
      const turnover = cases.filter((c) => c.GV_TYP === 'Umsatz');
      expect(sum(turnover.map((c) => cents(c.Z_UMS_BRUTTO)))).toBe(summary.net);
      for (const x of summary.taxes) {
        const c = turnover.find((q) => q.UST_SCHLUESSEL === KEY[x.rateBp]);
        expect([cents(c?.Z_UMS_BRUTTO), cents(c?.Z_UMS_NETTO), cents(c?.Z_UST)]).toEqual([x.gross, x.net, x.tax]);
      }
      expect(turnover).toHaveLength(summary.taxes.length);
      expect(sum(cases.filter((c) => c.GV_TYP!.startsWith('Trinkgeld')).map((c) => cents(c.Z_UMS_BRUTTO)))).toBe(summary.tips);
      const pays = sheet('payment', zNumber);
      const bar = sum(pays.filter((p) => p.ZAHLART_TYP === 'Bar').map((p) => cents(p.Z_ZAHLART_BETRAG)));
      expect(bar).toBe(summary.cash.expected + summary.cash.difference);
      const [closing] = sheet('cashpointclosing', zNumber);
      expect(cents(closing!.Z_SE_BARZAHLUNGEN)).toBe(bar);
      expect(cents(closing!.Z_SE_ZAHLUNGEN)).toBe(sum(pays.map((p) => cents(p.Z_ZAHLART_BETRAG))));
      // Her iş türünün toplamı, alınan paranın toplamına eşittir.
      expect(sum(cases.map((c) => cents(c.Z_UMS_BRUTTO)))).toBe(cents(closing!.Z_SE_ZAHLUNGEN));
      expect(cents(sheet('cash_per_currency', zNumber)[0]!.ZAHLART_BETRAG_WAEH)).toBe(bar);
      expect(closing).toMatchObject({ TAXONOMIE_VERSION: '2.4', ORT: 'Berlin; Mitte', LAND: 'DEU', USTID: 'DE123456789' });
    }
  });
  it('her belgenin satırları, vergi dökümü ve ödemeleri birbirini tutar', () => {
    const by = (name: string, column: string) => {
      const m = new Map<string, number>();
      for (const r of sheet(name)) m.set(r.BON_ID!, (m.get(r.BON_ID!) ?? 0) + cents(r[column]));
      return m;
    };
    const lines = by('lines_vat', 'POS_BRUTTO');
    const vat = by('transactions_vat', 'BON_BRUTTO');
    const paid = by('datapayment', 'BASISWAEH_BETRAG');
    const bons = sheet('transactions');
    expect(new Set(bons.map((b) => b.BON_ID)).size).toBe(bons.length);
    expect(new Set(bons.map((b) => `${b.Z_NR}/${b.BON_NR}`)).size).toBe(bons.length);
    for (const b of bons) {
      const total = cents(b.UMS_BRUTTO);
      expect(lines.get(b.BON_ID!) ?? 0, b.BON_ID).toBe(total);
      expect(vat.get(b.BON_ID!) ?? 0).toBe(total);
      expect(paid.get(b.BON_ID!)).toBe(b.BON_TYP === 'Beleg' ? total : 0);
      expect(b.BON_ENDE).toMatch(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/);
    }
    for (const l of sheet('lines')) {
      const line = sheet('lines_vat').filter((v) => v.BON_ID === l.BON_ID && v.POS_ZEILE === l.POS_ZEILE);
      // Birim fiyat × miktar satır tutarını verir (en çok bir kuruş yuvarlama).
      expect(Math.abs(Number(l.STK_BR!.replace(',', '.')) * Number(l.MENGE!.replace(',', '.')) * 100 - sum(line.map((v) => cents(v.POS_BRUTTO))))).toBeLessThan(1);
    }
    const discounts = sheet('itemamounts');
    expect(discounts.some((d) => d.TYP === 'discount')).toBe(true);
  });
  it('imzalar, kesinti, iade bağı ve TSE künyesi yer alır', () => {
    const [tse] = sheet('tse', 1);
    expect(tse).toMatchObject({ TSE_ID: '1', TSE_SERIAL: [...f.state.tss.values()][0]!.serial_number, TSE_SIG_ALGO: 'ecdsa-plain-SHA256', TSE_PD_ENCODING: 'UTF-8' });
    expect(tse!.TSE_ZERTIFIKAT_I).toHaveLength(1000);
    expect(tse!.TSE_ZERTIFIKAT_II).toHaveLength(500);
    const signed = sheet('transactions_tse');
    expect(signed).toHaveLength(sheet('transactions').length);
    const failed = signed.filter((x) => x.TSE_TA_FEHLER);
    expect(failed.some((x) => x.BON_ID === outage && x.TSE_TANR === '')).toBe(true);
    expect(signed.filter((x) => !x.TSE_TA_FEHLER).every((x) => x.TSE_TA_SIG && x.TSE_TANR && x.TSE_TA_SIGZ)).toBe(true);
    const back = sheet('transactions', 2).find((b) => b.BON_ID === refund.id)!;
    expect(back).toMatchObject({ BON_STORNO: '1', BON_TYP: 'Beleg', BON_NOTIZ: 'Reklamation' });
    expect(cents(back.UMS_BRUTTO)).toBe(refund.total);
    expect(sheet('references', 2).find((r) => r.BON_ID === refund.id)).toMatchObject({ REF_TYP: 'Transaktion', REF_Z_NR: '1', REF_BON_ID: sold.id });
    expect(sheet('lines').some((l) => l.P_STORNO === '1' && l.MENGE!.startsWith('-'))).toBe(true);
    expect(sheet('businesscases').map((c) => c.GV_TYP)).toEqual(expect.arrayContaining(['Forderungsentstehung', 'Forderungsaufloesung', 'Anfangsbestand', 'Geldtransit', 'Einzahlung', 'Auszahlung', 'DifferenzSollIst', 'TrinkgeldAN', 'TrinkgeldAG']));
    expect(sheet('transactions').some((b) => b.KUNDE_NAME === 'Weber "GmbH"')).toBe(true);
    expect(sheet('transactions').some((b) => b.BON_TYP === 'AVBestellung')).toBe(true);
  });
  it('kapanmamış gün ve eğitim satışları pakete girmez; belge sayfası doludur', async () => {
    expect((await o.req('GET', '/fiscal/dsfinvk?from=2020-01-01&to=2020-01-02')).body.error).toBe('FISCAL_NO_CLOSURE');
    expect((await o.req('GET', `/fiscal/dsfinvk?from=2020-01-01&to=2099-01-01&training=1`)).body.error).toBe('FISCAL_NO_CLOSURE');
    const page = (await o.req('GET', '/fiscal/documentation')).body.toString();
    expect(page.indexOf('Entwurf')).toBeLessThan(page.indexOf('ELSTER'));
    for (const x of ['Steuerberater', (await t.status()).posSerial, (await t.status()).fiskaly!.serial!, 'Hauptstraße 1', 'DE123456789', 'fiskaly SIGN DE']) expect(page).toContain(x);
    const waiter = await h.staff('waiter', 'Can', '2222');
    expect((await waiter.req('GET', '/fiscal/documentation')).status).toBe(403);
    expect((await waiter.req('GET', '/fiscal/dsfinvk?from=2020-01-01&to=2099-01-01')).status).toBe(403);
  });
});

it('ZIP: Türkçe ad, boş dosya ve büyük içerik geri okunur', () => {
  const big = 'çöğüş;1,00\r\n'.repeat(20_000);
  const b = zip([{ name: 'gün/özet.csv', data: big }, { name: 'boş.txt', data: '' }]);
  expect(b.length).toBeLessThan(5000);
  expect([...unzip(b)]).toEqual([['gün/özet.csv', big], ['boş.txt', '']]);
});
