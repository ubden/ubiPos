import { cellText, rangeText, type ReportChart, type ReportTable, type ReportView } from '@ubipos/contracts';
import { formatMoney } from '@ubipos/core';
import clsx from 'clsx';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Area, Bar, CartesianGrid, ComposedChart, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { useWide } from '../../lib/hooks.ts';
import { useCells } from './state.ts';

// Renkler tema değişkeninden gelir. Önceki dönem kimlik değil bağlamdır: gri ve arkada.
const NOW = 'var(--primary)';
const PREV = 'color-mix(in oklab, var(--muted) 45%, var(--card))';
const TICK = { fill: 'var(--muted)', fontSize: 13 };

/** Döneme göre net satış: az noktada çubuk, çok noktada çizgi. Sayılar aynı kartta tablo olarak da açılır. */
export function TimeChart({ chart, view }: { chart: ReportChart; view: ReportView }) {
  const { t } = useTranslation('reports');
  const e = useCells();
  const wide = useWide();
  const [still] = useState(() => matchMedia('(prefers-reduced-motion: reduce)').matches);
  const compact = new Intl.NumberFormat(e.locale, { notation: 'compact', maximumFractionDigits: 1 });
  const scale = 10 ** new Intl.NumberFormat('en', { style: 'currency', currency: e.currency }).resolvedOptions().maximumFractionDigits!;
  const short = new Intl.DateTimeFormat(e.locale, { timeZone: 'UTC', ...(chart.kind === 'month' ? { month: 'short', year: chart.points.length > 12 ? '2-digit' : undefined } : { day: 'numeric', month: 'short' }) });
  const tick = (x: string | number) => (chart.kind === 'hour' ? String(x).padStart(2, '0') : short.format(new Date(`${x}T12:00:00Z`)));
  const both = chart.points.some((p) => p.prev !== null);
  const lines = chart.points.length > (wide ? 31 : 16);
  const animate = !still;
  return (
    <figure className="m-0">
      {both ? (
        <figcaption className="mb-3 flex flex-wrap gap-x-5 gap-y-1 text-sm text-muted">
          {[[NOW, rangeText(view, e)], [PREV, view.prev ? rangeText(view.prev, e) : t('legend.prev')]].map(([color, label]) => <span key={label} className="inline-flex items-center gap-2"><span aria-hidden className="size-3 rounded-[3px]" style={{ background: color }} />{label}</span>)}
        </figcaption>
      ) : null}
      <div role="img" aria-label={`${t(`table.${chart.table}`)}, ${rangeText(view, e)}`} className="h-56 sm:h-72">
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={chart.points} margin={{ top: 8, right: 4, bottom: 0, left: 0 }} barGap={2} barCategoryGap="22%">
            <CartesianGrid vertical={false} stroke="var(--line)" />
            <XAxis dataKey="x" tickFormatter={tick} tick={TICK} tickLine={false} axisLine={{ stroke: 'var(--line-strong)' }} interval="preserveStartEnd" minTickGap={wide ? 18 : 12} height={26} />
            <YAxis tickFormatter={(v: number) => compact.format(v / scale)} tick={TICK} tickLine={false} axisLine={false} width={wide ? 58 : 46} />
            <Tooltip cursor={lines ? { stroke: 'var(--line-strong)', strokeWidth: 1 } : { fill: 'var(--sunk)' }} isAnimationActive={false} content={({ active, payload }) => {
              const p = active ? (payload?.[0]?.payload as ReportChart['points'][number] | undefined) : undefined;
              if (!p) return null;
              return (
                <div className="rounded-ctl border border-line bg-card px-3 py-2 text-sm shadow-pop">
                  <p className="mb-1 text-muted">{cellText(chart.kind, p.x, e)}</p>
                  {([[NOW, p.value, t('legend.current')], ...(p.prev === null ? [] : [[PREV, p.prev, t('legend.prev')]])] as [string, number, string][]).map(([color, v, label]) => (
                    <p key={label} className="flex items-center gap-2"><span aria-hidden className="h-[3px] w-3 rounded-full" style={{ background: color }} /><b className="num text-[15px]">{formatMoney(v, e.currency, e.locale)}</b>{both ? <span className="text-muted">{label}</span> : null}</p>
                  ))}
                </div>
              );
            }} />
            {lines ? [
              ...(both ? [<Line key="prev" dataKey="prev" stroke={PREV} strokeWidth={2} dot={false} activeDot={{ r: 4, fill: PREV, stroke: 'var(--card)', strokeWidth: 2 }} isAnimationActive={animate} animationDuration={350} />] : []),
              <Area key="value" dataKey="value" stroke={NOW} strokeWidth={2} fill={NOW} fillOpacity={0.1} dot={false} activeDot={{ r: 4.5, fill: NOW, stroke: 'var(--card)', strokeWidth: 2 }} isAnimationActive={animate} animationDuration={350} />,
            ] : [
              ...(both ? [<Bar key="prev" dataKey="prev" fill={PREV} radius={[4, 4, 0, 0]} maxBarSize={24} isAnimationActive={animate} animationDuration={350} />] : []),
              <Bar key="value" dataKey="value" fill={NOW} radius={[4, 4, 0, 0]} maxBarSize={24} isAnimationActive={animate} animationDuration={350} />,
            ]}
          </ComposedChart>
        </ResponsiveContainer>
      </div>
    </figure>
  );
}

/** Gün × saat yoğunluğu, tek rengin koyuluğuyla. Telefonda saatler aşağı doğru dizilir; dokunulan hücre üstte yazılır. */
export function Heat({ table }: { table: ReportTable }) {
  const { t } = useTranslation('reports');
  const e = useCells();
  const wide = useWide();
  const [at, setAt] = useState<[row: number, hour: number] | null>(null);
  const hours = table.columns.slice(1).map((c) => c.hour as number);
  const value = (r: number, h: number) => Number(table.rows[r]?.[h + 1] ?? 0);
  const top = Math.max(1, ...table.rows.flatMap((r) => r.slice(1).map(Number)));
  const tint = (v: number) => (v <= 0 ? 'var(--sunk)' : `color-mix(in oklab, var(--primary) ${Math.round(12 + (v / top) * 88)}%, var(--card))`);
  const dayName = (r: number, style: 'long' | 'short') => (style === 'long' ? cellText('weekday', table.rows[r]?.[0] ?? null, e) : new Intl.DateTimeFormat(e.locale, { weekday: 'short', timeZone: 'UTC' }).format(Date.UTC(2024, 0, 1 + Number(table.rows[r]?.[0]), 12)));
  const best = table.rows.flatMap((_, r) => hours.map((_h, h) => [r, h] as [number, number])).sort((a, b) => value(...b) - value(...a))[0] ?? [0, 0];
  const [r, h] = at && table.rows[at[0]] && hours[at[1]] !== undefined ? at : best;
  const cell = (row: number, hour: number) => (
    <td key={`${row}-${hour}`} className="p-px">
      <button type="button" aria-label={`${dayName(row, 'long')} ${cellText('hour', hours[hour] as number, e)}: ${cellText('money', value(row, hour), e)}`} onMouseEnter={() => setAt([row, hour])} onFocus={() => setAt([row, hour])} onClick={() => setAt([row, hour])}
        className={clsx('block w-full rounded-[3px]', wide ? 'h-9' : 'h-8', row === r && hour === h && 'outline-2 outline-offset-1 outline-ink')} style={{ background: tint(value(row, hour)) }} />
    </td>
  );
  const head = 'pb-1 text-[13px] font-medium text-muted';
  return (
    <figure className="m-0">
      <figcaption className="mb-3 flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
        <p aria-live="polite"><span className="text-muted">{dayName(r, 'long')} {cellText('hour', hours[h] ?? 0, e)}</span> <b className="num text-lg">{cellText('money', value(r, h), e)}</b></p>
        <span aria-hidden className="flex items-center gap-2 text-sm text-muted">{t('legend.less')}<span className="flex gap-0.5">{[0.05, 0.3, 0.55, 0.8, 1].map((x) => <span key={x} className="size-4 rounded-[3px]" style={{ background: tint(top * x) }} />)}</span>{t('legend.more')}</span>
      </figcaption>
      <table className="w-full table-fixed border-collapse">
        {wide ? (
          <>
            <thead><tr><th className="w-24" />{hours.map((x) => <th key={x} scope="col" className={clsx('num', head)}>{String(x).padStart(2, '0')}</th>)}</tr></thead>
            <tbody>{table.rows.map((x, i) => <tr key={String(x[0])}><th scope="row" className="pr-3 text-left text-sm font-medium text-muted">{dayName(i, 'long')}</th>{hours.map((_, k) => cell(i, k))}</tr>)}</tbody>
          </>
        ) : (
          <>
            <thead><tr><th className="w-12" />{table.rows.map((x, i) => <th key={String(x[0])} scope="col" className={head}>{dayName(i, 'short')}</th>)}</tr></thead>
            <tbody>{hours.map((x, k) => <tr key={x}><th scope="row" className="num pr-2 text-left text-[13px] font-medium text-muted">{cellText('hour', x, e)}</th>{table.rows.map((_, i) => cell(i, k))}</tr>)}</tbody>
          </>
        )}
      </table>
    </figure>
  );
}
