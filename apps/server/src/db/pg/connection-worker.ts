/**
 * PostgreSQL bağlantısını taşıyan iş parçacığı. Program veritabanını eşzamanlı kullanır (bir komut baştan sona bölünmeden çalışır);
 * ağ ise eşzamanlı değildir. Ana parçacık soruyu buraya bırakıp yanıtı bekler (`database.ts`).
 */
import { type MessagePort, workerData } from 'node:worker_threads';
import pg from 'pg';

export interface Setup {
  url: string;
  port: MessagePort;
  /** Yanıt hazır olunca artar; ana parçacık bunu bekler. */
  signal: Int32Array;
  /** Bu veritabanını aynı anda tek ubiPos kullanır; raporlar ve yedek kilit istemez. */
  lock: boolean;
  readOnly: boolean;
}
export interface Ask {
  /** 0: yanıt beklenmez; hata bir sonraki yanıtla gider. */
  id: number;
  text: string;
  values?: unknown[];
  /** Ana parçacığa göre bir işlemin içinde. Bağlantı o sırada koptuysa soru yeni bağlantıda tek başına çalıştırılmaz. */
  inside?: boolean;
  /** Sık çalışan sorgu sunucuda hazır tutulur. */
  name?: string | undefined;
  /** İlk bağlantı: veritabanının açılması bu kadar beklenir. */
  patience?: number;
}
export interface Answer {
  id: number;
  rows?: unknown[][];
  fields?: string[];
  count?: number;
  /** Bağlantı bir işlemin içinde mi? */
  busy: boolean;
  error?: { message: string; code: string; detail?: string | undefined };
}

const { url, port, signal, lock, readOnly } = workerData as Setup;
/** Kopan bağlantıda satış ekranı bu kadar bekler, sonra hata görür. */
const PATIENCE = 3000;
/** ubiPos'un kilidi; veritabanı ve şema başına birdir. */
const LOCK = 827_406;

const number = (v: string) => Number(v);
const PARSERS: Record<number, (v: string) => unknown> = {
  16: (v) => (v === 't' ? 1 : 0), 17: (v) => Buffer.from(v.slice(2), 'hex'), 20: number, 21: number, 23: number, 26: number, 700: number, 701: number, 1700: number,
};
const types = { getTypeParser: (oid: number) => PARSERS[oid] ?? ((v: string) => v) } as unknown as pg.CustomTypesConfig;

let client: pg.Client | null = null;
let opening: Promise<pg.Client> | null = null;
let downUntil = 0;
/** Bağlantı koptu ve yeni bir işlem başlamadı. */
let broken = false;
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** Sunucunun kendi yanıtı mı, yoksa kopma mı? Sunucu kapanırken de yanıt gönderir (57P01). */
const known = (e: unknown): e is pg.DatabaseError => e instanceof pg.DatabaseError && !/^(57P0[12]|08)/.test(e.code ?? '');
class Problem extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.code = code;
  }
}

async function open(patience: number): Promise<pg.Client> {
  const until = Date.now() + patience;
  for (;;) {
    const c = new pg.Client({ connectionString: url, application_name: 'ubiPos', types, keepAlive: true, connectionTimeoutMillis: 5000, pipeline: true });
    c.on('error', () => drop(c));
    c.on('end', () => drop(c));
    try {
      await c.connect();
      await c.query(`set client_min_messages = warning; set jit = off; set standard_conforming_strings = on; set idle_in_transaction_session_timeout = 0${readOnly ? '; set default_transaction_read_only = on; set default_transaction_isolation = \'repeatable read\'' : ''}`);
      if (!lock || Number((await c.query({ text: `select pg_try_advisory_lock(${LOCK}, hashtext(current_setting('search_path'))) ok`, rowMode: 'array' })).rows[0]?.[0])) return c;
      throw new Problem('DATABASE_BUSY', 'Bu veritabanını başka bir ubiPos kullanıyor.');
    } catch (e) {
      void c.end().catch(() => {});
      // Yanlış parola ve olmayan veritabanı beklemekle düzelmez; açılmakta olan sunucu (57P03) düzelir.
      const hopeless = known(e) && e.code !== '57P03' && e.code !== '53300';
      if (hopeless || Date.now() >= until) throw known(e) || e instanceof Problem ? e : new Problem('DATABASE_DOWN', `PostgreSQL'e bağlanılamadı: ${(e as Error).message || (e as { code?: string }).code}`);
      await wait(300);
    }
  }
}
function drop(c: pg.Client): void {
  if (client !== c) return;
  client = null;
  broken = true;
}
async function connected(patience: number): Promise<pg.Client> {
  if (client) return client;
  if (Date.now() < downUntil) throw new Problem('DATABASE_DOWN', "PostgreSQL'e bağlanılamıyor.");
  opening ??= open(patience).then((c) => (client = c), (e) => {
    downUntil = Date.now() + 1500;
    throw e;
  }).finally(() => {
    opening = null;
  });
  return opening;
}
const status = (): boolean => !!client && client.getTransactionStatus() !== 'I';

/** Yanıtı beklenmeyen soruların (begin, savepoint) hatası sıradaki yanıta yazılır. */
let earlier: unknown = null;
function reply(a: Omit<Answer, 'busy'>): void {
  port.postMessage({ ...a, busy: status() } satisfies Answer);
  Atomics.add(signal, 0, 1);
  Atomics.notify(signal, 0);
}
async function run(q: Ask, before: Promise<unknown>): Promise<void> {
  try {
    if (!client || q.patience) await before;
    if (broken && q.inside) throw new Problem('DATABASE_DOWN', 'İşlem sürerken bağlantı koptu.');
    const c = await connected(q.patience ?? PATIENCE);
    broken = false;
    // Sorular art arda yola çıkar; PostgreSQL sırayla yanıtlar. Ağdaki gidiş geliş beklenmez.
    const r = await c.query({ text: q.text, values: q.values ?? [], rowMode: 'array', ...(q.name ? { name: q.name } : {}) } as pg.QueryArrayConfig);
    const last = Array.isArray(r) ? r.at(-1) : r;
    if (earlier) throw earlier;
    if (q.id) reply({ id: q.id, rows: last?.rows ?? [], fields: last?.fields?.map((f: { name: string }) => f.name) ?? [], count: last?.rowCount ?? 0 });
  } catch (e) {
    if (!q.id) {
      earlier ??= e;
      if (!known(e)) broken = true;
      return;
    }
    const x = (earlier ?? e) as Error;
    earlier = null;
    if (known(x)) reply({ id: q.id, error: { message: x.message, code: x.code ?? '', detail: x.detail } });
    else if (x instanceof Problem) reply({ id: q.id, error: { message: x.message, code: x.code } });
    else reply({ id: q.id, error: { message: `PostgreSQL bağlantısı koptu: ${x.message}`, code: 'DATABASE_DOWN' } });
  }
}

let chain: Promise<unknown> = Promise.resolve();
port.on('message', (q: Ask | 'close') => {
  if (q === 'close') {
    void chain.then(() => client?.end().catch(() => {})).finally(() => {
      client = null;
      port.close();
      Atomics.add(signal, 0, 1);
      Atomics.notify(signal, 0);
    });
    return;
  }
  chain = run(q, chain);
});
