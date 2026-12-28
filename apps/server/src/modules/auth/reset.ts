import { randomInt } from 'node:crypto';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import { hashPin } from '../../kernel/crypto.ts';

/** PIN unutulunca: `node server.js yeni-pin`. Veri klasörünü yalnız Windows yöneticisi açabildiği için başka kimse kullanamaz. */
export async function resetOwnerPin(dataDir: string): Promise<{ name: string; pin: string }> {
  const file = join(dataDir, 'qradisyon.db');
  if (!existsSync(file)) throw new Error(`Kayıt bulunamadı: ${file}`);
  const db = new Database(file, { fileMustExist: true });
  try {
    db.pragma('busy_timeout = 5000');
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
