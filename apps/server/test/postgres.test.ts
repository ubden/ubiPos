/** PostgreSQL'e özel davranışlar; yalnız `UBIPOS_TEST_POSTGRES` verilince çalışır. */
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { newId } from '@ubipos/core';
import Database from 'better-sqlite3';
import { afterAll, describe, expect, it } from 'vitest';
import { loadConfig } from '../src/config.ts';
import type { Sqlite } from '../src/db/client.ts';
import { PgDatabase } from '../src/db/pg/database.ts';
import { createServer } from '../src/server.ts';
import { client, harness, onPostgres } from './helpers.ts';

const dirs: string[] = [];
const folder = () => {
  const d = mkdtempSync(join(tmpdir(), 'qr-pg-'));
  dirs.push(d);
  return d;
};
afterAll(() => {
  for (const d of dirs) rmSync(d, { recursive: true, force: true });
});
const config = (dataDir: string) => loadConfig({ dataDir, webDir: 'yok', menuDir: 'yok', logLevel: 'silent' });
/** Tabloların bütün satırları, ekleniş sırasıyla. */
function contents(db: Sqlite, names: string[]): Record<string, unknown[]> {
  return Object.fromEntries(names.map((t) => [t, (db.prepare(`select * from "${t}" order by rowid`).all() as Record<string, unknown>[]).map(({ rowid: _, ...x }) => x)]));
}

describe.runIf(onPostgres)('PostgreSQL', () => {
  it('SQLite yedeği PostgreSQL’e, oradan alınan yedek yeniden SQLite’a eksiksiz geçer', { timeout: 120_000 }, async () => {
    const [a, b] = [folder(), folder()];
    const lite = await createServer(config(a), join(a, 'ubipos.db'));
    const c = client(lite);
    await c.post('/auth/self-pair', { name: 'Kasa' });
    await c.post('/setup/demo', { language: 'tr', country: 'TR', menu: 'restaurant', ownerName: 'Ayşe', ownerPin: '1234' });
    const first = await lite.app.backup.run('daily');
    await lite.stop();

    const file = new Database(join(a, 'backups', first.name), { readonly: true });
    const names = file.prepare("select name from sqlite_master where type = 'table' and name not like 'sqlite_%' and name <> '__drizzle_migrations'").pluck().all() as string[];
    const before = contents(file, names);
    file.close();
    expect((before.bills as unknown[]).length).toBeGreaterThan(50);

    writeFileSync(join(b, 'restore.txt'), join(a, 'backups', first.name));
    const pg = await createServer(config(b));
    expect(pg.app.backup.lastError).toBeNull();
    expect(contents(pg.app.sqlite, names)).toEqual(before);
    // Taşınan kayıtlarla çalışmaya devam eder: sayaçlar ve kendiliğinden artan numaralar kaldığı yerdedir.
    const d = client(pg);
    d.cookies.set('x', 'x');
    for (const [k, v] of c.cookies) d.cookies.set(k, v);
    expect((await d.req('GET', '/auth/me')).status).toBeLessThan(500);
    const audits = (before.audit_log as { seq: number }[]).at(-1)?.seq ?? 0;
    const again = await pg.app.backup.run('daily');
    pg.app.sqlite.prepare("insert into audit_log (at, business_date, action, entity) values (1, '2026-01-01', 'x', 'x')").run();
    expect(pg.app.sqlite.prepare('select max(seq) from audit_log').pluck().get()).toBe(audits + 1);
    const back = new Database(join(b, 'backups', again.name), { readonly: true });
    expect(contents(back, names)).toEqual(before);
    expect(back.pragma('foreign_key_check')).toEqual([]);
    back.close();

    // Bozuk seçim eldeki kayıtları götürmez.
    await pg.stop();
    const junk = join(b, 'bozuk.db');
    writeFileSync(junk, 'veritabanı değil');
    writeFileSync(join(b, 'restore.txt'), junk);
    const safe = await createServer(config(b));
    expect(safe.app.backup.lastError).toBe('RESTORE_FAILED');
    expect(safe.app.sqlite.prepare('select count(*) from bills').pluck().get()).toBe((before.bills as unknown[]).length);
    await safe.stop();
    // Baştan başlanınca eldeki kayıtlar dosya olarak kalır.
    writeFileSync(join(b, 'restore.txt'), 'bastan');
    const fresh = await createServer(config(b));
    expect(fresh.app.settings.get('setupDone')).toBeFalsy();
    expect(readdirSync(b).some((f) => /^ubipos\.demo-.*\.db$/.test(f))).toBe(true);
    await fresh.stop();
  });

  it('bağlantı koparsa yarım işlem kaydedilmez, sonraki komut yeniden bağlanır', async () => {
    const h = await harness();
    const pg = h.server.app.sqlite as unknown as PgDatabase;
    const other = new PgDatabase(pg.url);
    const cut = () => {
      const [pid] = (pg.raw('select pg_backend_pid()').rows?.[0] ?? []) as [number];
      other.raw('select pg_terminate_backend($1)', [pid]);
      other.raw('select pg_sleep(0.05)');
    };
    const id = newId();
    const add = (key: string) => pg.prepare('insert into counters (key, value) values (?, 1)').run(key);
    expect(() => pg.transaction(() => {
      add('a');
      cut();
      add('b');
    })()).toThrow('DATABASE_DOWN');
    expect(pg.inTransaction).toBe(false);
    expect(pg.prepare("select count(*) from counters where key in ('a', 'b')").pluck().get()).toBe(0);
    cut();
    await h.owner.put(`/categories/${id}`, { name: 'Yeni', color: '#0f8b8d' });
    expect(pg.prepare('select name from categories where id = ?').pluck().get(id)).toBe('Yeni');
    // Aynı veritabanını ikinci bir ubiPos açamaz.
    const second = new PgDatabase(pg.url, { lock: true, patience: 300 });
    expect(() => second.raw('select 1')).toThrow(/başka bir ubiPos/);
    second.close();
    other.close();
    await h.close();
  });
});
