/**
 * Ayrı süreçte çalışır: yıllık veride yedek ve bütünlük denetimi on saniyeler sürer, satış ekranları bu sırada beklememelidir.
 * Kullanım: snapshot <kaynak> <hedef>   veya   snapshot --check <dosya>
 */
import { closeSync, fsyncSync, openSync } from 'node:fs';
import Database from 'better-sqlite3';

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
  const [a, b] = args as [string, string];
  if (a === '--check') return check(b);
  const db = new Database(a, { fileMustExist: true });
  try {
    // Tek okuma anının tutarlı kopyasıdır; satış aynı anda yazmaya devam eder.
    db.prepare('VACUUM INTO ?').run(b);
  } finally {
    db.close();
  }
  const fd = openSync(b, 'r+');
  fsyncSync(fd);
  closeSync(fd);
  return check(b);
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
