/**
 * Raporların iş parçacığı: yıllık sorgular ve dosya üretimi satış sunucusunu bekletmez. Bağlantı salt okunurdur.
 * Paketlemede ayrı giriş dosyasıdır (`reports-worker.js`), server.js'in yanında durur.
 */
import { parentPort, workerData } from 'node:worker_threads';
import { type CellEnv, columnTitle, rangeText, type ReportExport, type ReportView } from '@ubipos/contracts';
import Database from 'better-sqlite3';
import { isPostgresUrl, readPostgres } from '../../db/pg/open.ts';
import { setLocaleRoot, translator } from '../../kernel/i18n.ts';
import { buildReport } from './build.ts';
import { csv, salesDump } from './dump.ts';
import { pdf } from './pdf.ts';
import { type ReportRequest, Source } from './source.ts';
import { type Sheet, xlsx } from './xlsx.ts';

export interface WorkerSetup { /** SQLite dosyası ya da PostgreSQL adresi. */ file: string; locales: string; resourceDir: string }
export interface FileLook { lang: string; locale: string; currency: string; venue: string; /** Süzgeçlerin okunur adları. */ filters: string[] }
export type Job =
  | { kind: 'view'; request: ReportRequest }
  | { kind: 'file'; request: ReportRequest; format: 'xlsx' | 'pdf'; look: FileLook }
  | { kind: 'export'; request: ReportRequest; format: ReportExport['format']; rows: ReportExport['rows']; decimal: 'comma' | 'dot'; look: FileLook };
export interface WorkerReply { id: number; error?: string; json?: string; data?: Uint8Array }

/** Excel bir sayfada 1.048.576 satır taşır; bellek ve açılış süresi için çok daha önce CSV'ye yönlendirilir. */
const XLSX_ROWS = 150_000;
const setup = workerData as WorkerSetup;
setLocaleRoot(setup.locales);
const db = isPostgresUrl(setup.file) ? readPostgres(setup.file) : new Database(setup.file, { readonly: true, fileMustExist: true });
db.pragma('busy_timeout = 5000');
db.pragma('cache_size = -65536');
db.pragma('temp_store = memory');

function envOf(look: FileLook, timeZone: string): CellEnv {
  return {
    locale: look.locale, currency: look.currency, timeZone,
    t: (key, params) => {
      const [ns, name] = key.split(':') as [string, string];
      return translator(look.lang, ns)(name, params);
    },
  };
}
function file(v: ReportView, look: FileLook, r: ReportRequest, format: 'xlsx' | 'pdf'): Buffer {
  const e = envOf(look, r.timeZone);
  const title = e.t(`reports:name.${v.name}`);
  const period = [rangeText(v, e), ...look.filters].join(' · ');
  const notes = [...(v.training ? [e.t('reports:training', { count: v.training })] : []), ...(v.name === 'profit' ? [e.t('reports:hint.profit')] : [])];
  const tableTitle = (key: string) => e.t(`reports:table.${key}`);
  if (format === 'pdf') return pdf(v, e, { venue: look.venue, title, period, notes, tableTitle, tileTitle: (key) => e.t(`reports:tile.${key}`) }, setup.resourceDir);
  const head = (name: string) => [look.venue, name === title ? title : `${title} – ${name}`, period, ...notes];
  const sheets: Sheet[] = v.tables.map((t) => ({
    name: tableTitle(t.key), head: head(tableTitle(t.key)), columns: t.columns.map((c, i) => ({ title: columnTitle(c, e), kind: c.kind, ...(c.kind === 'text' && i ? { width: 22 } : c.kind === 'dateTime' ? { width: 17 } : {}) })), rows: t.rows, total: t.total,
  }));
  if (v.tiles.length) {
    // Özet sayfasında her satırın türü farklıdır; değerler türüne göre ayrı sütunda durur, hepsi gerçek sayıdır.
    const kinds = [...new Set(v.tiles.map((t) => t.kind))];
    const name = e.t('reports:file.summary');
    sheets.unshift({ name, head: head(name), columns: [{ title: name, kind: 'text', width: 34 }, ...kinds.map((kind) => ({ title: e.t(`reports:file.${kind}`), kind, width: 18 }))], rows: v.tiles.map((t) => [e.t(`reports:tile.${t.key}`), ...kinds.map((k) => (k === t.kind ? t.value : null))]) });
  }
  if (!sheets.length) sheets.push({ name: title, head: head(title), columns: [{ title: e.t('reports:empty.title'), kind: 'text', width: 60 }], rows: [] });
  return xlsx(sheets, e, title);
}
function run(job: Job): Omit<WorkerReply, 'id'> {
  if (job.kind === 'view') return { json: JSON.stringify(buildReport(db, job.request)) };
  if (job.kind === 'file') return { data: file(buildReport(db, job.request), job.look, job.request, job.format) };
  return db.transaction(() => {
    const e = envOf(job.look, job.request.timeZone);
    const d = salesDump(new Source(db, job.request), job.rows);
    if (job.format === 'csv') return { data: csv(d, e, job.decimal) };
    if (d.count > XLSX_ROWS) return { error: 'REPORT_TOO_LARGE' };
    const title = e.t(`reports:export.${job.rows}`);
    const head = [job.look.venue, title, rangeText(job.request.range, e)];
    return { data: xlsx([{ name: title, head, columns: d.columns.map((c) => ({ title: columnTitle(c, e), kind: c.kind, width: c.kind === 'dateTime' ? 17 : c.key === 'product' ? 30 : 13 })), rows: d.rows() }], e, title) };
  })();
}
parentPort?.on('message', ({ id, job }: { id: number; job: Job }) => {
  let reply: WorkerReply;
  try {
    reply = { id, ...run(job) };
  } catch (e) {
    process.stderr.write(`rapor: ${(e as Error).stack ?? e}\n`);
    reply = { id, error: 'REPORT_FAILED' };
  }
  parentPort?.postMessage(reply);
});
