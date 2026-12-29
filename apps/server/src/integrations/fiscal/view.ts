import type { FiscalRecordView, FiscalView } from '@ubipos/contracts';
import { and, desc, eq, gt, inArray, sql } from 'drizzle-orm';
import { countryOf, type Ctx } from '../../kernel/app.ts';
import { users } from '../../modules/auth/schema.ts';
import { currentModule, fiscalConfig, posSerial } from './config.ts';
import { epsonSteps } from './epson.ts';
import { fiskalySteps } from './fiskaly.ts';
import type { FiscalRecord } from './payload.ts';
import { fiscalOutages, fiscalRecords } from './schema.ts';
import { fiscalTodo } from './todo.ts';

const DAY = 86_400_000;

/** Ayar ekranının gördüğü her şey. Anahtar, PIN ve PUK hiçbir zaman çıkmaz; yalnız tanımlı olup olmadığı. */
export function fiscalView(ctx: Ctx): FiscalView {
  const { app, db } = ctx;
  const profile = countryOf(app);
  const c = fiscalConfig(app);
  const adapter = app.fiscal.adapter;
  const names = new Map(db.select({ id: users.id, name: users.name }).from(users).all().map((u) => [u.id, u.name]));
  const view = (r: FiscalRecord): FiscalRecordView => {
    const q = (r.request ?? {}) as { title?: string; amount?: number; userId?: string | null };
    return { id: r.id, adapter: r.adapter, kind: r.kind, status: r.status, orderId: r.orderId, billId: r.billId, title: q.title ?? '', amount: q.amount ?? null, documentNo: r.documentNo, error: r.error, startedAt: r.startedAt, userName: names.get(q.userId ?? '') ?? null };
  };
  const failed = db.select().from(fiscalRecords).where(and(eq(fiscalRecords.status, 'failed'), gt(fiscalRecords.startedAt, ctx.now - 14 * DAY))).orderBy(desc(fiscalRecords.startedAt)).limit(20).all();
  return {
    adapter: app.settings.get('fiscal').adapter, kind: profile.fiscalKind, adapters: [...profile.fiscalAdapters], vendors: [...profile.fiscalVendors], training: app.fiscal.training, ready: adapter !== null, posSerial: posSerial(app),
    simulator: c.simulator, register: c.register,
    hugin: c.hugin ? { address: c.hugin.address, port: c.hugin.port, softwareId: c.hugin.softwareId, hardwareId: c.hugin.hardwareId, serialNo: c.hugin.serialNo, fingerprint: c.hugin.fingerprint, merchant: c.hugin.merchant } : null,
    fiskaly: c.fiskaly ? { baseUrl: c.fiskaly.baseUrl, hasKeys: !!c.fiskaly.apiSecret, env: c.fiskaly.env, steps: fiskalySteps(c.fiskaly), serial: c.fiskaly.serial ?? null } : null,
    epson: c.epson ? { address: c.epson.address, port: c.epson.port, deviceId: c.epson.deviceId, development: c.epson.development, hasPins: !!c.epson.adminPin, steps: epsonSteps(c.epson), serial: c.epson.serial ?? null } : null,
    business: { ...c.business, certId: currentModule(app)?.certId ?? '' }, todo: fiscalTodo(ctx), canTry: adapter?.kind === 'tse' && !adapter.certified,
    lastOk: db.select({ at: sql<number | null>`max(${fiscalRecords.finishedAt})` }).from(fiscalRecords).where(eq(fiscalRecords.status, 'ok')).get()?.at ?? null,
    pending: db.select().from(fiscalRecords).where(and(eq(fiscalRecords.status, 'pending'), inArray(fiscalRecords.kind, ['sale', 'refund']), sql`${fiscalRecords.processType} is null`)).orderBy(desc(fiscalRecords.startedAt)).all().map(view),
    failed: failed.map(view),
    offlineCount: db.select({ n: sql<number>`count(*)` }).from(fiscalRecords).where(and(eq(fiscalRecords.status, 'offline'), gt(fiscalRecords.startedAt, ctx.now - 30 * DAY))).get()?.n ?? 0,
    outages: db.select().from(fiscalOutages).orderBy(desc(fiscalOutages.startedAt)).limit(20).all().map((o) => ({ id: o.id, adapter: o.adapter, reason: o.reason, startedAt: o.startedAt, endedAt: o.endedAt })),
    tseExport: app.fiscal.tseExport, auditExport: profile.auditExport,
  };
}
