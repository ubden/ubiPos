import { type Period, previousPeriod, REPORT_NAMES, REPORTS, type ReportMeta, type ReportName, resolvePeriod, zReportExport, zReportFile, zReportQuery } from '@ubipos/contracts';
import { languageOf } from '@ubipos/i18n';
import { asc, desc, eq, isNotNull, min } from 'drizzle-orm';
import type { FastifyReply } from 'fastify';
import { countryOf, type Ctx, today } from '../../kernel/app.ts';
import { AppError, must } from '../../kernel/errors.ts';
import type { Guard, Router } from '../../kernel/http.ts';
import { translator } from '../../kernel/i18n.ts';
import { users } from '../auth/schema.ts';
import { bills } from '../billing/schema.ts';
import { dayClosures } from '../cash/schema.ts';
import { categories } from '../catalog/schema.ts';
import { ReportService } from './service.ts';
import type { ReportRequest } from './source.ts';
import type { FileLook } from './reports-worker.ts';

const any: Guard = { anyPerm: ['reports.sales', 'reports.financial'] };
type Query = Record<string, string | undefined>;
/** Yanıtı beklemeden ayrılan ekranın işi kuyruktan düşsün. */
function gone(reply: FastifyReply): AbortSignal {
  const c = new AbortController();
  reply.raw.once('close', () => c.abort());
  return c.signal;
}
const slug = (s: string) => s.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replaceAll('ı', 'i').replaceAll('ß', 'ss').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '').toLowerCase();

export function reportRoutes(r: Router): void {
  const { app } = r;
  const service = new ReportService(app);
  r.raw.addHook('onClose', () => service.stop());

  const request = (ctx: Ctx, name: ReportName, query: Query, full: boolean): ReportRequest => {
    const def = REPORTS[name];
    if (def.perm === 'reports.financial') ctx.require('reports.financial');
    const q = zReportQuery.parse(query);
    const has = (f: string) => (def.filters as readonly string[]).includes(f);
    if (q.user && has('user')) ctx.require('reports.financial');
    const day = today(app, ctx.now);
    const range = resolvePeriod(q, day);
    return {
      name, range, prev: name === 'overview' || name === 'sales' ? previousPeriod(range, day, q.period as Period) : null, today: day, now: ctx.now, timeZone: countryOf(app).timeZone, dayStartMinutes: app.settings.get('venue').dayStartMinutes,
      ...(has('group') && q.group ? { group: q.group } : {}), ...(has('type') && q.type ? { type: q.type } : {}), ...(has('user') && q.user ? { user: q.user } : {}), ...(has('category') && q.category ? { category: q.category } : {}),
      financial: ctx.has('reports.financial'), training: app.fiscal.training, full,
    };
  };
  const reportName = (s: string | undefined): ReportName => {
    if (!REPORT_NAMES.includes(s as ReportName)) throw new AppError('NOT_FOUND', 404);
    return s as ReportName;
  };
  const look = (ctx: Ctx, q: ReportRequest, lang: string | undefined): FileLook => {
    const venue = app.settings.get('venue');
    const l = languageOf(lang ?? ctx.user?.language ?? venue.language);
    const t = translator(l.code, 'common');
    const name = (table: typeof users | typeof categories, id: string | undefined) => (id ? app.db.select({ name: table.name }).from(table).where(eq(table.id, id)).get()?.name : undefined);
    return { lang: l.code, locale: l.locale, currency: countryOf(app).currency, venue: venue.name, filters: [q.type ? t(`type.${q.type}`) : undefined, name(users, q.user), name(categories, q.category)].filter((x) => x !== undefined) };
  };
  const comma = () => (1.5).toLocaleString(languageOf(countryOf(app).language).locale).includes(',');
  const TYPES = { xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', pdf: 'application/pdf', csv: 'text/csv; charset=utf-8' } as const;
  const send = async (reply: FastifyReply, q: ReportRequest, l: FileLook, title: string, format: keyof typeof TYPES, data: Buffer) => {
    const range = q.range.from === q.range.to ? q.range.from : `${q.range.from}_${q.range.to}`;
    const name = `${slug(`${l.venue} ${translator(l.lang, 'reports')(title)}`)}-${range}.${format}`;
    await reply.header('content-disposition', `attachment; filename="${name}"`).header('cache-control', 'no-store').type(TYPES[format]).send(data);
  };

  r.get('/reports/meta', any, (ctx): ReportMeta => {
    const { db } = app;
    return {
      today: today(app, ctx.now), first: db.select({ d: min(bills.businessDate) }).from(bills).get()?.d ?? null, decimal: comma() ? 'comma' : 'dot',
      users: ctx.has('reports.financial') ? db.select({ id: users.id, name: users.name }).from(users).orderBy(desc(users.active), asc(users.name)).all() : [],
      categories: db.select({ id: categories.id, name: categories.name }).from(categories).orderBy(isNotNull(categories.archivedAt), asc(categories.sort)).all(),
    };
  });
  r.get('/reports/export', { perm: 'reports.financial' }, async (ctx, { query, reply }) => {
    const x = zReportExport.parse(query);
    const q = request(ctx, 'overview', query, true);
    const l = look(ctx, q, x.lang);
    const data = await service.file({ kind: 'export', request: q, format: x.format, rows: x.rows, decimal: x.decimal ?? (comma() ? 'comma' : 'dot'), look: l }, gone(reply));
    await send(reply, q, l, `export.${x.rows}`, x.format, data);
  });
  r.get('/reports/closures/:id/summary', { perm: 'reports.financial' }, (_ctx, { params }) => must(app.db.select().from(dayClosures).where(eq(dayClosures.id, params.id as string)).get(), 'day_closure').summary);
  r.get('/reports/:name', any, async (ctx, { params, query, reply }) => {
    const json = await service.view(request(ctx, reportName(params.name), query, false), gone(reply));
    await reply.type('application/json').send(json);
  });
  r.get('/reports/:name/file', any, async (ctx, { params, query, reply }) => {
    const { format, lang } = zReportFile.parse(query);
    const q = request(ctx, reportName(params.name), query, true);
    const l = look(ctx, q, lang);
    const data = await service.file({ kind: 'file', request: q, format, look: l }, gone(reply));
    await send(reply, q, l, `name.${q.name}`, format, data);
  });
}
