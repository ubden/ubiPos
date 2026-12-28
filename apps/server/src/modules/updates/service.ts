import { execFile } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { promisify } from 'node:util';
import type { UpdateView, UpdateWay } from '@ubipos/contracts';
import { eq, sql } from 'drizzle-orm';
import { type App, Ctx } from '../../kernel/app.ts';
import { AppError } from '../../kernel/errors.ts';
import { orders } from '../orders/schema.ts';
import { assetFor, latestRelease, newer, type Source, sourceOf } from './release.ts';

const HOUR = 3_600_000;
/** Otomatik güncelleme için kimsenin satış yapmadığı süre. */
const QUIET = 30 * 60_000;
/** Bu sürede yeni sürümle açılmayan güncelleme olmamış sayılır. */
const PATIENCE = 15 * 60_000;
const SALES = new Set(['orders', 'kitchen', 'billing', 'cash', 'delivery']);

/** Paketin yanındaki kanal bilgisi: hangi yolla kurulduğunu söyler. Kaynak kodundan çalışırken yoktur. */
function wayOf(home: string): UpdateWay {
  // Kurulum programı, güncelleyiciyi de kurduğunu hizmetin ortamına yazar.
  if (process.env.UBIPOS_UPDATER) return 'self';
  if (!existsSync(join(home, 'migrations')) || !existsSync(join(home, 'server.js'))) return 'source';
  return (JSON.parse(readFileSync(join(home, 'package.json'), 'utf8')) as { channel?: UpdateWay }).channel ?? 'package';
}

/** GitHub'daki sürümlere bakar, yenisini haber verir ve kimse çalışmıyorken kurdurur. İnternet yoksa sessizce bekler. */
export class UpdateService {
  readonly #app: App;
  readonly #source: Source;
  readonly way: UpdateWay;
  #timers: NodeJS.Timeout[] = [];
  #off: (() => void) | undefined;
  #lastSale = Date.now();
  #error: UpdateView['error'] = null;
  #busy = false;
  constructor(app: App) {
    this.#app = app;
    this.#source = sourceOf(app.config.resourceDir);
    this.way = wayOf(app.config.resourceDir);
  }

  start(): void {
    this.#arrived();
    this.#off = this.#app.bus.on((events) => {
      if (events.some((e) => SALES.has(e.topic))) this.#lastSale = Date.now();
    });
    // Aynı anda açılan bütün kurulumlar GitHub'a aynı dakikada sormasın.
    this.#timers = [setTimeout(() => void this.#tick(), 60_000 + Math.random() * 240_000), setInterval(() => void this.#tick(), 10 * 60_000)];
    for (const t of this.#timers) t.unref();
  }
  stop(): void {
    this.#off?.();
    for (const t of this.#timers) clearTimeout(t);
  }

  /** Sürüm değişikliği denetim kaydına geçer; Almanya'da hangi gün hangi sürümün çalıştığı belgelenmelidir. */
  #arrived(): void {
    const { settings, config } = this.#app;
    const state = settings.get('updateState');
    if (state.version === config.version) {
      if (state.startedAt) this.#error = 'failed';
      settings.set('updateState', { ...state, startedAt: null });
      return;
    }
    settings.set('updateState', { ...state, version: config.version, startedAt: null, tried: null });
    if (state.version && settings.get('setupDone')) {
      const ctx = new Ctx(this.#app);
      ctx.run(() => ctx.audit('system.update', 'system', null, { from: state.version, to: config.version }));
    }
  }

  async #tick(): Promise<void> {
    const { check, auto } = this.#app.settings.get('updates');
    const state = this.#app.settings.get('updateState');
    if (this.#busy) {
      if (state.startedAt && Date.now() - state.startedAt > PATIENCE) this.#failed();
      return;
    }
    if (!check) return;
    if (Date.now() - (state.checkedAt ?? 0) > 12 * HOUR) await this.check().catch(() => {});
    if (auto && this.way === 'self' && this.#release() && this.#quiet() && Date.now() - (state.tried ?? 0) > 24 * HOUR) await this.install().catch(() => {});
  }
  #quiet(): boolean {
    if (Date.now() - this.#lastSale < QUIET) return false;
    return this.#app.db.select({ n: sql<number>`count(*)` }).from(orders).where(eq(orders.status, 'open')).get()?.n === 0;
  }
  #release() {
    const { release } = this.#app.settings.get('updateState');
    return release && newer(release.version, this.#app.config.version) ? release : null;
  }

  async check(): Promise<UpdateView> {
    try {
      const found = await latestRelease(this.#source);
      // Dosyası henüz yüklenmemiş sürüm, hazır olunca görünür.
      const ready = found && (this.way !== 'self' || assetFor(found)) ? { version: found.version, notes: found.notes, url: found.url, publishedAt: found.publishedAt } : null;
      this.#app.settings.set('updateState', { ...this.#app.settings.get('updateState'), release: ready, checkedAt: Date.now() });
      this.#error = null;
    } catch (e) {
      this.#error = 'offline';
      this.#app.log.info({ reason: (e as Error).message }, 'sürüm denetlenemedi');
    }
    this.#changed();
    return this.view();
  }

  /** Önce yedek alınır, sonra yönetici yetkili güncelleyici başlatılır. Sunucuyu o kapatıp yeni sürümle açar. */
  async install(): Promise<void> {
    if (this.way !== 'self') throw new AppError('UPDATE_BY_HAND', 409);
    if (!this.#release()) throw new AppError('UPDATE_NONE', 409);
    if (this.#busy) return;
    this.#busy = true;
    this.#error = null;
    this.#changed();
    const { settings } = this.#app;
    try {
      settings.set('updateState', { ...settings.get('updateState'), tried: Date.now() });
      await this.#app.backup.run('update');
      settings.set('updateState', { ...settings.get('updateState'), startedAt: Date.now() });
      if (process.platform === 'win32') await promisify(execFile)(join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'sc.exe'), ['start', 'ubiPosUpdate'], { windowsHide: true });
      else writeFileSync(join(this.#app.config.dataDir, 'update-request'), String(Date.now()));
    } catch (e) {
      this.#app.log.error(e, 'güncelleme başlatılamadı');
      this.#failed();
      throw new AppError('UPDATE_FAILED', 500);
    }
  }
  #failed(): void {
    this.#busy = false;
    this.#error = 'failed';
    this.#app.settings.set('updateState', { ...this.#app.settings.get('updateState'), startedAt: null });
    this.#changed();
  }
  #changed(): void {
    this.#app.bus.publish([{ topic: 'settings', id: 'updates' }]);
  }
  view(): UpdateView {
    return { version: this.#app.config.version, way: this.way, release: this.#release(), checkedAt: this.#app.settings.get('updateState').checkedAt, error: this.#error, busy: this.#busy, ...this.#app.settings.get('updates') };
  }
}
