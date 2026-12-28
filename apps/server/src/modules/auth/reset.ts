import { randomInt } from 'node:crypto';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import type { Sqlite } from '../../db/client.ts';
import { PgDatabase } from '../../db/pg/database.ts';
import { hashPin, pairingCode, sha256 } from '../../kernel/crypto.ts';

/** Program çalışırken de kayıtlara ulaşır. Veri klasörünü yalnız bilgisayarın yöneticisi açabildiği için bu komutları başka kimse kullanamaz. */
function records(dataDir: string, databaseUrl: string): Sqlite {
  const file = join(dataDir, 'ubipos.db');
  if (!databaseUrl && !existsSync(file)) throw new Error(`Kayıt bulunamadı: ${file}`);
  const db = databaseUrl ? (new PgDatabase(databaseUrl, { patience: 5000 }) as unknown as Sqlite) : new Database(file, { fileMustExist: true });
  db.pragma('busy_timeout = 5000');
  return db;
}
/** Ekranı olmayan sunucuda (Docker, uzak bilgisayar) ilk cihaz için: `node server.js yeni-cihaz`. Kod 10 dakika geçerlidir ve bir kez kullanılır. */
export function newDevice(dataDir: string, databaseUrl = ''): string {
  const db = records(dataDir, databaseUrl);
  try {
    const code = pairingCode();
    db.prepare("insert into pairings (code_hash, mode, name, expires_at) values (?, 'register', 'Kasa', ?)").run(sha256(code), Date.now() + 10 * 60_000);
    return code;
  } finally {
    db.close();
  }
}
/** PIN unutulunca: `node server.js yeni-pin`. */
export async function resetOwnerPin(dataDir: string, databaseUrl = ''): Promise<{ name: string; pin: string }> {
  const db = records(dataDir, databaseUrl);
  try {
    const owner = db.prepare('select id, name from users where is_owner = 1').get() as { id: string; name: string } | undefined;
    if (!owner) throw new Error('Program henüz kurulmamış.');
    const pin = String(randomInt(1_000_000)).padStart(6, '0');
    const hash = await hashPin(pin);
    const now = Date.now();
    db.transaction(() => {
      db.prepare('update users set pin_hash = ?, pin_length = ?, active = 1 where id = ?').run(hash, pin.length, owner.id);
      db.prepare('delete from sessions where user_id = ?').run(owner.id);
      db.prepare("insert into audit_log (at, business_date, action, entity, entity_id, details) values (?, ?, 'user.pin_reset', 'user', ?, ?)").run(now, new Date(now).toISOString().slice(0, 10), owner.id, JSON.stringify({ name: owner.name }));
    }).immediate();
    return { name: owner.name, pin };
  } finally {
    db.close();
  }
}
