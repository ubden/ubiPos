/** Programın sunucusu, tarayıcının içinde. Adresler, kurallar ve veritabanı gerçek programınkidir; yalnız kapı yerine ileti vardır. */
import type { Config } from '../../apps/server/src/config.ts';
import { createServer } from '../../apps/server/src/server.ts';
import { version } from '../../package.json';
import { realNow, setShift } from './clock.ts';
import type { Answered, Asked, LiveSocket } from './node/fastify.ts';
import { putFar, putFile } from './node/fs.ts';
import { loadSqlite } from './node/sqlite.ts';
import { NOT_HERE } from './not-here.ts';
import type { Door, Ready, Texts } from './wire.ts';

const url = (all: Record<string, unknown>) => Object.entries(all as Record<string, string>).map(([p, u]) => [p.split('/').at(-1) as string, u] as const);
const locales = import.meta.glob<string>('../../packages/i18n/locales/*/*.json', { query: '?raw', import: 'default', eager: true });
const migrations = import.meta.glob<string>(['../../apps/server/migrations/*.sql', '../../apps/server/migrations/meta/_journal.json'], { query: '?raw', import: 'default', eager: true });
const samples = url(import.meta.glob('../../apps/server/assets/samples/*.webp', { query: '?url', import: 'default', eager: true }));
const fonts = url(import.meta.glob('../../apps/server/assets/fonts/*.ttf', { query: '?url', import: 'default', eager: true }));
const baked = new Map(url(import.meta.glob('../.data/*.bin', { query: '?url', import: 'default', eager: true })));
const notes = import.meta.glob<Baked>('../.data/*.json', { import: 'default', eager: true });

/** Hazır veritabanının notu: hangi an için hazırlandığı ve hangi kaydın hangi örnek görsel olduğu. */
export interface Baked { at: number; files: Record<string, string> }
interface Asks { ask: (a: Asked, gone?: (fn: () => void) => void) => Promise<Answered>; live: (jar: Texts, s: LiveSocket) => void }
export interface Host extends Ready {
  ask: (door: Door, a: Asked, gone?: (fn: () => void) => void) => Promise<Answered>;
  live: (jar: Texts, s: LiveSocket) => void;
}

const DATA = '/data';
/** Dosya klasörü, ağ, yazıcı ya da posta sunucusu isteyen işler. */
const OUTSIDE = [
  /^(POST|GET) \/api\/(backups?|setup\/restore|backup-targets)(\/|$)(?!settings)/, /^PUT \/api\/(network|backup-targets\/.*|printers\/.*)$/, /^GET \/api\/trust\/./, /^POST \/api\/mail\/test$/, /^(GET|PUT|POST) \/api\/push\//,
  /^POST \/api\/(setup\/fresh|devices\/pairings|callerid\/address)$/, /^(GET|POST) \/api\/printers\/(discover|system|.+\/test)/, /^GET \/api\/reports\/.*format=pdf/,
];
const isList = (a: Asked) => a.method === 'GET' && a.url === '/api/backups';

export async function startServer(name: string, read: (url: string) => Promise<Uint8Array>): Promise<Host> {
  const note = notes[`../.data/${name}.json`];
  const pictures: Texts = {};
  const [db] = await Promise.all([note ? read(baked.get(`${name}.bin`) as string) : null, loadSqlite()]);
  for (const [p, text] of Object.entries(locales)) putFile(`/app/locales/${p.split('/').slice(-2).join('/')}`, text);
  for (const [p, text] of Object.entries(migrations)) putFile(`/app/migrations/${p.split('/migrations/')[1]}`, text);
  for (const [f, u] of samples) putFar(`/app/assets/samples/${f}`, u);
  for (const [f, u] of fonts) putFar(`/app/assets/fonts/${f}`, u);
  if (db && note) {
    putFile(`${DATA}/ubipos.db`, db);
    const byName = new Map(samples);
    for (const [id, f] of Object.entries(note.files)) putFar(`${DATA}/files/${id}`, pictures[id] = byName.get(f) as string);
    setShift(note.at - realNow());
  }
  const config: Config = { version, dataDir: DATA, resourceDir: '/app', databaseUrl: '', webDir: '/yok', menuDir: '/yok', host: '', port: 4100, guestPort: 4180, httpsPort: 0, guestHttpsPort: 0, logLevel: 'warn', allowLanSetup: true, trustProxy: false };
  const server = await createServer(config);
  await server.start();
  const { sqlite } = server.app;
  const doors = { staff: server.staff, guest: server.guest } as unknown as Record<Door, Asks>;
  return {
    shift: Date.now() - realNow(),
    // Açık hesabı olan bir masa: misafirin siparişi personel ekranında var olan hesaba eklenir.
    table: (sqlite.prepare("select t.qr_token from tables t join orders o on o.table_id = t.id and o.status = 'open' where t.archived_at is null order by t.name limit 1").pluck().get() as string | undefined) ?? null,
    pictures,
    ask: async (door, a, gone) => {
      if (door === 'staff' && !isList(a) && OUTSIDE.some((x) => x.test(`${a.method} ${a.url}`))) return { status: 409, headers: { 'content-type': 'application/json' }, body: new TextEncoder().encode(JSON.stringify({ error: NOT_HERE })).buffer, jar: {} };
      return doors[door].ask(a, gone);
    },
    live: (jar, s) => doors.staff.live(jar, s),
  };
}
