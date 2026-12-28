import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import Database from 'better-sqlite3';
import { type BetterSQLite3Database, drizzle } from 'drizzle-orm/better-sqlite3';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { openPostgres, isPostgresUrl } from './pg/open.ts';
import * as schema from './schema.ts';

export type Sqlite = Database.Database;
export type Db = BetterSQLite3Database<typeof schema>;

interface Journal {
  entries: { when: number; tag: string }[];
}

export const TOO_NEW = 'Veritabanı bu programdan daha yeni bir sürümle açılmış. Programı güncelleyin.';
export function pending(sqlite: Sqlite, dir: string): { pending: number; newer: boolean; fresh: boolean } {
  const journal = JSON.parse(readFileSync(join(dir, 'meta/_journal.json'), 'utf8')) as Journal;
  let has: unknown;
  try {
    has = sqlite.prepare('select 1 from __drizzle_migrations limit 1').get();
  } catch (e) {
    // Tablo yok: boş veritabanı.
    if (!/no such table|does not exist/.test((e as Error).message)) throw e;
  }
  if (!has) return { pending: journal.entries.length, newer: false, fresh: true };
  const last = (sqlite.prepare('select max(created_at) as at from __drizzle_migrations').get() as { at: number | null }).at ?? 0;
  const latest = Math.max(...journal.entries.map((e) => e.when));
  return { pending: journal.entries.filter((e) => e.when > last).length, newer: last > latest, fresh: false };
}

/** `restore.txt` içine yedek yerine bu yazılırsa program boş veritabanıyla, kurulum ekranından açılır. */
export const START_FRESH = 'bastan';
/** Yeniden başlatmada geri yüklenecek yedeğin yolu. */
export function restoreNote(dataDir: string): string | null {
  const note = join(dataDir, 'restore.txt');
  return existsSync(note) ? readFileSync(note, 'utf8').trim() : null;
}
/** Eldeki veritabanından ayrılan kopyanın adı: `ubipos.<neden>-<an>.db`. */
export const stampedCopy = (file: string, why: string): string => `${file.replace(/\.db$/, '')}.${why}-${new Date().toISOString().replace(/[:.]/g, '-')}.db`;
/** Seçilen yedeği yerine koyar. Eldeki veritabanı silinmez, yanına adı değiştirilerek bırakılır. */
function applyRestore(file: string): void {
  const source = file === ':memory:' ? null : restoreNote(dirname(file));
  if (source === null) return;
  const fresh = source === START_FRESH;
  if (fresh || existsSync(source)) {
    const old = stampedCopy(file, fresh ? 'demo' : 'geri-yukleme-oncesi');
    for (const end of ['', '-wal', '-shm']) if (existsSync(file + end)) renameSync(file + end, old + end);
    if (!fresh) copyFileSync(source, file);
  }
  rmSync(join(dirname(file), 'restore.txt'));
}

/**
 * Kaybı zararsız kayıtlar (fişin basılma durumu, son görülme saati) diske zorlanmadan yazılır; ilk satışla birlikte kalıcı olur.
 * Yavaş diskte her sipariş için birkaç ayrı bekleme yerine bir bekleme kalır.
 */
export function relaxed<T>(sqlite: Sqlite, fn: () => T): T {
  if (sqlite.inTransaction) return fn();
  sqlite.pragma('synchronous = NORMAL');
  try {
    return fn();
  } finally {
    sqlite.pragma('synchronous = FULL');
  }
}

/** `file` bir PostgreSQL adresi de olabilir; o zaman dosyalar (ürün görselleri, yedekler) yine `dataDir` içindedir. */
export function openDatabase(file: string, migrationsDir: string, dataDir = dirname(file)): { sqlite: Sqlite; db: Db; problem?: string | undefined } {
  if (isPostgresUrl(file)) {
    const { sqlite, problem } = openPostgres(file, migrationsDir, dataDir);
    return { sqlite, db: drizzle(sqlite, { schema, casing: 'snake_case' }), problem };
  }
  if (file !== ':memory:') mkdirSync(dirname(file), { recursive: true });
  applyRestore(file);
  const sqlite = new Database(file);
  sqlite.pragma('journal_mode = WAL');
  // Elektrik kesintisinde son satış kaybolmasın diye her işlem diske yazılır.
  sqlite.pragma('synchronous = FULL');
  sqlite.pragma('foreign_keys = ON');
  sqlite.pragma('busy_timeout = 5000');
  sqlite.pragma('cache_size = -32000');
  sqlite.pragma('temp_store = MEMORY');
  const db = drizzle(sqlite, { schema, casing: 'snake_case' });
  const state = pending(sqlite, migrationsDir);
  if (state.newer) {
    sqlite.close();
    throw new Error(TOO_NEW);
  }
  if (state.pending > 0) {
    if (!state.fresh && file !== ':memory:') {
      sqlite.prepare('VACUUM INTO ?').run(stampedCopy(file, 'guncelleme-oncesi'));
    }
    migrate(db, { migrationsFolder: migrationsDir });
  }
  return { sqlite, db };
}
