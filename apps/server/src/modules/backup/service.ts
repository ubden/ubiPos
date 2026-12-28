import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream, existsSync, mkdirSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import type { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { createGunzip, createGzip } from 'node:zlib';
import { newId } from '@ubipos/core';
import type { BackupFileView, BackupTarget, BackupTargetView } from '@ubipos/contracts';
import { asc, eq } from 'drizzle-orm';
import { postgres } from '../../db/pg/open.ts';
import { type App, today } from '../../kernel/app.ts';
import { backupTargets } from './schema.ts';
import { openStore, type Store, targetError } from './targets.ts';

const NAME = /^ubipos-(\d{8}-\d{6})-([a-z_]+)\.db$/;
const REMOTE = /^ubipos-(\d{8}-\d{6})-([a-z_]+)\.db\.gz$/;
const FILE_KEY = /^files\/[A-Za-z0-9._-]+$/;
type Target = typeof backupTargets.$inferSelect;

/** Son `keep` yedek ve her aydan en yeni bir yedek saklanır; kalanlar döner. */
export function expired(names: readonly string[], keep: number): string[] {
  const seen = new Set<string>();
  return [...names].sort().reverse().filter((name, i) => {
    const month = name.split('-')[1]?.slice(0, 6) ?? '';
    const stays = i < keep || !seen.has(month);
    seen.add(month);
    return !stays;
  });
}

export class BackupService {
  readonly app: App;
  readonly dir: string;
  #timer: NodeJS.Timeout | null = null;
  #running: Promise<BackupFileView> | null = null;
  #syncing: Promise<void> | null = null;
  #soon: NodeJS.Timeout | null = null;
  /** Ulaşılamayan hedefin yeniden denenme zamanı; bekleme her denemede uzar. */
  #retry = new Map<string, { at: number; wait: number }>();
  lastError: string | null = null;
  constructor(app: App) {
    this.app = app;
    this.dir = join(app.config.dataDir, 'backups');
    mkdirSync(this.dir, { recursive: true });
  }
  start(): void {
    // Yarıda kapanan sunucudan kalan geçici dosyalar yer kaplamasın.
    for (const f of readdirSync(this.dir)) if (/\.tmp(-journal|-wal|-shm)?$/.test(f)) rmSync(join(this.dir, f), { force: true });
    this.#timer = setInterval(() => void this.#tick(), 10 * 60_000);
    this.#timer.unref();
    this.#soon = setTimeout(() => void this.#tick(), 30_000);
    this.#soon.unref();
  }
  async stop(): Promise<void> {
    if (this.#timer) clearInterval(this.#timer);
    if (this.#soon) clearTimeout(this.#soon);
    await this.#running?.catch(() => {});
    await this.#syncing;
  }
  async #tick(): Promise<void> {
    if (!this.app.settings.get('setupDone')) return;
    const last = this.list()[0];
    // İlk yedek beklemez; sonrakiler seçilen saatte alınır.
    const due = !last || (today(this.app, last.at) !== today(this.app) && new Date().getHours() >= this.app.settings.get('backup').hour);
    if (due) await this.run('daily').catch(() => {});
    else await this.sync();
  }
  soon(reason: string): void {
    if (this.#soon) clearTimeout(this.#soon);
    this.#soon = setTimeout(() => void this.run(reason).catch(() => {}), 500);
    this.#soon.unref();
  }

  list(): BackupFileView[] {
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
  run(reason: string): Promise<BackupFileView> {
    this.#running ??= this.#backup(reason).then((f) => {
      this.lastError = null;
      this.#retry.clear();
      void this.sync();
      return f;
    }, (e: Error) => {
      this.lastError = targetError(e);
      this.app.log.error(e, 'yedek alınamadı');
      this.#tell(this.lastError, '');
      throw e;
    }).finally(() => {
      this.#running = null;
      this.#changed();
    });
    return this.#running;
  }
  async #backup(reason: string): Promise<BackupFileView> {
    const name = `ubipos-${stamp()}-${reason.replace(/[^a-z_]/g, '')}.db`;
    const tmp = join(this.dir, `${name}.tmp`);
    rmSync(tmp, { force: true });
    try {
      const pg = postgres(this.app.sqlite);
      if (pg) await snapshot(['--postgres', join(this.app.config.resourceDir, 'migrations'), tmp], { UBIPOS_SNAPSHOT_URL: pg.url });
      else await snapshot([this.app.sqlite.name, tmp]);
    } catch (e) {
      rmSync(tmp, { force: true });
      throw e;
    }
    renameSync(tmp, join(this.dir, name));
    for (const old of expired(this.list().map((f) => f.name), this.app.settings.get('backup').keep)) rmSync(join(this.dir, old));
    return this.list().find((f) => f.name === name) as BackupFileView;
  }
  #tell(_error: string, target: string): void {
    this.app.rules.happened('backup_failed', { vars: { reason: target } });
  }
  #changed(): void {
    this.app.bus.publish([{ topic: 'settings', id: 'backup' }]);
  }

  // --- Uzak kopyalar
  targets(): BackupTargetView[] {
    return this.#rows().map(({ secret, createdAt: _, ...t }) => ({ ...t, hasSecret: !!secret }) as BackupTargetView);
  }
  #rows = (): Target[] => this.app.db.select().from(backupTargets).orderBy(asc(backupTargets.createdAt)).all();
  #open(t: Pick<Target, 'kind' | 'config' | 'secret'>): Promise<Store> {
    const secret = t.secret ? this.app.secrets.open(t.secret) : '';
    // Yedek başka bilgisayara geri yüklendiyse parola okunamaz.
    if (secret === null) return Promise.reject(new Error('SECRET_LOST'));
    return openStore(t, secret);
  }
  /** Henüz gönderilmemiş son yedeği bütün hedeflere kopyalar. */
  sync(force?: string): Promise<void> {
    this.#syncing ??= this.#sync(force).catch((e) => this.app.log.warn(e, 'uzak yedek hazırlanamadı')).finally(() => {
      this.#syncing = null;
    });
    return this.#syncing;
  }
  async #sync(force?: string): Promise<void> {
    const latest = this.list()[0];
    const due = this.#rows().filter((t) => latest && t.active && t.lastFile !== `${latest.name}.gz` && (t.id === force || (this.#retry.get(t.id)?.at ?? 0) <= Date.now()));
    if (!latest || !due.length) return;
    const packed = join(this.dir, `${latest.name}.gz.tmp`);
    try {
      await pipeline(createReadStream(join(this.dir, latest.name)), createGzip({ level: 6 }), createWriteStream(packed));
      // Hedefler birbirini beklemesin: kapalı NAS buluta gidişi geciktirmez.
      await Promise.all(due.map((t) => this.#send(t, latest.name, packed)));
    } finally {
      rmSync(packed, { force: true });
      this.#changed();
    }
  }
  async #send(t: Target, name: string, packed: string): Promise<void> {
    const set = (v: Partial<Target>) => this.app.sqlite.open && this.app.db.update(backupTargets).set(v).where(eq(backupTargets.id, t.id)).run();
    try {
      const store = await this.#open(t);
      try {
        await store.put(`${name}.gz`, packed);
        await this.#sendImages(store);
        const remote = (await store.list('ubipos-')).map((f) => f.key).filter((k) => REMOTE.test(k));
        for (const old of expired(remote, t.keep)) await store.remove(old);
      } finally {
        await store.close();
      }
      this.#retry.delete(t.id);
      set({ lastOkAt: Date.now(), lastFile: `${name}.gz`, error: null, errorAt: null });
    } catch (e) {
      const wait = Math.min((this.#retry.get(t.id)?.wait ?? 5 * 60_000) * 2, 3 * 3_600_000);
      this.#retry.set(t.id, { at: Date.now() + wait, wait });
      this.app.log.warn(e, `uzak yedek gönderilemedi: ${t.name}`);
      set({ error: targetError(e), errorAt: Date.now() });
      if (!t.error) this.#tell(targetError(e), t.name);
    }
  }
  /** Ürün görselleri değişmez dosyalardır; yalnız hedefte olmayanlar gönderilir. */
  async #sendImages(store: Store): Promise<void> {
    const dir = join(this.app.config.dataDir, 'files');
    const own = existsSync(dir) ? readdirSync(dir).filter((n) => FILE_KEY.test(`files/${n}`)) : [];
    if (!own.length) return;
    const there = new Set((await store.list('files/')).map((f) => f.key));
    for (const n of own) if (!there.has(`files/${n}`)) await store.put(`files/${n}`, join(dir, n));
  }

  /** Kaydetmeden önce dener: küçük bir dosya yazar, listeler, siler. */
  async test(t: Pick<BackupTarget, 'kind' | 'config'>, secret: string): Promise<void> {
    const probe = join(this.dir, `deneme-${process.pid}-${Date.now()}.tmp`);
    writeFileSync(probe, 'ubiPos');
    try {
      const store = await this.#open({ ...t, secret });
      try {
        await store.put('ubipos-deneme.txt', probe);
        if (!(await store.list('ubipos-deneme')).some((f) => f.key === 'ubipos-deneme.txt' && f.size === statSync(probe).size)) throw new Error('COPY_INCOMPLETE');
        await store.remove('ubipos-deneme.txt');
      } finally {
        await store.close();
      }
    } finally {
      rmSync(probe, { force: true });
    }
  }
  async remoteFiles(id: string): Promise<BackupFileView[]> {
    return this.#with(id, async (store) => (await store.list('ubipos-')).flatMap((f) => {
      const m = REMOTE.exec(f.key);
      return m ? [{ name: f.key, size: f.size, at: f.at, reason: m[2] as string }] : [];
    }).sort((a, b) => b.name.localeCompare(a.name)));
  }
  /** Uzaktaki yedeği indirir, açar ve denetler; eksik görselleri de getirir. */
  async fetch(id: string, name: string): Promise<string> {
    if (!REMOTE.test(name)) throw new Error('BACKUP_FOREIGN');
    return this.#with(id, async (store) => {
      // Ad, o sırada gönderilen yedeğin geçici dosyasıyla çakışmamalı.
      const packed = join(this.dir, `indirilen-${newId()}.tmp`);
      try {
        await store.get(name, packed);
        const local = await this.receive(createReadStream(packed), name);
        const dir = join(this.app.config.dataDir, 'files');
        mkdirSync(dir, { recursive: true });
        for (const f of await store.list('files/')) if (FILE_KEY.test(f.key) && !existsSync(join(dir, basename(f.key)))) await store.get(f.key, join(dir, basename(f.key)));
        return local;
      } finally {
        rmSync(packed, { force: true });
      }
    });
  }
  async #with<T>(id: string, fn: (s: Store) => Promise<T>): Promise<T> {
    const t = this.app.db.select().from(backupTargets).where(eq(backupTargets.id, id)).get();
    if (!t) throw new Error('TARGET_MISSING');
    const store = await this.#open(t);
    try {
      return await fn(store);
    } finally {
      await store.close();
    }
  }

  /** Dışarıdan gelen yedek (.db veya .db.gz) denetlenip yedek klasörüne alınır. */
  async receive(source: Readable, original: string): Promise<string> {
    const tmp = join(this.dir, `gelen-${Date.now()}.tmp`);
    try {
      await (/\.gz$/i.test(original) ? pipeline(source, createGunzip(), createWriteStream(tmp)) : pipeline(source, createWriteStream(tmp)));
      await snapshot(['--check', tmp]);
      const keep = original.replace(/\.gz$/i, '');
      const name = NAME.test(keep) && !existsSync(join(this.dir, keep)) ? keep : `ubipos-${stamp()}-imported.db`;
      renameSync(tmp, join(this.dir, name));
      return name;
    } catch (e) {
      rmSync(tmp, { force: true });
      throw e;
    }
  }
  /** Geri yükleme açık veritabanına dokunmaz: dosya hazırlanır, yeniden başlatmada yerine geçer. */
  async stage(source: string): Promise<void> {
    await snapshot(['--check', source]);
    writeFileSync(join(this.app.config.dataDir, 'restore.txt'), source);
  }
  async checksum(name: string): Promise<string> {
    const h = createHash('sha256');
    for await (const chunk of createReadStream(this.path(name) as string)) h.update(chunk as Buffer);
    return h.digest('hex');
  }
}
const stamp = () => new Date().toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15);

/** Yedek alma ve denetim ayrı süreçtedir; ana süreç satışa bakar. */
function snapshot(args: string[], env: Record<string, string> = {}): Promise<void> {
  const here = import.meta.dirname;
  const bundled = join(here, 'snapshot.js');
  return new Promise((resolve, reject) => {
    execFile(process.execPath, [existsSync(bundled) ? bundled : join(here, 'snapshot.ts'), ...args], { windowsHide: true, env: { ...process.env, ...env } }, (e, _out, err) => (e ? reject(new Error(err.trim().split('\n')[0] || 'BACKUP_FAILED')) : resolve()));
  });
}
