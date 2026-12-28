import { type Cell, cellText, columnTitle, isNumber, type ReportColumn, type ReportTable as Table, rowName } from '@ubipos/contracts';
import clsx from 'clsx';
import { ArrowDown, ArrowUp, ChevronDown, ChevronRight } from 'lucide-react';
import { Fragment, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useWide } from '../../lib/hooks.ts';
import { Button } from '../../ui/index.ts';
import { useCells } from './state.ts';

const FIRST = 40;
const compare = (a: Cell, b: Cell, locale: string) => {
  if (a === b) return 0;
  if (a === null) return -1;
  if (b === null) return 1;
  return typeof a === 'number' && typeof b === 'number' ? a - b : String(a).localeCompare(String(b), locale, { numeric: true });
};

/** Her raporun tablosu. Telefonda yalnız ad ve önemli sütunlar kalır; satıra dokununca gerisi altında açılır. */
export function ReportTable({ table, onOpen }: { table: Table; onOpen?: ((id: string, row: Cell[]) => void) | undefined }) {
  const { t } = useTranslation('reports');
  const e = useCells();
  const wide = useWide();
  const [sort, setSort] = useState<{ i: number; down: boolean } | null>(null);
  const [all, setAll] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const { columns, ids } = table;
  const shown = columns.map((c, i) => ({ c, i })).filter(({ c, i }) => wide || !i || c.main);
  const rest = wide ? [] : columns.map((c, i) => ({ c, i })).filter(({ c, i }) => i && !c.main);
  const rows = table.rows.map((row, i) => ({ row, id: ids?.[i], key: ids?.[i] ?? `${i}` }));
  if (sort && sort.i < columns.length) rows.sort((a, b) => (sort.down ? -1 : 1) * compare(a.row[sort.i] ?? null, b.row[sort.i] ?? null, e.locale));
  const visible = all || rows.length <= FIRST + 10 ? rows : rows.slice(0, FIRST);
  const barAt = columns.findIndex((c) => c.bar);
  const top = barAt < 0 ? 0 : Math.max(0, ...table.rows.map((r) => Number(r[barAt] ?? 0)));
  const right = (c: ReportColumn, i: number) => i > 0 && isNumber(c.kind);
  // Çok sütunlu tabloda ad sütunu yatay kaydırırken yerinde kalır.
  const pin = wide && columns.length > 8 ? 'sticky left-0 z-[1] bg-card' : '';
  const dense = columns.length > 7;
  const pad = wide ? (dense ? 'px-2.5 first:pl-5 last:pr-5' : 'px-4 first:pl-5 last:pr-5') : 'px-2 first:pl-4 last:pr-4';
  return (
    <div className="overflow-hidden rounded-card border border-line bg-card">
      <div className={clsx(wide && 'overflow-x-auto')}>
        <table className="w-full border-collapse text-[15px]">
          <thead>
            <tr>
              {shown.map(({ c, i }) => {
                const on = sort?.i === i;
                const Arrow = sort?.down ? ArrowDown : ArrowUp;
                return (
                  <th key={`${c.key}${c.rate ?? ''}${c.hour ?? ''}`} scope="col" aria-sort={on ? (sort.down ? 'descending' : 'ascending') : undefined} className={clsx('border-b border-line p-0 text-sm font-semibold text-muted', !i && pin)}>
                    <button type="button" onClick={() => setSort(!on ? { i, down: right(c, i) } : sort.down === right(c, i) ? { i, down: !sort.down } : null)}
                      className={clsx('flex min-h-11 w-full items-center gap-1 py-2 hover:text-ink', wide && columns.length < 11 ? 'whitespace-nowrap' : 'leading-tight', !i ? (wide ? 'pr-2.5 pl-5' : 'pr-2 pl-4') : i === shown.at(-1)?.i ? (wide ? (dense ? 'pr-5 pl-2.5' : 'pr-5 pl-4') : 'pr-4 pl-2') : wide ? (dense ? 'px-2.5' : 'px-4') : 'px-2', right(c, i) ? 'justify-end text-right' : 'text-left')}>
                      {columnTitle(c, e)}{on ? <Arrow aria-hidden className="size-3.5 shrink-0" strokeWidth={2.6} /> : null}
                    </button>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {visible.map(({ row, id, key }) => {
              const name = rowName(columns[0] as ReportColumn, row[0] ?? null, e);
              const opens = !!(onOpen && id);
              const expands = !opens && rest.length > 0;
              const on = open === key;
              const Mark = opens ? ChevronRight : ChevronDown;
              return (
                <Fragment key={key}>
                  <tr className={clsx('border-t border-line first:border-t-0', (opens || expands) && 'relative hover:bg-sunk')}>
                    {shown.map(({ c, i }) => {
                      const v = row[i] ?? null;
                      if (i) return <td key={`${c.key}${c.rate ?? ''}${c.hour ?? ''}`} className={clsx('py-2.5 align-top', pad, right(c, i) && 'num text-right tabular-nums', isNumber(c.kind) && 'whitespace-nowrap', c.main && 'font-semibold', typeof v === 'number' && v < 0 && 'text-coral-text')}>{cellText(c.kind, v, e)}</td>;
                      const width = top > 0 ? Math.max(0, (Number(row[barAt] ?? 0) / top) * 100) : 0;
                      const label = <span className="min-w-0 flex-1 text-left break-words">{name}{barAt > 0 ? <span aria-hidden className="mt-1.5 block h-1.5 max-w-72 rounded-full bg-sunk"><span className="block h-full rounded-full bg-primary" style={{ width: `${width}%` }} /></span> : null}</span>;
                      return (
                        <th key="name" scope="row" className={clsx('py-2.5 text-left align-top font-medium', wide ? (dense ? 'min-w-36' : 'min-w-44') : 'min-w-28', pad, pin)}>
                          {opens || expands ? (
                            <button type="button" {...(expands ? { 'aria-expanded': on } : {})} aria-label={expands ? t(on ? 'row.hide' : 'row.show', { name }) : t('row.show', { name })} onClick={() => (opens ? onOpen(id as string, row) : setOpen(on ? null : key))} className="flex w-full items-start gap-1.5 after:absolute after:inset-0">
                              <Mark aria-hidden className={clsx('mt-0.5 size-[18px] shrink-0 text-muted transition-transform', on && 'rotate-180')} />{label}
                            </button>
                          ) : <span className="flex">{label}</span>}
                        </th>
                      );
                    })}
                  </tr>
                  {on && rest.length ? (
                    <tr className="bg-sunk"><td colSpan={shown.length} className="px-4 py-2">
                      <dl className="divide-y divide-line">{rest.map(({ c, i }) => <div key={`${c.key}${c.rate ?? ''}${c.hour ?? ''}`} className="flex justify-between gap-4 py-2"><dt className="text-muted">{c.hour === undefined ? columnTitle(c, e) : cellText('hour', c.hour, e)}</dt><dd className={clsx('text-right', isNumber(c.kind) && 'num font-semibold')}>{cellText(c.kind, row[i] ?? null, e)}</dd></div>)}</dl>
                    </td></tr>
                  ) : null}
                </Fragment>
              );
            })}
          </tbody>
          {table.total && table.rows.length > 1 ? (
            <tfoot>
              <tr className="border-t-2 border-line-strong font-bold">
                {shown.map(({ c, i }) => {
                  const v = table.total?.[i] ?? null;
                  return i ? <td key={`${c.key}${c.rate ?? ''}${c.hour ?? ''}`} className={clsx('py-3 whitespace-nowrap', pad, right(c, i) && 'num text-right tabular-nums')}>{v === null ? '' : cellText(c.kind, v, e)}</td> : <th key="name" scope="row" className={clsx('py-3 text-left', pad, pin)}>{t('total')}</th>;
                })}
              </tr>
            </tfoot>
          ) : null}
        </table>
      </div>
      {visible.length < rows.length ? <div className="border-t border-line p-2"><Button tone="ghost" block onClick={() => setAll(true)}>{t('row.all', { count: rows.length })}</Button></div> : table.more ? <p className="border-t border-line px-5 py-3 text-sm text-muted">{t('row.more', { count: table.more })}</p> : null}
    </div>
  );
}
