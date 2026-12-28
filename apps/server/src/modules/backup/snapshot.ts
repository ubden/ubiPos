/**
 * Ayrı süreçte çalışır: yıllık veride yedek ve bütünlük denetimi on saniyeler sürer, satış ekranları bu sırada beklememelidir.
 * Kullanım: snapshot <kaynak> <hedef>, snapshot --check <dosya> veya PostgreSQL için snapshot --postgres <göç klasörü> <hedef>.
 * PostgreSQL adresi parolalı olduğundan komut satırına yazılmaz, UBIPOS_SNAPSHOT_URL değişkeninden okunur.
 */
import { closeSync, fsyncSync, openSync } from 'node:fs';
import Database from 'better-sqlite3';
import { snapshotPostgres } from '../../db/pg/open.ts';

function check(file: string): string | null {
  let db: Database.Database;
  try {
    db = new Database(file, { readonly: true, fileMustExist: true });
  } catch {
    return 'BACKUP_CORRUPT';
  }
  try {
    if (db.pragma('quick_check', { simple: true }) !== 'ok') return 'BACKUP_CORRUPT';
    return db.prepare("select 1 from sqlite_master where name = 'order_lines'").get() ? null : 'BACKUP_FOREIGN';
  } catch {
    return 'BACKUP_CORRUPT';
  } finally {
    db.close();
  }
}
function run(args: string[]): string | null {
  const [a, b, c] = args as [string, string, string];
  if (a === '--check') return check(b);
  if (a === '--postgres') {
    snapshotPostgres(process.env.UBIPOS_SNAPSHOT_URL ?? '', c, b);
    return safe(c);
  }
  const db = new Database(a, { fileMustExist: true });
  try {
    // Tek okuma anının tutarlı kopyasıdır; satış aynı anda yazmaya devam eder.
    db.prepare('VACUUM INTO ?').run(b);
  } finally {
    db.close();
  }
  return safe(b);
}
function safe(file: string): string | null {
  const fd = openSync(file, 'r+');
  fsyncSync(fd);
  closeSync(fd);
  return check(file);
}
let error: string | null;
try {
  error = run(process.argv.slice(2));
} catch (e) {
  const { code = '', message } = e as { code?: string; message: string };
  error = code === 'SQLITE_FULL' ? 'DISK_FULL' : `${code || 'BACKUP_FAILED'} ${message}`;
}
if (error) process.stderr.write(error);
process.exitCode = error ? 1 : 0;
