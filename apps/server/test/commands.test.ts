import type { CatalogView, FloorView, ServerEvent } from '@ubipos/contracts';
import { newId } from '@ubipos/core';
import Database from 'better-sqlite3';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Checkpointer } from '../src/db/checkpoint.ts';
import { AppError } from '../src/kernel/errors.ts';
import { Ctx } from '../src/kernel/app.ts';
import { type Harness, harness, onPostgres } from './helpers.ts';

let h: Harness;
beforeAll(async () => {
  h = await harness();
});
afterAll(() => h.close());

/** Diske yapılan yazma sayısını (en dıştaki işlem) sayar. */
function commits(): { count: () => number; stop: () => void } {
  const { sqlite } = h.server.app;
  const original = sqlite.transaction.bind(sqlite);
  let n = 0;
  (sqlite as any).transaction = (fn: any) => {
    const t = original(fn) as any;
    return { immediate: (...a: any[]) => {
      if (!sqlite.inTransaction) n++;
      return t.immediate(...a);
    } };
  };
  return { count: () => n, stop: () => delete (sqlite as any).transaction };
}

describe('toplu komut', () => {
  it('aynı anda gelen komutlar tek yazmada toplanır; hatalı olan yalnız kendini geri alır', async () => {
    const [a, b, c] = (await h.owner.get<FloorView>('/floor')).tables;
    const seen: ServerEvent[] = [];
    const off = h.server.app.bus.on((e) => void seen.push(...e));
    const disk = commits();
    const ids = [newId(), newId(), newId()];
    const out = await Promise.all([
      h.owner.req('POST', '/orders', { id: ids[0], type: 'dine_in', tableId: a?.id, guests: 2 }),
      h.owner.req('POST', '/orders', { id: ids[1], type: 'dine_in', tableId: newId(), guests: 2 }),
      h.owner.req('POST', '/orders', { id: ids[2], type: 'dine_in', tableId: b?.id, guests: 2 }),
    ]);
    expect(out.map((r) => r.status < 400)).toEqual([true, false, true]);
    expect(disk.count()).toBe(1);
    disk.stop();
    off();
    const rows = h.server.app.sqlite.prepare('select id from orders').pluck().all();
    expect(rows).toEqual(expect.arrayContaining([ids[0], ids[2]]));
    expect(rows).not.toContain(ids[1]);
    expect(seen.some((e) => e.id === ids[1])).toBe(false);
    expect(seen.some((e) => e.id === ids[2])).toBe(true);
    const tables = (await h.owner.get<FloorView>('/floor')).tables;
    expect([a, b, c].map((t) => tables.find((x) => x.id === t?.id)?.state !== 'free')).toEqual([true, true, false]);
  });

  it('aynı anda iki kez gelen komut bir kez işlenir', async () => {
    const table = (await h.owner.get<FloorView>('/floor')).tables.find((t) => t.state === 'free');
    const { id } = await h.owner.post('/orders', { id: newId(), type: 'dine_in', tableId: table?.id, guests: 1 });
    const p = (await h.owner.get<CatalogView>('/catalog')).products.find((x) => x.name === 'Mercimek çorbası');
    const body = { lines: [{ id: newId(), productId: p?.id, qty: 1000 }] };
    const key = { 'x-command-id': newId() };
    const two = await Promise.all([h.owner.req('POST', `/orders/${id}/lines`, body, key), h.owner.req('POST', `/orders/${id}/lines`, body, key)]);
    expect(two.map((r) => r.status)).toEqual([200, 200]);
    expect(two.map((r) => r.headers['x-replayed'] ?? null)).toEqual([null, '1']);
    expect(two[1]?.body).toEqual(two[0]?.body);
    expect((await h.owner.get(`/orders/${id}`)).lines).toHaveLength(1);
  });

  it('diske yazılamazsa hiçbiri olmamış sayılır, olay yayımlanmaz', async () => {
    const { app } = h.server;
    const ctxs = [new Ctx(app), new Ctx(app), new Ctx(app)];
    let ran = 0;
    const after: number[] = [];
    // İkinci komut, disk dolduğunda olduğu gibi tüm işlemi geri aldırır; üçüncüsü hiç çalışmamalıdır.
    const jobs = ctxs.map((c, i) => app.commands.run(c, () => {
      ran++;
      c.next('deneme');
      c.after(() => after.push(i));
      if (i === 1) {
        app.sqlite.exec('rollback');
        throw new AppError('INTERNAL', 500);
      }
    }));
    expect((await Promise.allSettled(jobs)).map((r) => r.status)).toEqual(['rejected', 'rejected', 'rejected']);
    for (const c of ctxs) c.flush();
    expect(ran).toBe(2);
    expect(after).toEqual([]);
    expect(app.sqlite.prepare("select value from counters where key = 'deneme'").get()).toBeUndefined();
    expect(app.sqlite.inTransaction).toBe(false);
    expect(await app.commands.run(ctxs[0] as Ctx, () => 5)).toBe(5);
  });
});

it.skipIf(onPostgres)('ara dosya ayrı iş parçacığında asıl veritabanına taşınır', async () => {
  const { sqlite } = h.server.app;
  const c = new Checkpointer();
  c.start(sqlite);
  expect(sqlite.pragma('wal_autocheckpoint', { simple: true })).toBe(16_000);
  sqlite.exec('create table t_deneme (a); insert into t_deneme values (1)');
  // Asıl dosya, ara dosya olmadan okunduğunda da kaydı içermelidir.
  await expect.poll(() => {
    const raw = new Database(sqlite.name, { readonly: true });
    const [r] = raw.pragma('wal_checkpoint(NOOP)') as { log: number; checkpointed: number }[];
    raw.close();
    return r ? r.log - r.checkpointed : -1;
  }, { timeout: 12_000, interval: 300 }).toBe(0);
  await c.stop();
  expect(sqlite.pragma('wal_autocheckpoint', { simple: true })).toBe(1000);
}, 20_000);
