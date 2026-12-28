import { createHash } from 'node:crypto';
import { createReadStream, existsSync, mkdirSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { copyFile, cp } from 'node:fs/promises';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import type { App } from '../../kernel/app.ts';
import { today } from '../../kernel/app.ts';

export interface BackupFile { name: string; size: number; at: number; reason: string }
const NAME = /^qradisyon-(\d{8}-\d{6})-([a-z_]+)\.db$/;

export class BackupService {
  readonly app: App;
  readonly dir: string;
  #timer: NodeJS.Timeout | null = null;
  #running: Promise<BackupFile> | null = null;
  #soon: NodeJS.Timeout | null = null;
  lastError: string | null = null;
  constructor(app: App) {
    this.app = app;
    this.dir = join(app.config.dataDir, 'backups');
    mkdirSync(this.dir, { recursive: true });
  }
  start(): void {
    this.#timer = setInterval(() => void this.#daily(), 10 * 60_000);
    this.#timer.unref();
    this.#soon = setTimeout(() => void this.#daily(), 30_000);
    this.#soon.unref();
  }
  async stop(): Promise<void> {
    if (this.#timer) clearInterval(this.#timer);
    if (this.#soon) clearTimeout(this.#soon);
    await this.#running?.catch(() => {});
  }
  async #daily(): Promise<void> {
    if (!this.app.settings.get('setupDone')) return;
    const last = this.list()[0];
    if (last && today(this.app, last.at) === today(this.app)) return;
    // İlk yedek beklemez; sonrakiler seçilen saatte alınır.
    if (last && new Date().getHours() < this.app.settings.get('backup').hour) return;
    await this.run('daily').catch(() => {});
  }
  soon(reason: string): void {
    if (this.#soon) clearTimeout(this.#soon);
    this.#soon = setTimeout(() => void this.run(reason).catch(() => {}), 500);
    this.#soon.unref();
  }

  list(): BackupFile[] {
    return readdirSync(this.dir).flatMap((name) => {
      const m = NAME.exec(name);
      if (!m) return [];
      const s = statSync(join(this.dir, name));
      return [{ name, size: s.size, at: Math.round(s.mtimeMs), reason: m[2] as string }];
    }).sort((a, b) => b.name.localeCompare(a.name));
  }
  path(name: string): string | null {
    return NAME.test(name) && existsSync(join(this.dir, name)) ? join(this.dir, name) : null;
  }

  /** Satış sürerken alınabilen yedek. Dosya önce geçici adla yazılır ve bütünlüğü denetlenir. */
  run(reason: string): Promise<BackupFile> {
    this.#running ??= this.#backup(reason).then((f) => {
      this.lastError = null;
      return f;
    }, (e: Error) => {
      this.lastError = e.message;
      this.app.log.error(e, 'yedek alınamadı');
      throw e;
    }).finally(() => {
      this.#running = null;
    });
    return this.#running;
  }
  async #backup(reason: string): Promise<BackupFile> {
    const stamp = new Date().toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15);
    const name = `qradisyon-${stamp}-${reason.replace(/[^a-z_]/g, '')}.db`;
    const tmp = join(this.dir, `${name}.tmp`);
    await this.app.sqlite.backup(tmp);
    checkDatabase(tmp);
    renameSync(tmp, join(this.dir, name));
    const { copyTo: folder } = this.app.settings.get('backup');
    if (folder) {
      // İkinci kopya: USB bellek, ağ klasörü veya bulut eşitleme klasörü.
      mkdirSync(folder, { recursive: true });
      await copyFile(join(this.dir, name), join(folder, name));
      const files = join(this.app.config.dataDir, 'files');
      if (existsSync(files)) await cp(files, join(folder, 'files'), { recursive: true, force: false });
    }
    this.#prune();
    return this.list().find((f) => f.name === name) as BackupFile;
  }
  /** Son yedekler ve her aydan bir tane saklanır. */
  #prune(): void {
    const { keep: limit } = this.app.settings.get('backup');
    const seen = new Set<string>();
    this.list().forEach((f, i) => {
      const month = f.name.slice(10, 16);
      const keep = i < limit || !seen.has(month);
      seen.add(month);
      if (!keep) rmSync(join(this.dir, f.name));
    });
  }

  /** Geri yükleme açık veritabanına dokunmaz: dosya hazırlanır, yeniden başlatmada yerine geçer. */
  stage(source: string): void {
    checkDatabase(source);
    writeFileSync(join(this.app.config.dataDir, 'restore.txt'), source);
  }
  async checksum(name: string): Promise<string> {
    const h = createHash('sha256');
    for await (const chunk of createReadStream(this.path(name) as string)) h.update(chunk as Buffer);
    return h.digest('hex');
  }
}

export function checkDatabase(file: string): void {
  const db = new Database(file, { readonly: true, fileMustExist: true });
  try {
    if (db.pragma('quick_check', { simple: true }) !== 'ok') throw new Error('BACKUP_CORRUPT');
    if (!db.prepare("select 1 from sqlite_master where name = 'order_lines'").get()) throw new Error('BACKUP_FOREIGN');
  } finally {
    db.close();
  }
}
