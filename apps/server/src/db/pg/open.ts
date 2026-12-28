import { copyFileSync, existsSync, mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import { pending, restoreNote, type Sqlite, START_FRESH, stampedCopy, TOO_NEW } from '../client.ts';
import { applyMigrations, dropAll, fromSqlite, migratePostgres, toSqlite } from './copy.ts';
import { PgDatabase } from './database.ts';

export { isPostgresUrl } from './database.ts';
/** Kayıtlar PostgreSQL'de mi? Dosya gerektiren işler (yedek, rapor bağlantısı) buna bakar. */
export const postgres = (db: Sqlite): PgDatabase | null => ((db as unknown) instanceof PgDatabase ? (db as unknown as PgDatabase) : null);

/** Seçilen yedeği yerine koyar. Eldeki kayıtlar önce veri klasörüne dosya olarak bırakılır. Olmazsa eski kayıtlarla açılır ve nedeni döner. */
function applyRestore(pg: PgDatabase, dataDir: string, dir: string): string | undefined {
  const source = restoreNote(dataDir);
  if (!source) return undefined;
  const work = join(dataDir, 'geri-yukleme.tmp');
  try {
    const fresh = source === START_FRESH;
    if (!fresh && !existsSync(source)) return undefined;
    if (!pending(pg as unknown as Sqlite, dir).fresh) toSqlite(pg, stampedCopy(join(dataDir, 'ubipos.db'), fresh ? 'demo' : 'geri-yukleme-oncesi'), dir);
    if (fresh) pg.transaction(() => dropAll(pg))();
    else {
      // Eski sürümün yedeği önce bugünkü düzene getirilir; yedeğin kendisi değişmez.
      copyFileSync(source, work);
      const db = new Database(work);
      try {
        if (pending(db, dir).newer) throw new Error(TOO_NEW);
        db.pragma('foreign_keys = OFF');
        applyMigrations(db, dir);
      } finally {
        db.close();
      }
      fromSqlite(work, pg, dir);
    }
    return undefined;
  } catch (e) {
    process.stderr.write(`Yedek geri yüklenemedi: ${(e as Error).stack ?? e}\n`);
    return 'RESTORE_FAILED';
  } finally {
    for (const end of ['', '-shm', '-wal']) rmSync(work + end, { force: true });
    rmSync(join(dataDir, 'restore.txt'), { force: true });
  }
}

export function openPostgres(url: string, migrationsDir: string, dataDir: string): { sqlite: Sqlite; problem?: string | undefined } {
  mkdirSync(dataDir, { recursive: true });
  const pg = new PgDatabase(url, { lock: true });
  const sqlite = pg as unknown as Sqlite;
  try {
    const [version, encoding, schema, path] = (pg.raw("select current_setting('server_version_num')::int, current_setting('server_encoding'), current_schema(), current_setting('search_path')").rows?.[0] ?? []) as [number, string, string | null, string];
    if (version < 140_000) throw new Error('PostgreSQL 14 veya daha yenisi gerekir.');
    if (encoding !== 'UTF8') throw new Error('PostgreSQL veritabanı UTF8 olmalıdır.');
    // Adreste seçilen şema yoksa açılır; bir veritabanında birden çok işletme böyle durabilir.
    if (!schema) pg.raw(`create schema if not exists "${(path.split(',').pop() ?? '').trim().replaceAll('"', '')}"`);
    const problem = applyRestore(pg, dataDir, migrationsDir);
    const state = pending(sqlite, migrationsDir);
    if (state.newer) throw new Error(TOO_NEW);
    if (state.pending > 0) {
      if (!state.fresh) toSqlite(pg, stampedCopy(join(dataDir, 'ubipos.db'), 'guncelleme-oncesi'), migrationsDir);
      migratePostgres(pg, migrationsDir);
    }
    return { sqlite, problem };
  } catch (e) {
    pg.close();
    throw e;
  }
}
/** Yedek süreci: kayıtların tek andaki kopyasını dosyaya yazar. */
export function snapshotPostgres(url: string, file: string, migrationsDir: string): void {
  const pg = new PgDatabase(url, { readOnly: true, patience: 10_000 });
  try {
    toSqlite(pg, file, migrationsDir);
  } finally {
    pg.close();
  }
}
export const readPostgres = (url: string): Sqlite => new PgDatabase(url, { readOnly: true, patience: 10_000 }) as unknown as Sqlite;
