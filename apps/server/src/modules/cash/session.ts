import { and, asc, eq, isNull } from 'drizzle-orm';
import type { Ctx } from '../../kernel/app.ts';
import { cashSessions } from './schema.ts';

/** Ödemenin yazılacağı açık kasa: önce bu cihazın kasası, yoksa açık olan ilk kasa. */
export function currentSession(ctx: Pick<Ctx, 'db' | 'device'>): typeof cashSessions.$inferSelect | null {
  const open = ctx.db.select().from(cashSessions).where(isNull(cashSessions.closedAt)).orderBy(asc(cashSessions.openedAt)).all();
  return open.find((s) => s.registerId === ctx.device?.registerId) ?? open[0] ?? null;
}
export const openSessionOf = (ctx: Pick<Ctx, 'db'>, registerId: string) => ctx.db.select().from(cashSessions).where(and(eq(cashSessions.registerId, registerId), isNull(cashSessions.closedAt))).get();
