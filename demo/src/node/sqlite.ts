/** better-sqlite3'ün programın kullandığı bölümü, WebAssembly SQLite üzerinde. Veritabanı sekmenin belleğindedir. */
import start, { type Database as Raw, type PreparedStatement, type Sqlite3Static } from '@sqlite.org/sqlite-wasm';
import { Buffer } from './buffer.ts';
import { takeFile } from './fs.ts';

type Value = string | number | bigint | null | Uint8Array;
type Args = (Value | Value[] | Record<string, Value>)[];
let lite: Sqlite3Static;
export async function loadSqlite(): Promise<void> {
  lite ??= await start();
}

export class SqliteError extends Error {
  readonly code: string;
  constructor(message: string, code: string) {
    super(message);
    this.code = code;
  }
}
const wrong = (e: unknown): Error => {
  const rc = (e as { resultCode?: number }).resultCode;
  return rc === undefined ? (e as Error) : new SqliteError((e as Error).message, lite.capi.sqlite3_js_rc_str(rc) ?? 'SQLITE_ERROR');
};

/** Hazır sorgular metinleriyle saklanır: program her sorguyu yeniden hazırlar, WebAssembly'de çöp toplanmaz. */
const KEEP = 400;
class Handle {
  readonly db: Raw;
  users = 0;
  #idle = new Map<string, PreparedStatement>();
  constructor(file: string) {
    this.db = new lite.oo1.DB(':memory:');
    const saved = takeFile(file);
    if (saved?.length) {
      const p = lite.wasm.allocFromTypedArray(saved);
      const { SQLITE_DESERIALIZE_FREEONCLOSE: free, SQLITE_DESERIALIZE_RESIZEABLE: grow } = lite.capi;
      this.db.checkRc(lite.capi.sqlite3_deserialize(this.db.pointer as number, 'main', p, saved.length, saved.length, free | grow));
    }
    lite.capi.sqlite3_extended_result_codes(this.db.pointer as number, 1);
  }
  take(sql: string): PreparedStatement {
    const s = this.#idle.get(sql);
    if (s) {
      this.#idle.delete(sql);
      return s;
    }
    try {
      return this.db.prepare(sql);
    } catch (e) {
      throw wrong(e);
    }
  }
  give(sql: string, s: PreparedStatement): void {
    s.reset(true);
    if (this.#idle.has(sql)) return void s.finalize();
    this.#idle.set(sql, s);
    if (this.#idle.size <= KEEP) return;
    const [old, first] = this.#idle.entries().next().value as [string, PreparedStatement];
    this.#idle.delete(old);
    first.finalize();
  }
  close(): void {
    for (const s of this.#idle.values()) s.finalize();
    this.#idle.clear();
    this.db.close();
  }
}

function bind(s: PreparedStatement, args: Args): void {
  const one = (i: number, v: Value | undefined) => {
    // better-sqlite3 her sayıyı ondalık türde bağlar; bölme ve karşılaştırmalar aynı sonucu versin.
    if (typeof v === 'number') lite.capi.sqlite3_bind_double(s.pointer as number, i, v);
    else if (v === undefined || typeof v === 'boolean') throw new TypeError('SQLite3 can only bind numbers, strings, bigints, buffers, and null');
    else s.bind(i, v instanceof Uint8Array ? new Uint8Array(v) : v);
  };
  let at = 0;
  for (const a of args) {
    if (Array.isArray(a)) for (const v of a) one(++at, v);
    else if (a !== null && typeof a === 'object' && !(a instanceof Uint8Array)) {
      for (const [k, v] of Object.entries(a)) {
        const i = ['@', ':', '$'].map((p) => s.getParamIndex(p + k)).find((x) => x);
        if (i) one(i, v);
      }
    } else one(++at, a as Value);
  }
}
class Statement {
  readonly #h: Handle;
  readonly source: string;
  #raw = false;
  #pluck = false;
  constructor(h: Handle, sql: string) {
    this.#h = h;
    this.source = sql;
    h.give(sql, h.take(sql));
  }
  raw(on = true): this {
    this.#raw = on;
    return this;
  }
  pluck(on = true): this {
    this.#pluck = on;
    return this;
  }
  #row(s: PreparedStatement, names: string[]): unknown {
    const v = s.get([]) as unknown[];
    for (const [i, x] of v.entries()) if (x instanceof Uint8Array) v[i] = Buffer.from(x);
    return this.#pluck ? v[0] : this.#raw ? v : Object.fromEntries(names.map((n, i) => [n, v[i]]));
  }
  *iterate(...args: Args): Generator<unknown> {
    const s = this.#h.take(this.source);
    try {
      bind(s, args);
      const names = s.columnCount ? s.getColumnNames([]) : [];
      while (s.step()) yield this.#row(s, names);
    } catch (e) {
      throw wrong(e);
    } finally {
      this.#h.give(this.source, s);
    }
  }
  all(...args: Args): unknown[] {
    return [...this.iterate(...args)];
  }
  get(...args: Args): unknown {
    for (const row of this.iterate(...args)) return row;
    return undefined;
  }
  run(...args: Args): { changes: number; lastInsertRowid: number } {
    const { db } = this.#h;
    const before = Number(db.changes(true));
    for (const _ of this.iterate(...args));
    return { changes: Number(db.changes(true)) === before ? 0 : Number(db.changes()), lastInsertRowid: Number(lite.capi.sqlite3_last_insert_rowid(db.pointer as number)) };
  }
}

const open = new Map<string, Handle>();
/** Aynı dosyayı ikinci kez açan (raporlar) aynı veritabanını görür. */
export default class Database {
  readonly name: string;
  readonly memory = true;
  open = true;
  readonly #h: Handle;
  constructor(file: string) {
    this.name = file;
    const h = open.get(file) ?? new Handle(file);
    open.set(file, h);
    h.users += 1;
    this.#h = h;
  }
  get inTransaction(): boolean {
    return !lite.capi.sqlite3_get_autocommit(this.#h.db.pointer as number);
  }
  prepare(sql: string): Statement {
    return new Statement(this.#h, sql);
  }
  exec(sql: string): this {
    try {
      this.#h.db.exec(sql);
    } catch (e) {
      throw wrong(e);
    }
    return this;
  }
  pragma(sql: string, o: { simple?: boolean } = {}): unknown {
    const s = this.prepare(`pragma ${sql}`);
    return o.simple ? s.pluck().get() : s.all();
  }
  transaction<A extends unknown[], R>(fn: (...a: A) => R) {
    const as = (kind: string) => (...a: A): R => {
      const [begin, commit, undo] = this.inTransaction ? ['savepoint `_ic`', 'release `_ic`', 'rollback to `_ic`; release `_ic`'] : [`begin ${kind}`, 'commit', 'rollback'];
      this.exec(begin as string);
      try {
        const out = fn(...a);
        this.exec(commit as string);
        return out;
      } catch (e) {
        // Bazı hatalarda SQLite işlemi kendisi geri almış olur.
        if (this.inTransaction) this.exec(undo as string);
        throw e;
      }
    };
    return Object.assign(as('deferred'), { deferred: as('deferred'), immediate: as('immediate'), exclusive: as('exclusive') });
  }
  close(): this {
    this.open = false;
    this.#h.users -= 1;
    if (!this.#h.users) {
      open.delete(this.name);
      this.#h.close();
    }
    return this;
  }
}
