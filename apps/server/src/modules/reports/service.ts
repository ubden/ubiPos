import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { Worker } from 'node:worker_threads';
import { daysBetween } from '@ubipos/contracts';
import { postgres } from '../../db/pg/open.ts';
import type { App } from '../../kernel/app.ts';
import { AppError } from '../../kernel/errors.ts';
import type { Job, WorkerReply, WorkerSetup } from './reports-worker.ts';

/** Bundan uzun süren iş takılmıştır; iş parçacığı kapatılır, sonraki istek yenisini açar. */
const STUCK_MS = 3 * 60_000;
const IDLE_MS = 5 * 60_000;
/** Uzun dönemin sonucu, arada satış olsa da bu süre boyunca yeniden hesaplanmaz. */
const LONG_FRESH_MS = 30_000;
const CACHE = 40;
const QUEUE = 24;
type Reply = Pick<WorkerReply, 'json' | 'data'>;
interface Waiting { id: number; job: Job; resolve: (r: Reply) => void; reject: (e: Error) => void; wanted: number }

/** Rapor işleri tek iş parçacığında sırayla çalışır: aynı anda en çok bir ağır sorgu, satış sunucusu beklemez. */
export class ReportService {
  readonly #app: App;
  #worker: Worker | null = null;
  #idle: NodeJS.Timeout | null = null;
  #stuck: NodeJS.Timeout | undefined;
  #queue: Waiting[] = [];
  #active: Waiting | null = null;
  #seq = 0;
  /** Veri her değiştiğinde artar; önbellekteki sonuç aynı sürümdeyse hâlâ doğrudur. */
  #version = 0;
  #cache = new Map<string, { version: number; at: number; json: string }>();
  #flying = new Map<string, { version: number; done: Promise<string>; item: Waiting }>();
  constructor(app: App) {
    this.#app = app;
    app.bus.on(() => {
      this.#version += 1;
    });
  }

  async view(request: Extract<Job, { kind: 'view' }>['request'], gone?: AbortSignal): Promise<string> {
    const long = daysBetween(request.range.from, request.range.to) > 7;
    const open = request.range.to === request.today;
    // `now` yalnız bugünle karşılaştırmada kullanılır; anahtar dakikaya yuvarlanır ki ekranlar aynı sonucu paylaşsın.
    const key = JSON.stringify({ ...request, now: open && !long ? Math.floor(request.now / 60_000) : 0 });
    const hit = this.#cache.get(key);
    const young = !!hit && Date.now() - hit.at < LONG_FRESH_MS;
    if (hit && (long && open ? young : hit.version === this.#version || (long && young))) return hit.json;
    const flying = this.#flying.get(key);
    if (flying && (flying.version === this.#version || long)) return this.#join(flying.item, flying.done, gone);
    const version = this.#version;
    const { item, done } = this.#push({ kind: 'view', request });
    const json = done.then((r) => {
      const out = r.json as string;
      this.#cache.delete(key);
      this.#cache.set(key, { version, at: Date.now(), json: out });
      if (this.#cache.size > CACHE) this.#cache.delete(this.#cache.keys().next().value as string);
      return out;
    }).finally(() => {
      if (this.#flying.get(key)?.item === item) this.#flying.delete(key);
    });
    this.#flying.set(key, { version, done: json, item });
    return this.#join(item, json, gone, false);
  }
  async file(job: Exclude<Job, { kind: 'view' }>, gone?: AbortSignal): Promise<Buffer> {
    const { item, done } = this.#push(job);
    const { data } = await this.#join(item, done, gone, false);
    return Buffer.from((data as Uint8Array).buffer, (data as Uint8Array).byteOffset, (data as Uint8Array).byteLength);
  }
  /** İsteyen herkes vazgeçtiyse sıradaki iş hiç başlamaz: rapordan rapora geçen kullanıcı kuyruğu doldurmaz. */
  #join<T>(item: Waiting, done: Promise<T>, gone?: AbortSignal, count = true): Promise<T> {
    if (count) item.wanted += 1;
    gone?.addEventListener('abort', () => {
      item.wanted -= 1;
      const at = this.#queue.indexOf(item);
      if (item.wanted > 0 || at < 0) return;
      this.#queue.splice(at, 1);
      item.reject(new AppError('REPORT_FAILED', 503));
    }, { once: true });
    return done;
  }

  #push(job: Job): { item: Waiting; done: Promise<Reply> } {
    if (this.#queue.length >= QUEUE) throw new AppError('REPORT_BUSY', 503);
    let item!: Waiting;
    const done = new Promise<Reply>((resolve, reject) => {
      item = { id: ++this.#seq, job, resolve, reject, wanted: 1 };
    });
    this.#queue.push(item);
    this.#next();
    return { item, done };
  }
  #next(): void {
    if (this.#active) return;
    if (this.#idle) clearTimeout(this.#idle);
    this.#idle = null;
    const item = this.#queue.shift();
    if (!item) {
      this.#idle = setTimeout(() => void this.stop(), IDLE_MS);
      this.#idle.unref();
      return;
    }
    this.#active = item;
    const w = this.#thread();
    this.#stuck = setTimeout(() => void w.terminate(), STUCK_MS);
    this.#stuck.unref();
    w.postMessage({ id: item.id, job: item.job });
  }
  #thread(): Worker {
    if (this.#worker) return this.#worker;
    const { resourceDir } = this.#app.config;
    const bundled = join(import.meta.dirname, 'reports-worker.js');
    const locales = join(resourceDir, 'locales');
    const workerData: WorkerSetup = { file: postgres(this.#app.sqlite)?.url ?? this.#app.sqlite.name, resourceDir, locales: existsSync(locales) ? locales : join(resourceDir, '../../packages/i18n/locales') };
    const w = new Worker(existsSync(bundled) ? bundled : join(import.meta.dirname, 'reports-worker.ts'), { workerData });
    // Rapor sürerken bile sunucu kapanabilir.
    w.unref();
    w.on('message', (r: WorkerReply) => {
      const item = this.#active;
      if (item?.id !== r.id) return;
      clearTimeout(this.#stuck);
      this.#active = null;
      if (r.error) item.reject(new AppError(r.error, r.error === 'REPORT_TOO_LARGE' ? 400 : 500));
      else item.resolve(r);
      this.#next();
    });
    w.on('error', (e) => {
      process.stderr.write(`rapor iş parçacığı: ${e.stack ?? e}\n`);
    });
    w.on('exit', () => {
      if (this.#worker !== w) return;
      clearTimeout(this.#stuck);
      this.#worker = null;
      const item = this.#active;
      this.#active = null;
      item?.reject(new AppError('REPORT_FAILED', 500));
      this.#next();
    });
    this.#worker = w;
    return w;
  }
  async stop(): Promise<void> {
    if (this.#idle) clearTimeout(this.#idle);
    this.#idle = null;
    clearTimeout(this.#stuck);
    for (const x of [...this.#queue.splice(0), ...(this.#active ? [this.#active] : [])]) x.reject(new AppError('REPORT_FAILED', 503));
    this.#active = null;
    const w = this.#worker;
    this.#worker = null;
    await w?.terminate();
  }
}
