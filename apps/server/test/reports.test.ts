import { inflateRawSync } from 'node:zlib';
import type { BillView, CatalogView, DayView, FloorView, OrderView, ReportName, ReportTable, ReportView } from '@ubipos/contracts';
import { newId, splitEven, sum } from '@ubipos/core';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { type Client, type Harness, harness } from './helpers.ts';

let h: Harness;
let o: Client;
let waiter: Client & { userId: string };
let cat: CatalogView;
const closures: DayView['summary'][] = [];
const DAYS = ['2025-03-01', '2025-03-02', '2025-03-03', '2025-03-05'];

let s = 20250301;
const rnd = () => {
  s = (s * 1664525 + 1013904223) % 4294967296;
  return s / 4294967296;
};
const int = (a: number, b: number) => a + Math.floor(rnd() * (b - a + 1));
const pick = <T>(xs: readonly T[]): T => xs[int(0, xs.length - 1)] as T;
const chance = (p: number) => rnd() < p;
const at = (t: ReportTable | undefined, key: string) => t?.columns.findIndex((c) => c.key === key) ?? -1;
const table = (v: ReportView, key: string) => v.tables.find((t) => t.key === key);
const total = (v: ReportView, key: string, c: string) => Number(table(v, key)?.total?.[at(table(v, key), c)] ?? 0);
const column = (v: ReportView, key: string, c: string) => (table(v, key)?.rows ?? []).map((r) => r[at(table(v, key), c)] as number);
const tile = (v: ReportView, key: string) => v.tiles.find((t) => t.key === key)?.value ?? 0;
const report = (name: ReportName, q: string, c: Client = o) => c.get<ReportView>(`/reports/${name}?${q}`);
const range = (from: string, to = from) => `period=custom&from=${from}&to=${to}`;
const RECIPE = { un: 'ing-un', et: 'ing-et' };

/** Rastgele bir gün: masa, gel-al ve paket; bölünen, indirimli, ikramlı, iptalli, iadeli hesaplar. */
async function day(date: string, orders: number, customer: string): Promise<void> {
  const session = newId();
  vi.setSystemTime(new Date(`${date}T08:00:00Z`));
  for (const c of [o, waiter]) await c.post('/auth/login', { userId: c === o ? h.ownerId : waiter.userId, pin: c === o ? '1234' : '4321' });
  await o.post('/cash/sessions', { id: session, registerId: h.server.app.sqlite.prepare('select id from registers').pluck().get() as string, openingFloat: 50_000 });
  const paid: string[] = [];
  for (let k = 0; k < orders; k++) {
    vi.setSystemTime(new Date(Date.now() + int(5, 25) * 60_000));
    const c = chance(0.5) ? waiter : o;
    const type = pick(['dine_in', 'dine_in', 'takeaway', 'quick'] as const);
    const free = (await o.get<FloorView>('/floor')).tables.find((t) => t.state === 'free')!;
    const id = newId();
    await c.post<OrderView>('/orders', { id, type, ...(type === 'dine_in' ? { tableId: free.id, guests: int(0, 5) } : {}), ...(chance(0.15) ? { customerId: customer } : {}) });
    let x = await c.post<OrderView>(`/orders/${id}/lines`, {
      lines: Array.from({ length: int(1, 5) }, () => {
        const p = pick(cat.products.filter((y) => !y.openPrice && !y.modifierGroupIds?.length));
        return { id: newId(), productId: p.id, portionId: pick(p.portions).id, qty: int(1, 6) * 500 };
      }),
    });
    await c.post(`/orders/${id}/send`, {});
    if (chance(0.3) && x.lines.length > 1) await o.post(`/orders/${id}/lines/${x.lines[0]!.id}/void`, { reason: pick(['yanlış', 'geç kaldı']), qty: 500 });
    if (chance(0.25)) await o.post(`/orders/${id}/lines/${x.lines.at(-1)!.id}/comp`, { reason: 'ikram', qty: 500 });
    if (chance(0.3)) {
      const l = (await o.get<OrderView>(`/orders/${id}`)).lines.find((y) => !y.comped && y.qty > y.voidedQty)!;
      if (l) await o.post(`/orders/${id}/lines/${l.id}/discount`, { amount: int(1, 999), reason: 'kırık' });
    }
    if (chance(0.3)) await o.post(`/orders/${id}/discount`, { discount: chance(0.5) ? { kind: 'percent', bp: int(100, 3333) } : { kind: 'amount', amount: int(1, 5000) }, reason: 'tanıdık' });
    x = await o.get<OrderView>(`/orders/${id}`);
    if (chance(0.1)) {
      await o.post(`/orders/${id}/cancel`, { reason: 'kalktı' });
      continue;
    }
    // Ürüne göre bölme: önce bir satır ayrı hesap olur.
    const open = x.lines.filter((l) => l.qty - l.voidedQty > 0);
    if (chance(0.35) && open.length > 1) {
      const part = open[0]!;
      const selection = [{ lineId: part.id, qty: 500 }];
      const q = await o.get(`/orders/${id}/quote?lines=${part.id}:500`);
      const billId = newId();
      await o.post(`/orders/${id}/settle`, { billId, expectedTotal: q.totals.total, selection, payments: q.totals.total ? [{ id: newId(), methodId: 'pay-card', amount: q.totals.total }] : [] });
      paid.push(billId);
      x = await o.get<OrderView>(`/orders/${id}`);
    }
    const billId = newId();
    const n = x.due.total > 3 && chance(0.3) ? 2 : 1;
    let left = x.due.total;
    for (const [i, amount] of splitEven(left, n).entries()) {
      const tip = chance(0.2) ? int(1, 2000) : 0;
      await o.post(`/orders/${id}/settle`, { billId, expectedTotal: left, allowPartial: i < n - 1, payments: left ? [{ id: newId(), methodId: pick(['pay-cash', 'pay-card']), amount, tip }] : [] });
      left -= amount;
    }
    paid.push(billId);
    if (chance(0.25)) {
      const b = await o.get<BillView>(`/bills/${pick(paid)}`);
      if (b.status === 'paid' && b.total > 0) await o.req('POST', `/bills/${b.id}/refund`, { id: newId(), methodId: 'pay-cash', reason: 'beğenmedi', ...(chance(0.6) ? { lines: [{ id: b.lines[0]!.id, qty: 500 }] } : {}) });
    }
  }
  const cash = await o.get(`/cash/sessions/${session}`);
  await o.post(`/cash/sessions/${session}/movements`, { id: newId(), kind: 'expense', amount: 1250, category: 'Malzeme' });
  await o.post(`/cash/sessions/${session}/close`, { counted: Math.max(0, cash.expected - 1250 - 75) });
  closures.push((await o.get<DayView>('/cash/day')).summary);
  await o.post('/cash/day/close', { id: newId(), print: false });
}

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(`${DAYS[0]}T06:00:00Z`) });
  h = await harness();
  o = h.owner;
  waiter = await h.staff('waiter', 'Mehmet', '4321');
  cat = await o.get('/catalog');
  const customer = newId();
  await o.put(`/customers/${customer}`, { name: 'Komşu', discountBp: 750 });
  const db = h.server.app.sqlite;
  for (const [id, cost] of [[RECIPE.un, 4500], [RECIPE.et, 62_000]] as const) db.prepare('insert into ingredients (id, name, unit, cost_per_thousand) values (?, ?, ?, ?)').run(id, id, 'g', cost);
  for (const p of cat.products.slice(0, 8)) db.prepare("insert into recipe_items (id, owner_kind, owner_id, ingredient_id, qty, waste_bp) values (?, 'product', ?, ?, 90000, 1000)").run(newId(), p.id, RECIPE.et);
  for (const d of DAYS) await day(d, 28, customer);
}, 240_000);
afterAll(async () => {
  vi.useRealTimers();
  await h.close();
});

/** Rapor toplamlarını gün sonu özetleriyle karşılaştırır. */
async function same(q: string, list: DayView['summary'][]): Promise<void> {
  const all = (k: 'net' | 'bills' | 'guests' | 'gross' | 'discounts' | 'comps' | 'refunds' | 'voids' | 'tips') => sum(list.map((x) => x[k]));
  const by = <T, K extends string | number | null>(rows: T[], key: (x: T) => K, value: (x: T) => number) => Object.fromEntries([...Map.groupBy(rows, key)].map(([k, g]) => [String(k), sum(g.map(value))]).filter(([, v]) => v !== 0).sort());
  const overview = await report('overview', q);
  expect([tile(overview, 'net'), tile(overview, 'bills'), tile(overview, 'guests')]).toEqual([all('net'), all('bills'), all('guests')]);
  expect(sum(overview.chart!.points.map((p) => p.value))).toBe(all('net'));
  const sales = await report('sales', `${q}&group=month`);
  expect(Object.fromEntries(['net', 'bills', 'guests', 'gross', 'discounts', 'comps', 'refunds'].map((k) => [k, total(sales, 'periods', k)]))).toEqual(Object.fromEntries((['net', 'bills', 'guests', 'gross', 'discounts', 'comps', 'refunds'] as const).map((k) => [k, all(k)])));
  expect(total(sales, 'periods', 'tax')).toBe(sum(list.flatMap((x) => x.taxes.map((t) => t.tax))));
  for (const [name, key] of [['products', 'products'], ['categories', 'categories']] as const) {
    const v = await report(name, q);
    expect(['net', 'gross', 'discounts', 'comps', 'refunds'].map((k) => total(v, key, k))).toEqual([all('net'), all('gross'), all('discounts'), all('comps'), all('refunds')]);
  }
  const hours = await report('hours', q);
  expect([total(hours, 'hours', 'net'), total(hours, 'weekdays', 'net'), total(hours, 'hours', 'bills')]).toEqual([all('net'), all('net'), all('bills')]);
  const types = table(await report('types', q), 'types')!;
  expect(by(types.rows, (r) => r[0] as string, (r) => r[at(types, 'net')] as number)).toEqual(by(list.flatMap((x) => x.types), (x) => x.type, (x) => x.amount));
  const taxes = table(await report('taxes', q), 'rates')!;
  expect(by(taxes.rows, (r) => r[0] as number, (r) => r[2] as number)).toEqual(by(list.flatMap((x) => x.taxes), (x) => x.rateBp, (x) => x.tax));
  expect(by(taxes.rows, (r) => r[0] as number, (r) => r[3] as number)).toEqual(by(list.flatMap((x) => x.taxes), (x) => x.rateBp, (x) => x.gross));
  const staff = table(await report('staff', q), 'staff')!;
  expect(by(staff.rows, (r) => r[0] as string, (r) => r[1] as number)).toEqual(by(list.flatMap((x) => x.staff), (x) => x.name, (x) => x.amount));
  const pays = table(await report('payments', q), 'methods')!;
  for (const k of ['amount', 'count', 'tips'] as const) expect(by(pays.rows, (r) => r[0] as string, (r) => r[at(pays, k)] as number)).toEqual(by(list.flatMap((x) => x.payments), (x) => x.name, (x) => x[k]));
  const fixes = await report('corrections', q);
  expect(['discounts', 'comps', 'voids', 'refunds'].map((k) => tile(fixes, k))).toEqual([all('discounts'), all('comps'), all('voids'), all('refunds')]);
  expect(table(fixes, 'list')!.more).toBeUndefined();
  expect(sum(column(fixes, 'list', 'amount'))).toBe(total(fixes, 'people', 'amount'));
  const profit = await report('profit', q);
  expect(total(profit, 'profit', 'base') + total(profit, 'noRecipe', 'base')).toBe(sum(list.flatMap((x) => x.taxes.map((t) => t.net))));
}

describe('raporlar', () => {
  it('her günün raporu o günün Z özetiyle kuruşu kuruşuna aynıdır', async () => {
    expect(closures).toHaveLength(DAYS.length);
    expect(sum(closures.map((c) => c.refunds))).toBeGreaterThan(0);
    for (const [i, d] of DAYS.entries()) await same(range(d), [closures[i]!]);
  });
  it('dönem raporu, kapanmış günlerin toplamıdır; satış olmayan gün boş görünür', async () => {
    await same(range(DAYS[0]!, DAYS[3]), closures);
    const v = await report('overview', range(DAYS[0]!, DAYS[3]));
    expect(v.chart!.points.map((p) => p.x)).toEqual(['2025-03-01', '2025-03-02', '2025-03-03', '2025-03-04', '2025-03-05']);
    expect(v.chart!.points[3]!.value).toBe(0);
    const closed = await report('closures', range(DAYS[0]!, DAYS[3]));
    expect(column(closed, 'closures', 'net')).toEqual(closures.map((c) => c.net).reverse());
    expect(tile(closed, 'difference')).toBe(-75 * DAYS.length);
    expect((await o.get(`/reports/closures/${table(closed, 'closures')!.ids![0]}/summary`)).net).toBe(closures.at(-1)!.net);
  });
  it('süzgeç parçaları bütünü verir', async () => {
    const q = range(DAYS[0]!, DAYS[3]);
    const net = sum(closures.map((c) => c.net));
    const parts = async (name: ReportName, f: string, values: string[]) => sum(await Promise.all(values.map(async (x) => tile(await report(name, `${q}&${f}=${x}`), 'net'))));
    expect(await parts('sales', 'type', ['dine_in', 'takeaway', 'quick', 'delivery'])).toBe(net);
    expect(await parts('sales', 'user', [h.ownerId, waiter.userId])).toBe(net);
    expect(await parts('products', 'category', cat.categories.map((c) => c.id))).toBe(net);
  });
  it('indirim ve ikram, yapan kişi ve nedeniyle yazılır; müşteri indiriminin kişisi yoktur', async () => {
    const v = await report('corrections', range(DAYS[0]!, DAYS[3]));
    const reasons = table(v, 'reasons')!.rows.map((r) => `${r[1]}:${r[0]}`);
    expect(reasons).toEqual(expect.arrayContaining(['discount:kırık', 'discount:tanıdık', 'discount:null', 'comp:ikram', 'void:yanlış', 'void:kalktı', 'refund:beğenmedi']));
    expect(table(v, 'people')!.rows.map((r) => r[0])).toEqual(expect.arrayContaining(['Ayşe', null]));
    const mine = await report('corrections', `${range(DAYS[0]!, DAYS[3])}&user=${h.ownerId}`);
    expect(total(mine, 'people', 'amount')).toBe(table(v, 'people')!.rows.find((r) => r[0] === 'Ayşe')![1]);
  });
  it('kârlılık: maliyet reçete, fire ve porsiyon çarpanından; reçetesizler ayrı', async () => {
    const v = await report('profit', range(DAYS[0]!, DAYS[3]));
    const t = table(v, 'profit')!;
    const plain = t.rows.find((r) => !String(r[0]).includes('('))!;
    // 90 g net, %10 kayıp → 100 g; kilosu 620 ₺ → adet başına 62 ₺.
    expect(plain[at(t, 'unitCost')]).toBe(6200);
    expect(plain[at(t, 'profit')]).toBe((plain[at(t, 'base')] as number) - (plain[at(t, 'cost')] as number));
    expect(table(v, 'noRecipe')!.rows.length).toBeGreaterThan(0);
  });
  it('yetki: garson göremez, kasiyer yalnız satışı görür', async () => {
    const q = range(DAYS[0]!);
    expect((await waiter.req('GET', `/reports/overview?${q}`)).status).toBe(403);
    const cashier = await h.staff('cashier', 'Kerem', '2222', 'register');
    const v = await report('overview', q, cashier);
    expect(v.tiles.length).toBeGreaterThan(0);
    expect(table(v, 'methods')).toBeUndefined();
    for (const u of [`/reports/profit?${q}`, `/reports/sales?${q}&user=${waiter.userId}`, `/reports/export?${q}`, `/reports/taxes/file?format=xlsx&${q}`]) expect((await cashier.req('GET', u)).status).toBe(403);
    expect((await cashier.get('/reports/meta')).users).toEqual([]);
    expect((await o.req('GET', '/reports/yok')).status).toBe(404);
    expect((await o.req('GET', '/reports/sales?period=custom&from=2025-02-30')).status).toBe(400);
  });
});

const unzip = (b: Buffer): Map<string, string> => {
  const out = new Map<string, string>();
  for (let i = 0; b.readUInt32LE(i) === 0x04034b50;) {
    const [method, size, name] = [b.readUInt16LE(i + 8), b.readUInt32LE(i + 18), b.readUInt16LE(i + 26)];
    const start = i + 30 + name + b.readUInt16LE(i + 28);
    const data = b.subarray(start, start + size);
    out.set(b.subarray(i + 30, i + 30 + name).toString(), (method ? inflateRawSync(data) : data).toString('utf8'));
    i = start + size;
  }
  return out;
};
describe('dosyalar', () => {
  const q = range(DAYS[0]!, DAYS[3]);
  it('Excel gerçek sayı ve para biçimi taşır; her rapor üç dilde iki türde üretilir', async () => {
    const net = sum(closures.map((c) => c.net));
    const r = await o.req<Buffer>('GET', `/reports/sales/file?format=xlsx&lang=de&group=day&${q}`);
    expect(r.headers['content-disposition']).toContain('deneme-lokantasi-umsatz-2025-03-01_2025-03-05.xlsx');
    const files = unzip(r.body);
    const sheets = [...files].filter(([k]) => k.startsWith('xl/worksheets/')).map(([, v]) => v).join('');
    expect(sheets).toContain(`<v>${(net / 100).toFixed(2)}</v>`);
    expect(sheets).toContain('Deneme Lokantası');
    expect(files.get('xl/styles.xml')).toContain('₺');
    for (const name of ['overview', 'products', 'categories', 'hours', 'tables', 'types', 'delivery', 'payments', 'taxes', 'staff', 'corrections', 'profit', 'stock', 'closures'] as const) {
      for (const [format, lang, magic] of [['xlsx', 'tr', 'PK'], ['pdf', 'en', '%PDF']] as const) {
        const f = await o.req<Buffer>('GET', `/reports/${name}/file?format=${format}&lang=${lang}&${q}`);
        expect([name, f.status, Buffer.isBuffer(f.body) ? f.body.subarray(0, magic.length).toString() : f.body]).toEqual([name, 200, magic]);
      }
    }
  });
  it('satış dökümünde hesap ve satır toplamları, vergisiyle birlikte birbirine eşittir', async () => {
    const read = async (rows: string, decimal = 'comma') => {
      const text = (await o.req<Buffer>('GET', `/reports/export?rows=${rows}&lang=tr&decimal=${decimal}&${q}`)).body.toString('utf8');
      expect(text.startsWith('\uFEFF')).toBe(true);
      const sep = decimal === 'comma' ? ';' : ',';
      const [head, ...body] = text.slice(1).trim().split('\r\n').map((l) => l.split(sep));
      const add = (name: string) => {
        const i = head!.indexOf(name);
        expect(i, name).toBeGreaterThanOrEqual(0);
        return sum(body.map((r) => Math.round(Number(r[i]!.replace(',', '.')) * 100)));
      };
      return { head: head!, add, count: body.length };
    };
    const bills = await read('bills');
    const lines = await read('lines', 'dot');
    expect(bills.count).toBe(sum(closures.map((c) => c.bills)) + (h.server.app.sqlite.prepare("select count(*) n from bills where kind = 'refund'").pluck().get() as number));
    expect(bills.add('Toplam (₺)')).toBe(sum(closures.map((c) => c.net)));
    for (const name of bills.head.filter((x) => /^(Toplam|Vergi|Vergisiz)/.test(x))) expect([name, lines.add(name)]).toEqual([name, bills.add(name)]);
    const taxes = closures.flatMap((c) => c.taxes);
    expect(sum(bills.head.filter((x) => x.startsWith('Vergi ')).map(bills.add))).toBe(sum(taxes.map((t) => t.tax)));
  });
});

describe('eğitim modu', () => {
  it('eğitim hesapları hiçbir rapora karışmaz, sayısı bildirilir', async () => {
    const x = await harness({ country: 'DE', language: 'de' });
    const c = x.owner;
    const p = (await c.get<CatalogView>('/catalog')).products.find((y) => !y.openPrice)!;
    const id = newId();
    await c.post('/orders', { id, type: 'quick' });
    const v = await c.post<OrderView>(`/orders/${id}/lines`, { lines: [{ id: newId(), productId: p.id, qty: 2000 }] });
    await c.post(`/orders/${id}/send`, {});
    await c.post(`/orders/${id}/lines/${v.lines[0]!.id}/void`, { reason: 'x', qty: 1000 });
    const due = (await c.get<OrderView>(`/orders/${id}`)).due.total;
    await c.post(`/orders/${id}/settle`, { billId: newId(), expectedTotal: due, payments: [{ id: newId(), methodId: 'pay-cash', amount: due }] });
    for (const name of ['overview', 'payments', 'corrections', 'staff', 'taxes'] as const) {
      const r = await report(name, 'period=today', c);
      expect([name, r.training, r.tiles.filter((t) => t.value).length, sum(r.tables.map((t) => t.rows.length))]).toEqual([name, 1, 0, 0]);
    }
    await x.close();
  }, 60_000);
});
