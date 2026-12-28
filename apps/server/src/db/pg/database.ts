import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { MessageChannel, type MessagePort, receiveMessageOnPort, Worker } from 'node:worker_threads';
import { AppError } from '../../kernel/errors.ts';
import type { Answer, Ask, Setup } from './connection-worker.ts';
import { statements, translate, type Translated } from './translate.ts';

/** PostgreSQL'in bildirdiği hata; `code` SQLSTATE'tir. */
export class PgError extends Error {
  readonly code: string;
  readonly detail: string | undefined;
  constructor(message: string, code: string, detail?: string) {
    super(message);
    this.code = code;
    this.detail = detail;
  }
}
export interface PgOptions {
  /** Aynı veritabanını iki ubiPos'un kullanmasını önler. */
  lock?: boolean;
  /** Bütün işlemler tek andaki kaydı görür ve hiçbir şey yazamaz (raporlar, yedek). */
  readOnly?: boolean;
  /** İlk bağlantıda veritabanının açılması bu kadar beklenir. */
  patience?: number;
}
type Row = Record<string, unknown>;
interface Prepared extends Translated { sql: string; uses: number; name: string }

/** Bir seferde sunucudan alınan satır; büyük dökümler belleğe toplanmaz. */
const FETCH = 2000;
/** Bu kadar farklı sorgu hazır tutulur. */
const KEEP = 1500;
export const isPostgresUrl = (s: string): boolean => /^postgres(ql)?:\/\//.test(s);

/**
 * better-sqlite3'ün programın kullandığı bölümünü PostgreSQL üzerinde sunar; Drizzle ve elle yazılmış sorgular farkı bilmez.
 * Çağrılar eşzamanlıdır: soru iş parçacığına bırakılır, yanıt gelene dek ana parçacık durur. Böylece bir komut baştan sona bölünmeden çalışır.
 */
export class PgDatabase {
  readonly url: string;
  readonly memory = false;
  readonly readonly: boolean;
  open = true;
  inTransaction = false;
  readonly #worker: Worker;
  readonly #port: MessagePort;
  readonly #signal = new Int32Array(new SharedArrayBuffer(4));
  readonly #cache = new Map<string, Prepared>();
  #names = 0;
  #seq = 0;
  #patience: number | undefined;

  constructor(url: string, o: PgOptions = {}) {
    this.url = url;
    this.readonly = !!o.readOnly;
    this.#patience = o.patience ?? 60_000;
    const { port1, port2 } = new MessageChannel();
    this.#port = port1;
    const bundled = join(import.meta.dirname, 'connection-worker.js');
    const setup: Setup = { url, port: port2, signal: this.#signal, lock: !!o.lock, readOnly: !!o.readOnly };
    this.#worker = new Worker(existsSync(bundled) ? bundled : join(import.meta.dirname, 'connection-worker.ts'), { workerData: setup, transferList: [port2] });
    this.#worker.unref();
    this.#port.unref();
  }
  /** Adresin parolasız hâli; kayıtlara ve ekrana yalnız bu yazılır. */
  get name(): string {
    const u = new URL(this.url);
    return `${u.hostname || 'localhost'}${u.port ? `:${u.port}` : ''}${u.pathname}`;
  }

  #send(q: Omit<Ask, 'id'>, wait: boolean): number {
    if (!this.open) throw new Error('Veritabanı kapalı.');
    const id = wait ? ++this.#seq : 0;
    this.#port.postMessage({ ...q, id, inside: this.inTransaction, ...(this.#patience ? { patience: this.#patience } : {}) } satisfies Ask);
    return id;
  }
  /** Yanıt beklemez: `begin` ve `savepoint` tek başına yola çıkar, hatası sıradaki sorguda görünür. */
  #cast(text: string): void {
    this.#send({ text }, false);
  }
  ask(q: Omit<Ask, 'id'>): Answer {
    const id = this.#send(q, true);
    this.#patience = undefined;
    for (;;) {
      const seen = Atomics.load(this.#signal, 0);
      const m = receiveMessageOnPort(this.#port)?.message as Answer | undefined;
      if (!m) {
        Atomics.wait(this.#signal, 0, seen);
        continue;
      }
      if (m.id !== id) continue;
      this.inTransaction = m.busy;
      if (!m.error) return m;
      if (m.error.code === 'DATABASE_DOWN') throw Object.assign(new AppError('DATABASE_DOWN', 503), { cause: new Error(m.error.message) });
      throw new PgError(m.error.message, m.error.code, m.error.detail);
    }
  }
  prepared(sql: string): Prepared {
    let p = this.#cache.get(sql);
    if (!p) {
      p = { ...translate(sql), sql, uses: 0, name: '' };
      if (this.#cache.size >= KEEP) this.#cache.delete(this.#cache.keys().next().value as string);
      this.#cache.set(sql, p);
    }
    // Bir kez çalışan sorgu (uzunluğu değişen listeler) sunucuda yer tutmaz.
    if (++p.uses === 2 && this.#names < KEEP) p.name = `u${++this.#names}`;
    return p;
  }
  prepare(sql: string): PgStatement {
    return new PgStatement(this, sql);
  }
  exec(sql: string): this {
    for (const s of statements(sql)) {
      const { text } = translate(s);
      if (text) this.ask({ text });
    }
    return this;
  }
  /** Çevrilmeden, olduğu gibi. */
  raw(text: string, values: unknown[] = []): Answer {
    return this.ask({ text, values: values.map(bind) });
  }
  pragma(text: string): unknown {
    // Kaybı zararsız kayıtlar diske beklemeden yazılır; diğer ayarların PostgreSQL'de karşılığı gerekmez.
    const m = /^synchronous\s*=\s*(\w+)/i.exec(text);
    if (m) this.#cast(`set synchronous_commit = ${m[1]?.toUpperCase() === 'FULL' ? 'on' : 'off'}`);
    return undefined;
  }
  transaction<A extends unknown[], T>(fn: (...args: A) => T): ((...args: A) => T) & Record<'default' | 'deferred' | 'immediate' | 'exclusive', (...args: A) => T> {
    const run = (...args: A): T => {
      const nested = this.inTransaction;
      this.#cast(nested ? 'savepoint ubipos' : 'begin');
      this.inTransaction = true;
      try {
        const out = fn(...args);
        if (out && typeof (out as { then?: unknown }).then === 'function') throw new TypeError('İşlem söz (promise) döndüremez.');
        if (nested) this.#cast('release savepoint ubipos');
        else this.ask({ text: 'commit' });
        return out;
      } catch (e) {
        if (this.inTransaction) {
          if (nested) {
            this.#cast('rollback to savepoint ubipos');
            this.#cast('release savepoint ubipos');
          } else {
            try {
              this.ask({ text: 'rollback' });
            } catch {
              // Bağlantı koptuysa işlem zaten geri alınmıştır; asıl hata bildirilir.
              this.inTransaction = false;
            }
          }
        }
        throw e;
      }
    };
    return Object.assign(run, { default: run, deferred: run, immediate: run, exclusive: run });
  }
  close(): this {
    if (!this.open) return this;
    this.open = false;
    const seen = Atomics.load(this.#signal, 0);
    this.#port.postMessage('close');
    Atomics.wait(this.#signal, 0, seen, 3000);
    this.#port.close();
    void this.#worker.terminate();
    return this;
  }
}

/** PostgreSQL metinde sıfır karakterini tutamaz. */
function bind(v: unknown): unknown {
  if (typeof v === 'string') return v.includes('\0') ? v.replaceAll('\0', '') : v;
  if (typeof v === 'number' || typeof v === 'bigint') return String(v);
  if (v === undefined || v === null) return null;
  if (v instanceof Uint8Array) return v;
  throw new TypeError(`Bu değer veritabanına yazılamaz: ${typeof v}`);
}

export class PgStatement {
  readonly #db: PgDatabase;
  readonly #sql: string;
  #raw = false;
  #pluck = false;
  constructor(db: PgDatabase, sql: string) {
    this.#db = db;
    this.#sql = sql;
  }
  get source(): string {
    return this.#sql;
  }
  raw(on = true): this {
    this.#raw = on;
    return this;
  }
  pluck(on = true): this {
    this.#pluck = on;
    return this;
  }
  #values(p: Prepared, args: unknown[]): unknown[] {
    const flat = args.length === 1 && Array.isArray(args[0]) ? (args[0] as unknown[]) : args;
    const named = args.find((a) => a && typeof a === 'object' && !Array.isArray(a) && !(a instanceof Uint8Array)) as Row | undefined;
    return p.params.map((k) => bind(typeof k === 'number' ? flat[k] : named?.[k]));
  }
  #shape({ rows = [], fields = [] }: Answer): unknown[] {
    if (this.#pluck) return rows.map((r) => r[0]);
    if (this.#raw) return rows;
    return rows.map((r) => {
      const o: Row = {};
      for (let i = 0; i < fields.length; i++) o[fields[i] as string] = r[i];
      return o;
    });
  }
  #ask(args: unknown[], first: boolean): Answer {
    const p = this.#db.prepared(this.#sql);
    if (!p.text) return { id: 0, busy: false };
    return this.#db.ask({ text: first ? p.first : p.text, values: this.#values(p, args), name: p.name && (first && p.first !== p.text ? `${p.name}a` : p.name) });
  }
  all(...args: unknown[]): unknown[] {
    return this.#shape(this.#ask(args, false));
  }
  get(...args: unknown[]): unknown {
    return this.#shape(this.#ask(args, true))[0];
  }
  run(...args: unknown[]): { changes: number; lastInsertRowid: number } {
    return { changes: this.#ask(args, false).count ?? 0, lastInsertRowid: 0 };
  }
  *iterate(...args: unknown[]): IterableIterator<unknown> {
    if (!this.#db.inTransaction) return yield* this.all(...args);
    const p = this.#db.prepared(this.#sql);
    const cursor = `c${Math.random().toString(36).slice(2)}`;
    this.#db.ask({ text: `declare ${cursor} no scroll cursor for ${p.text}`, values: this.#values(p, args) });
    try {
      for (;;) {
        const part = this.#db.ask({ text: `fetch ${FETCH} from ${cursor}` });
        yield* this.#shape(part);
        if ((part.rows?.length ?? 0) < FETCH) return;
      }
    } finally {
      if (this.#db.open && this.#db.inTransaction) this.#db.ask({ text: `close ${cursor}` });
    }
  }
}
