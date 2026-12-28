/**
 * PostgreSQL ile SQLite dosyası arasında kopya. Yedek her iki veritabanında da aynı biçimdedir (tek SQLite dosyası):
 * Windows'ta alınan yedek PostgreSQL'e, oradan alınan da Windows'a yüklenir.
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import type { Sqlite } from '../client.ts';
import type { PgDatabase } from './database.ts';

const LEDGER = '__drizzle_migrations';
/** Bir seferde yazılan satır ve yaklaşık boyut. */
const ROWS = 2000;
const BYTES = 4_000_000;
const quote = (s: string) => `"${s.replaceAll('"', '""')}"`;

/** Göçleri sırayla uygular. Drizzle'ınkiyle aynı defteri tutar; `upTo` eski sürümün düzenini kurmak içindir. */
export function applyMigrations(db: Sqlite, dir: string, upTo = Number.POSITIVE_INFINITY): void {
  const journal = JSON.parse(readFileSync(join(dir, 'meta/_journal.json'), 'utf8')) as { entries: { when: number; tag: string }[] };
  db.exec(`CREATE TABLE IF NOT EXISTS ${LEDGER} (id SERIAL PRIMARY KEY, hash text NOT NULL, created_at numeric)`);
  const last = Number((db.prepare(`select max(created_at) at from ${LEDGER}`).get() as { at: number | null }).at ?? 0);
  for (const e of journal.entries) {
    if (e.when <= last || e.when > upTo) continue;
    const sql = readFileSync(join(dir, `${e.tag}.sql`), 'utf8');
    for (const statement of sql.split('--> statement-breakpoint')) db.exec(statement);
    db.prepare(`insert into ${LEDGER} (hash, created_at) values (?, ?)`).run(createHash('sha256').update(sql).digest('hex'), e.when);
  }
}

const list = <T>(pg: PgDatabase, sql: string, ...values: unknown[]): T[] => (pg.raw(sql, values).rows ?? []).map((r) => r[0] as T);
const tables = (pg: PgDatabase): string[] => list(pg, "select tablename from pg_tables where schemaname = current_schema() order by 1");

interface Link { table: string; from: string; to: string; ref: string }
/** Tablolar arası bağlar göçlerden okunur: SQLite'ta ne varsa o. */
function links(dir: string): Link[] {
  const db = new Database(':memory:');
  try {
    applyMigrations(db, dir);
    return (db.prepare("select name from sqlite_master where type = 'table' and name not like 'sqlite_%'").pluck().all() as string[]).flatMap((table) =>
      (db.pragma(`foreign_key_list(${quote(table)})`) as { table: string; from: string; to: string }[]).map((k) => ({ table, from: k.from, to: k.to, ref: k.table })));
  } finally {
    db.close();
  }
}
/** Göçler bağsız uygulanır, bağlar en son kurulur; böylece tabloların sırası ve yeniden kurulması sorun olmaz. */
export function migratePostgres(pg: PgDatabase, dir: string): void {
  const wanted = links(dir);
  pg.transaction(() => {
    for (const [table, name] of (pg.raw("select conrelid::regclass::text, conname from pg_constraint where contype = 'f' and connamespace = current_schema()::regnamespace").rows ?? []) as [string, string][]) pg.raw(`alter table ${table} drop constraint ${quote(name)}`);
    pg.raw("create or replace function ubipos_abort() returns trigger language plpgsql as $$ begin raise exception '%', tg_argv[0]; end $$");
    applyMigrations(pg as unknown as Sqlite, dir);
    link(pg, wanted);
  })();
}
function link(pg: PgDatabase, wanted: Link[]): void {
  for (const k of wanted) pg.raw(`alter table ${quote(k.table)} add constraint ${quote(`fk_${k.table}_${k.from}`)} foreign key (${quote(k.from)}) references ${quote(k.ref)} (${quote(k.to)})`);
}
/** Programın bütün tablolarını kaldırır; yalnız bu şemaya dokunur. */
export function dropAll(pg: PgDatabase): void {
  for (const t of tables(pg)) pg.raw(`drop table ${quote(t)} cascade`);
}

/** Tek andaki kaydın kopyasını SQLite dosyasına yazar. Satış aynı anda sürer. */
export function toSqlite(pg: PgDatabase, file: string, dir: string): void {
  const out = new Database(file);
  try {
    out.pragma('journal_mode = DELETE');
    out.pragma('synchronous = OFF');
    out.pragma('foreign_keys = OFF');
    pg.transaction(() => {
      applyMigrations(out, dir, list<number>(pg, `select max(created_at) from ${LEDGER}`)[0] ?? 0);
      const names = out.prepare("select name from sqlite_master where type = 'table' and name not like 'sqlite_%'").pluck().all() as string[];
      out.transaction(() => {
        for (const t of names) {
          if (t === LEDGER) continue;
          const cols = (out.pragma(`table_info(${quote(t)})`) as { name: string }[]).map((c) => quote(c.name)).join(', ');
          const add = out.prepare(`insert into ${quote(t)} (${cols}) values (${cols.split(', ').map(() => '?').join(', ')})`);
          for (const row of pg.prepare(`select ${cols} from ${quote(t)}`).raw().iterate()) add.run(...(row as unknown[]));
        }
      })();
    })();
  } finally {
    out.close();
  }
}

/** SQLite yedeğini PostgreSQL'e koyar; oradaki kayıtların yerine geçer. Hepsi tek işlemdir: yarıda kalırsa eskisi durur. */
export function fromSqlite(file: string, pg: PgDatabase, dir: string): void {
  const src = new Database(file, { readonly: true, fileMustExist: true });
  const wanted = links(dir);
  try {
    pg.transaction(() => {
      dropAll(pg);
      pg.raw("create or replace function ubipos_abort() returns trigger language plpgsql as $$ begin raise exception '%', tg_argv[0]; end $$");
      applyMigrations(pg as unknown as Sqlite, dir);
      // Dizinler dolu tabloya bir kerede kurulur; satır satır büyütmekten çok daha kısa sürer.
      const indexes = (pg.raw('select indexname, indexdef from pg_indexes where schemaname = current_schema() and indexname not in (select conname from pg_constraint)').rows ?? []) as [string, string][];
      for (const [name] of indexes) pg.raw(`drop index ${quote(name)}`);
      pg.raw("set local maintenance_work_mem = '256MB'");
      for (const t of tables(pg)) {
        if (t === LEDGER) continue;
        const cols = list<string>(pg, "select attname::text from pg_attribute where attrelid = $1::regclass and attnum > 0 and not attisdropped and attname <> 'rowid' order by attnum", quote(t));
        const names = cols.map(quote).join(', ');
        let rows: unknown[] = [];
        let size = 0;
        const flush = () => {
          // JSON dizisi tek değer olarak gider; satır satır yazmaktan onlarca kat hızlıdır.
          if (rows.length) pg.raw(`insert into ${quote(t)} (${names}) select ${names} from json_populate_recordset(null::${quote(t)}, $1::json)`, [`[${rows.join(',')}]`]);
          rows = [];
          size = 0;
        };
        for (const row of src.prepare(`select ${names} from ${quote(t)} order by rowid`).iterate()) {
          const text = JSON.stringify(row).replaceAll('\\u0000', '');
          rows.push(text);
          size += text.length;
          if (rows.length >= ROWS || size >= BYTES) flush();
        }
        flush();
        for (const c of list<string>(pg, "select attname::text from pg_attribute where attrelid = $1::regclass and attidentity <> '' and attname <> 'rowid'", quote(t))) {
          pg.raw(`select setval(pg_get_serial_sequence($1, $2), greatest((select max(${quote(c)}) from ${quote(t)}), 1))`, [quote(t), c]);
        }
      }
      for (const [, sql] of indexes) pg.raw(sql);
      link(pg, wanted);
    })();
    // Yalnız kendi tablolarımız: aynı veritabanında başkasının tabloları da olabilir.
    pg.raw(`vacuum analyze ${tables(pg).map((t) => quote(t)).join(', ')}`);
  } finally {
    src.close();
  }
}
