import type { PrintBlock, PrintDocument } from '@ubipos/contracts';
import { newId } from '@ubipos/core';
import { languageOf } from '@ubipos/i18n';
import { inArray } from 'drizzle-orm';
import { formatter } from '../../integrations/printing/documents.ts';
import type { Ctx } from '../../kernel/app.ts';
import { translator } from '../../kernel/i18n.ts';
import { receiptPrinter } from '../billing/print.ts';
import { tables } from '../floor/schema.ts';
import { dayView } from './service.ts';

/** Günün listesi: iptal ve gelmeyenler yazılmaz. */
export function dayDocument(ctx: Ctx, date: string): PrintDocument {
  const f = formatter(ctx.app);
  const t = translator(f.lang, 'reservations');
  const list = dayView(ctx, date).reservations.filter((r) => r.status !== 'cancelled' && r.status !== 'no_show');
  const ids = [...new Set(list.flatMap((r) => r.tableIds))];
  const names = new Map(ids.length ? ctx.db.select({ id: tables.id, name: tables.name }).from(tables).where(inArray(tables.id, ids)).all().map((x) => [x.id, x.name]) : []);
  const day = new Intl.DateTimeFormat(languageOf(f.lang).locale, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${date}T12:00:00Z`));
  const guests = list.reduce((n, r) => n + r.guests, 0);
  const blocks: PrintBlock[] = [
    { t: 'text', v: t('print.title'), size: 'lg', bold: true, align: 'center' }, { t: 'text', v: day, align: 'center' }, { t: 'rule' },
    { t: 'row', l: t('count', { count: list.length }), r: t('people', { count: guests }), bold: true }, { t: 'rule' },
  ];
  for (const r of list) {
    blocks.push({ t: 'row', l: `${f.time(r.startAt)}  ${r.name}`, r: t('people', { count: r.guests }), size: 'lg', bold: true });
    blocks.push({ t: 'row', l: r.tableIds.length ? t('tables', { count: r.tableIds.length, names: r.tableIds.map((x) => names.get(x) ?? '').join(', ') }) : t('noTable'), r: r.phone });
    if (r.note) blocks.push({ t: 'sub', v: r.note });
    blocks.push({ t: 'gap' });
  }
  if (!list.length) blocks.push({ t: 'text', v: t('empty.day'), align: 'center' });
  blocks.push({ t: 'text', v: f.dateTime(ctx.now), size: 'sm', align: 'right' });
  return { title: `${t('print.title')} ${day}`, lang: f.lang, blocks };
}
export function printDay(ctx: Ctx, date: string): boolean {
  const printerId = receiptPrinter(ctx);
  if (!printerId) return false;
  ctx.app.printing.enqueue(ctx, { printerId, kind: 'note', dedupeKey: `reservations:${newId()}`, document: dayDocument(ctx, date) });
  return true;
}
