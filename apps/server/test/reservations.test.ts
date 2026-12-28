import type { FloorView, KnownGuest, OrderView, ReservationDay, ReservationView, SavedReservation, Seated, TableOptions, WaitingView } from '@ubipos/contracts';
import { addDays, businessDate, localParts, newId, zonedTime } from '@ubipos/core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { adjacent, type Seat, suggestTables } from '../src/modules/reservations/seating.ts';
import { type Client, type Harness, harness } from './helpers.ts';

const MIN = 60_000;
const seatOf = (name: string, seats: number, x: number, y: number, extra: Partial<Seat> = {}): Seat => ({ id: name, areaId: 'a', name, seats, shape: 'square', x, y, w: 120, h: 120, rotation: 0, ...extra });

describe('masa önerisi', () => {
  // Dört sütunlu düzgün yerleşim: 1 2 3 4 / 5 6 7 8
  const grid = Array.from({ length: 8 }, (_, i) => seatOf(String(i + 1), 4, 64 + (i % 4) * 184, 64 + Math.floor(i / 4) * 184));
  it('sığan en küçük tek masayı seçer', () => {
    const list = [seatOf('büyük', 8, 0, 0), seatOf('orta', 4, 200, 0), seatOf('küçük', 2, 400, 0)];
    expect(suggestTables(list, 2)).toEqual(['küçük']);
    expect(suggestTables(list, 3)).toEqual(['orta']);
    expect(suggestTables(list, 7)).toEqual(['büyük']);
  });
  it('tek masa yetmezse en az sayıda komşu masayı birleştirir', () => {
    expect(suggestTables(grid, 8)).toEqual(['1', '2']);
    expect(suggestTables(grid, 10)).toHaveLength(3);
    // 2 ve 6 dolu: 1 yalnız 5'e komşu kalır.
    expect(suggestTables(grid.filter((t) => t.name !== '2' && t.name !== '6'), 7)).toEqual(['1', '5']);
    expect(suggestTables(grid, 33)).toEqual([]);
  });
  it('uzak, çapraz, başka bölgedeki ve sabit masalar birleştirilmez', () => {
    const a = seatOf('a', 4, 0, 0);
    expect(adjacent(a, seatOf('b', 4, 184, 0))).toBe(true);
    expect(adjacent(a, seatOf('b', 4, 184, 184))).toBe(false);
    expect(adjacent(a, seatOf('b', 4, 400, 0))).toBe(false);
    expect(adjacent(a, seatOf('b', 4, 184, 0, { areaId: 'başka' }))).toBe(false);
    expect(adjacent(a, seatOf('b', 4, 184, 0, { shape: 'booth' }))).toBe(false);
    // Dikine çevrilmiş uzun masa yatayda daha az yer tutar.
    expect(adjacent(a, seatOf('b', 4, 200, 0, { w: 240, h: 80 }))).toBe(true);
    expect(adjacent(a, seatOf('b', 4, 200, 0, { w: 240, h: 80, rotation: 90 }))).toBe(false);
  });
});

let h: Harness;
let o: Client;
let floor: FloorView;
const TZ = 'Europe/Istanbul';
const today = () => businessDate(Date.now(), TZ, 300);
const at = (days: number, hour: number, minute = 0) => zonedTime(addDays(today(), days), hour * 60 + minute, TZ);
const table = (name: string) => floor.tables.find((t) => t.name === name)!.id;
const name = (id: string) => floor.tables.find((t) => t.id === id)!.name;
const body = (startAt: number, extra: object = {}) => ({ name: 'Ahmet', guests: 4, startAt, ...extra });
const book = (startAt: number, extra: object = {}, c: Client = o, id = newId()) => c.put<SavedReservation>(`/reservations/${id}`, body(startAt, extra));
const view = (id: string) => o.get<ReservationView>(`/reservations/${id}`);
const live = async (id: string) => (await o.get<FloorView>('/floor')).tables.find((t) => t.id === id)!;
const audit = (id: string) => (h.server.app.sqlite.prepare('select action from audit_log where entity_id = ? order by seq').all(id) as { action: string }[]).map((x) => x.action);

beforeAll(async () => {
  h = await harness();
  o = h.owner;
  floor = await o.get('/floor');
});
afterAll(() => h.close());

describe('rezervasyon', () => {
  it('üç bilgiyle kaydedilir: süre ayardan, masa öneriden gelir', async () => {
    const r = await book(at(1, 19, 30));
    expect(r.tableIds.map(name)).toEqual(['1']);
    const v = await view(r.id);
    expect(v).toMatchObject({ name: 'Ahmet', status: 'confirmed', endAt: at(1, 21, 30), noShows: 0, createdBy: 'Ayşe' });
    const day = await o.get<ReservationDay>(`/reservations?date=${addDays(today(), 1)}`);
    expect(day.reservations.map((x) => x.id)).toEqual([r.id]);
    expect(day).toMatchObject({ from: at(1, 5), to: at(2, 5) });
    // Aynı saatte ikinci kayıt sıradaki boş masaya gider; kalabalık komşu masalara.
    expect((await book(at(1, 20))).tableIds.map(name)).toEqual(['2']);
    expect((await book(at(1, 20), { guests: 7 })).tableIds).toHaveLength(2);
  });
  it('gece yarısından sonraki kayıt aynı iş gününde görünür', async () => {
    const r = await book(at(3, 1), { name: 'Gece' });
    expect((await o.get<ReservationDay>(`/reservations?date=${addDays(today(), 2)}`)).reservations.map((x) => x.id)).toContain(r.id);
  });
  it('masa seçmeden de kaydedilir', async () => {
    const r = await book(at(4, 12), { tableIds: [] });
    expect(r.tableIds).toEqual([]);
  });
  it('geçmiş saate kayıt yazılmaz', async () => {
    expect((await o.req('PUT', `/reservations/${newId()}`, body(Date.now() - 3 * 60 * MIN))).body).toMatchObject({ error: 'RESERVATION_PAST' });
  });

  it('dolu masada kiminle çakıştığını söyler; art arda gelen kayıt çakışmaz', async () => {
    const t = table('5');
    const a = await book(at(5, 19), { name: 'Elif Kaya', tableIds: [t], minutes: 90 });
    const clash = await o.req('PUT', `/reservations/${newId()}`, body(at(5, 20), { tableIds: [t] }));
    expect(clash.status).toBe(409);
    expect(clash.body).toMatchObject({ error: 'RESERVATION_CONFLICT', params: { table: '5', name: 'Elif Kaya', from: '19:00', to: '20:30', id: a.id } });
    await book(at(5, 20, 30), { tableIds: [t] });
    await book(at(5, 17, 30), { tableIds: [t], minutes: 90 });
    // Kendi kaydını düzenlemek kendisiyle çakışmaz.
    await o.put(`/reservations/${a.id}`, body(at(5, 19), { name: 'Elif Kaya', tableIds: [t], minutes: 90, note: 'Pencere kenarı' }));
    expect(await view(a.id)).toMatchObject({ note: 'Pencere kenarı' });
  });
  it('çakışan kayıt yetki ister; garson yönetici PIN’iyle geçer', async () => {
    const t = table('6');
    await book(at(5, 19), { tableIds: [t] });
    const w = await h.staff('waiter', 'Selin', '5555');
    const id = newId();
    const input = body(at(5, 20), { tableIds: [t], force: true });
    expect((await w.req('PUT', `/reservations/${id}`, input)).body).toMatchObject({ error: 'FORBIDDEN', permission: 'reservations.overbook' });
    const { token } = await w.post('/auth/approve', { pin: '1234', permission: 'reservations.overbook' });
    expect((await w.req('PUT', `/reservations/${id}`, input, { 'x-approval': token })).status).toBe(200);
    // Çakışma yoksa "yine de" demek yetki istemez.
    await book(at(5, 19), { tableIds: [table('7')], force: true }, w);
  });
  it('sürükleme saati, süreyi ve masayı değiştirir; çakışırsa yerinde kalır', async () => {
    const a = await book(at(6, 19), { tableIds: [table('8')] });
    const b = await book(at(6, 19), { tableIds: [table('9')], name: 'Berk' });
    await o.post(`/reservations/${a.id}/move`, { startAt: at(6, 18, 15), minutes: 60, tableIds: [table('10')] });
    expect(await view(a.id)).toMatchObject({ startAt: at(6, 18, 15), endAt: at(6, 19, 15), tableIds: [table('10')] });
    expect((await o.req('POST', `/reservations/${a.id}/move`, { startAt: at(6, 19), minutes: 60, tableIds: [table('9')] })).body).toMatchObject({ error: 'RESERVATION_CONFLICT', params: { name: 'Berk', id: b.id } });
    expect((await view(a.id)).tableIds).toEqual([table('10')]);
  });
  it('uygun masa yoksa yakın boş saatleri söyler', async () => {
    for (const t of floor.tables) await book(at(7, 19), { tableIds: [t.id], minutes: 60 });
    const q = await o.get<TableOptions>(`/reservations/tables?startAt=${at(7, 19)}&guests=2&minutes=60`);
    expect(q.suggested).toEqual([]);
    expect(q.others).toContain(at(7, 18));
    expect(q.others).toContain(at(7, 20));
    expect(q.tables.every((t) => t.conflict)).toBe(true);
    expect((await book(at(7, 19), { minutes: 60 })).tableIds).toEqual([]);
  });

  it('gelmeyen ve iptal edilen masayı bırakır; geri alınca yeniden tutar', async () => {
    const t = table('11');
    const a = await book(at(8, 19), { tableIds: [t] });
    await o.post(`/reservations/${a.id}/status`, { status: 'cancelled', reason: 'Vazgeçti' });
    expect(await view(a.id)).toMatchObject({ status: 'cancelled', cancelReason: 'Vazgeçti' });
    await o.post(`/reservations/${a.id}/status`, { status: 'confirmed' });
    expect(await view(a.id)).toMatchObject({ status: 'confirmed', cancelReason: '' });
    await o.post(`/reservations/${a.id}/status`, { status: 'no_show' });
    const b = await book(at(8, 19), { tableIds: [t], name: 'Cem' });
    expect((await o.req('POST', `/reservations/${a.id}/status`, { status: 'confirmed' })).body).toMatchObject({ error: 'RESERVATION_CONFLICT', params: { id: b.id } });
    await o.post(`/reservations/${a.id}/status`, { status: 'confirmed', force: true });
    expect(audit(a.id)).toEqual(['reservation.create', 'reservation.cancel', 'reservation.restore', 'reservation.no_show', 'reservation.restore']);
  });
  it('telefon yazılınca kişi tanınır; gelmeme sayısı bütün yazımlarda aynıdır', async () => {
    const first = await book(at(9, 12), { name: 'Derya', phone: '0532 111 22 33' });
    await o.post(`/reservations/${first.id}/status`, { status: 'no_show' });
    expect(await o.get<KnownGuest>(`/reservations/guest?phone=${encodeURIComponent('+90 532 111 22 33')}`)).toMatchObject({ customerId: null, name: 'Derya', noShows: 1 });
    const cid = newId();
    await o.put(`/customers/${cid}`, { name: 'Derya Ak', phones: ['5321112233'], note: 'Fıstık alerjisi' });
    expect(await o.get<KnownGuest>('/reservations/guest?phone=05321112233')).toMatchObject({ customerId: cid, name: 'Derya Ak', note: 'Fıstık alerjisi', noShows: 1 });
    const again = await book(at(9, 14), { name: 'Derya Ak', phone: '5321112233' });
    expect(await view(again.id)).toMatchObject({ customerId: cid, noShows: 1 });
    expect(await o.get('/reservations/guest?phone=0532')).toBeNull();
    // Silme talebinde numara rezervasyonda da kalmaz.
    await o.del(`/customers/${cid}`);
    expect(h.server.app.sqlite.prepare('select name, phone, normalized from reservations where id = ?').get(again.id)).toEqual({ name: '—', phone: '', normalized: '' });
  });
  it('yeni kayıt kuralı bir kez çalıştırır', async () => {
    await o.put(`/rules/${newId()}`, { trigger: 'reservation_created', action: 'notify', how: { roleIds: [] } });
    const a = await book(at(10, 19), { name: 'Kural' });
    await o.put(`/reservations/${a.id}`, body(at(10, 20), { name: 'Kural' }));
    const runs = h.server.app.sqlite.prepare('select message from rule_runs where ref = ?').all(a.id) as { message: string }[];
    expect(runs).toHaveLength(1);
    expect(runs[0]!.message).toContain('Kural');
  });
  it('günün listesi yazıcıya gider', async () => {
    expect(await o.post('/reservations/print', { date: addDays(today(), 5) })).toEqual({ printed: true });
    const job = h.server.app.sqlite.prepare("select document from print_jobs where dedupe_key like 'reservations:%'").get() as { document: string };
    expect(job.document).toContain('Elif Kaya');
    expect(job.document).toContain('19:00');
    expect(job.document).toContain('Pencere kenarı');
  });
});

describe('oturtma', () => {
  const now = () => Date.now();
  it('masaya adisyon açar, masaları birleştirir; hesap kapanınca biter', async () => {
    const ts = [table('13'), table('14')];
    const r = await book(now(), { name: 'Grup', guests: 7, tableIds: ts, note: 'Doğum günü' });
    const orderId = newId();
    expect(await o.post<Seated>(`/reservations/${r.id}/seat`, { orderId })).toEqual({ orderId });
    expect(await o.get<OrderView>(`/orders/${orderId}`)).toMatchObject({ status: 'open', guests: 7, note: 'Doğum günü', tableName: '13' });
    expect((await live(ts[1]!)).joinedToId).toBe(ts[0]);
    expect(await view(r.id)).toMatchObject({ status: 'seated', orderId, tableIds: ts });
    // Yeniden basmak ikinci adisyon açmaz.
    expect(await o.post<Seated>(`/reservations/${r.id}/seat`, { orderId: newId() })).toEqual({ orderId });
    await o.post(`/orders/${orderId}/cancel`, { reason: 'Misafir kalktı' });
    expect((await view(r.id)).status).toBe('confirmed');
  });
  it('sipariş ekranından çıkınca boş adisyon masayı boşaltmaz', async () => {
    const r = await book(now(), { tableIds: [table('15')] });
    const orderId = newId();
    await o.post(`/reservations/${r.id}/seat`, { orderId });
    await o.post(`/orders/${orderId}/cancel`, { reason: '-' });
    expect((await o.get<OrderView>(`/orders/${orderId}`)).status).toBe('open');
    expect((await view(r.id)).status).toBe('seated');
  });
  it('oturtma geri alınır: boş adisyon kapanır; ürün girildiyse geri alınmaz', async () => {
    const t = table('16');
    const r = await book(now(), { tableIds: [t] });
    const first = newId();
    await o.post(`/reservations/${r.id}/seat`, { orderId: first });
    await o.post(`/reservations/${r.id}/status`, { status: 'confirmed' });
    expect((await o.get<OrderView>(`/orders/${first}`)).status).toBe('cancelled');
    expect(await live(t)).toMatchObject({ order: null, state: 'reserved' });
    const second = newId();
    await o.post(`/reservations/${r.id}/seat`, { orderId: second });
    const product = (await o.get('/catalog')).products.find((p: { name: string }) => p.name === 'Künefe');
    await o.post(`/orders/${second}/lines`, { lines: [{ id: newId(), productId: product.id }] });
    expect((await o.req('POST', `/reservations/${r.id}/status`, { status: 'confirmed' })).body).toMatchObject({ error: 'RESERVATION_HAS_ORDER' });
    const m = (await o.get('/payment-methods') as { id: string; kind: string }[]).find((x) => x.kind === 'cash')!;
    const due = (await o.get<OrderView>(`/orders/${second}`)).due.total;
    await o.post(`/orders/${second}/settle`, { billId: newId(), payments: [{ id: newId(), methodId: m.id, amount: due }], expectedTotal: due, printReceipt: false });
    expect(await view(r.id)).toMatchObject({ status: 'completed', orderId: null });
  });
  it('dolu masaya oturtulmaz; başka masa seçilir', async () => {
    const t = table('17');
    const walkIn = newId();
    await o.post('/orders', { id: walkIn, type: 'dine_in', tableId: t, guests: 2 });
    const q = await o.get<TableOptions>(`/reservations/tables?startAt=${now()}&guests=2`);
    expect(q.tables.find((x) => x.id === t)!.occupiedUntil).toBeGreaterThan(now());
    // Açık adisyon yakın saate kaydı durdurmaz, uyarır.
    const r = await book(now(), { tableIds: [t] });
    expect(r.occupied).toBe('17');
    expect((await o.req('POST', `/reservations/${r.id}/seat`, { orderId: newId() })).body).toMatchObject({ error: 'TABLE_HAS_ORDER', params: { table: '17' } });
    const orderId = newId();
    await o.post(`/reservations/${r.id}/seat`, { orderId, tableIds: [table('18')] });
    expect(await view(r.id)).toMatchObject({ status: 'seated', tableIds: [table('18')] });
    // Adisyon taşınınca rezervasyon da yeni masada görünür.
    await o.post(`/orders/${orderId}/move`, { tableId: table('19') });
    expect((await view(r.id)).tableIds).toEqual([table('19')]);
    // Başka adisyona birleşen misafir, o hesap kapanınca kalkar.
    await o.post(`/orders/${orderId}/move`, { tableId: t, ifOccupied: 'merge' });
    expect(await view(r.id)).toMatchObject({ status: 'seated', orderId: walkIn, tableIds: [t] });
    await o.post(`/orders/${walkIn}/cancel`, { reason: 'Deneme' });
    expect((await view(r.id)).status).toBe('completed');
  });
  it('ayrılmış masaya doğrudan adisyon açılınca oturur; boş kapanırsa yerine döner', async () => {
    const t = table('20');
    const r = await book(now(), { tableIds: [t] });
    const orderId = newId();
    await o.post('/orders', { id: orderId, type: 'dine_in', tableId: t });
    expect((await view(r.id)).status).toBe('seated');
    await o.post(`/orders/${orderId}/cancel`, { reason: '-' });
    expect(await view(r.id)).toMatchObject({ status: 'confirmed', orderId: null });
  });
  it('başka günün rezervasyonu bugün oturtulmaz', async () => {
    const r = await book(at(11, 19));
    expect((await o.req('POST', `/reservations/${r.id}/seat`, { orderId: newId() })).body).toMatchObject({ error: 'RESERVATION_NOT_TODAY' });
  });
});

describe('bekleme listesi', () => {
  it('boş masa varsa bekletmez; doluyken süre söyler ve sıradakileri hesaba katar', async () => {
    const x = await harness({ areas: [{ name: 'Salon', tables: 2 }] });
    try {
      const [a, b] = (await x.owner.get<FloorView>('/floor')).tables;
      const wait = async (guests: number) => (await x.owner.get<{ minutes: number | null }>(`/waitlist/estimate?guests=${guests}`)).minutes;
      expect(await wait(2)).toBe(0);
      // Sığacak masa yoksa süre uydurulmaz.
      expect(await wait(12)).toBeNull();
      await x.owner.post('/orders', { id: newId(), type: 'dine_in', tableId: a!.id, guests: 2 });
      await x.owner.post('/orders', { id: newId(), type: 'dine_in', tableId: b!.id, guests: 4 });
      expect(await wait(2)).toBe(90);
      const first = newId();
      expect((await x.owner.put(`/waitlist/${first}`, { name: 'Can', guests: 2 })).quotedMinutes).toBe(90);
      expect(await wait(2)).toBe(120);
      const second = newId();
      await x.owner.put(`/waitlist/${second}`, { name: 'Ece', guests: 3, phone: '05321234567' });
      const list = () => x.owner.get<WaitingView[]>('/waitlist');
      expect((await list()).map((w) => w.name)).toEqual(['Can', 'Ece']);

      await x.owner.post(`/waitlist/${first}/status`, { status: 'called' });
      expect((await list())[0]).toMatchObject({ status: 'called' });
      await x.owner.post(`/waitlist/${first}/status`, { status: 'left' });
      expect((await list()).map((w) => w.name)).toEqual(['Ece']);
      await x.owner.post(`/waitlist/${first}/status`, { status: 'waiting' });
      expect(await list()).toHaveLength(2);

      expect((await x.owner.req('POST', `/waitlist/${second}/seat`, { orderId: newId(), tableIds: [a!.id] })).body).toMatchObject({ error: 'TABLE_HAS_ORDER' });
      const busy = (await x.owner.get<FloorView>('/floor')).tables.find((t) => t.id === a!.id)!.order!;
      await x.owner.post(`/orders/${busy.id}/cancel`, { reason: 'Kalktı' });
      const orderId = newId();
      await x.owner.post(`/waitlist/${second}/seat`, { orderId, tableIds: [a!.id] });
      expect((await list()).map((w) => w.name)).toEqual(['Can']);
      expect(await x.owner.get<OrderView>(`/orders/${orderId}`)).toMatchObject({ status: 'open', guests: 3 });
      const day = await x.owner.get<ReservationDay>('/reservations');
      expect(day.reservations).toMatchObject([{ name: 'Ece', status: 'seated', orderId, tableIds: [a!.id] }]);
      expect((await x.owner.req('POST', `/waitlist/${second}/seat`, { orderId: newId(), tableIds: [a!.id] })).body).toMatchObject({ error: 'WAITING_GONE' });
    } finally {
      await x.close();
    }
  });
  it('sıradan oturan misafir, masanın sonraki rezervasyonunu oturmuş göstermez', async () => {
    const t = table('12');
    const later = await book(Date.now() + 30 * MIN, { tableIds: [t], name: 'Sonraki' });
    const w = newId();
    await o.put(`/waitlist/${w}`, { name: 'Sıradaki', guests: 2 });
    expect((await o.req('POST', `/waitlist/${w}/seat`, { orderId: newId(), tableIds: [t] })).body).toMatchObject({ error: 'RESERVATION_CONFLICT', params: { name: 'Sonraki' } });
    await o.post(`/waitlist/${w}/seat`, { orderId: newId(), tableIds: [t], force: true });
    expect((await view(later.id)).status).toBe('confirmed');
  });
});

describe('yaz saati (Almanya)', () => {
  const BERLIN = 'Europe/Berlin';
  /** Ayın son pazarı. */
  const lastSunday = (year: number, month: number) => {
    const d = new Date(Date.UTC(year, month, 0));
    d.setUTCDate(d.getUTCDate() - d.getUTCDay());
    return d.toISOString().slice(0, 10);
  };
  it('gün 23 veya 25 saattir; akşam kayıtları doğru saatte durur ve basılır', async () => {
    const x = await harness({ language: 'de', country: 'DE', areas: [{ name: 'Gastraum', tables: 2 }] });
    try {
      const year = localParts(Date.now(), BERLIN).date.slice(0, 4);
      const days = [Number(year), Number(year) + 1].flatMap((y) => [[lastSunday(y, 3), 23], [lastSunday(y, 10), 25]] as const).filter(([d]) => d > addDays(businessDate(Date.now(), BERLIN, 300), 1)).slice(0, 2);
      expect(new Set(days.map(([, n]) => n))).toEqual(new Set([23, 25]));
      for (const [sunday, hours] of days) {
        // Saat pazar 02:00-03:00 arasında değişir; bu, cumartesi iş gününün içindedir.
        const saturday = addDays(sunday, -1);
        const night = await x.owner.get<ReservationDay>(`/reservations?date=${saturday}`);
        expect((night.to - night.from) / 3_600_000).toBe(hours);
        const evening = zonedTime(sunday, 19 * 60 + 30, BERLIN);
        expect(localParts(evening, BERLIN)).toMatchObject({ date: sunday, hour: 19, minute: 30 });
        const r = await x.owner.put<SavedReservation>(`/reservations/${newId()}`, { name: 'Weber', guests: 2, startAt: evening });
        const day = await x.owner.get<ReservationDay>(`/reservations?date=${sunday}`);
        expect((day.to - day.from) / 3_600_000).toBe(24);
        expect(day.reservations.map((v) => v.id)).toEqual([r.id]);
        await x.owner.post('/reservations/print', { date: sunday });
        const doc = x.server.app.sqlite.prepare("select document from print_jobs where dedupe_key like 'reservations:%' order by created_at desc, id desc").get() as { document: string };
        expect(doc.document).toContain('19:30  Weber');
        // Saat değişirken süren gece kaydı: süre gerçek zamandır.
        const late = await x.owner.put<SavedReservation>(`/reservations/${newId()}`, { name: 'Nacht', guests: 2, startAt: zonedTime(sunday, 60, BERLIN), minutes: 180 });
        const v = await x.owner.get<ReservationView>(`/reservations/${late.id}`);
        expect(localParts(v.endAt, BERLIN).hour).toBe(hours === 23 ? 5 : 3);
      }
    } finally {
      await x.close();
    }
  });
});
