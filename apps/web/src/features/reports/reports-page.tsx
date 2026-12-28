import { type Cell, cellText, type DateRange, type DaySummary, GROUPINGS, PERIODS, rangeText, type ReportMeta, type ReportName, type ReportTable as Table, type ReportTile, type ReportView, resolvePeriod } from '@ubipos/contracts';
import { mulDiv, ORDER_TYPES } from '@ubipos/core';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import clsx from 'clsx';
import { ArrowDown, ArrowUp, ChartNoAxesColumn, Download, Printer } from 'lucide-react';
import { type ReactNode, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { api } from '../../lib/api.ts';
import { useCommand, useWide } from '../../lib/hooks.ts';
import { useCan } from '../../lib/session.ts';
import { toast } from '../../lib/toast.ts';
import { Button, Card, Empty, Failed, Input, Loading, Modal, Notice, Page, PageHeader, Segmented, Select } from '../../ui/index.ts';
import { SummaryView } from '../cash/day-page.tsx';
import { Heat, TimeChart } from './charts.tsx';
import { DownloadModal } from './download.tsx';
import { ReportTable } from './report-table.tsx';
import { type ReportState, type Search, useCells, useReport } from './state.ts';

/** Hangi olayda tazeleneceği; satış raporları her kapanan hesapta yenilenir. */
const TOPIC: Partial<Record<ReportName, string>> = { stock: 'stock', closures: 'cash' };
const HINTS = ['profit', 'stock', 'corrections', 'hours', 'payments'] as const;

function Periods({ s, meta, range }: { s: ReportState; meta: ReportMeta; range: DateRange }) {
  const { t } = useTranslation('reports');
  const wide = useWide();
  const options = PERIODS.map((value) => ({ value, label: t(`period.${value}`) }));
  // Özel aralık, o an görünen dönemden başlar.
  const pick = (period: (typeof PERIODS)[number]) => s.set({ period, ...(period === 'custom' ? { from: range.from, to: range.to } : {}) });
  const dates = s.period === 'custom' ? (
    <div className="flex min-w-0 flex-1 items-center gap-2 sm:flex-none">
      {(['from', 'to'] as const).map((k) => <Input key={k} type="date" aria-label={t(`period.${k}`)} className="min-w-0 sm:w-40" value={range[k]} min={meta.first ?? undefined} max={meta.today} onChange={(x) => x.target.value && s.set({ from: range.from, to: range.to, [k]: x.target.value }, true)} />)}
    </div>
  ) : null;
  if (wide) return <>{<Segmented label={t('period.label')} value={s.period} onChange={pick} options={options} />}{dates}</>;
  return <><Select label={t('period.label')} className="w-full" value={s.period} onChange={pick} options={options} />{dates}</>;
}
function Filters({ s, meta }: { s: ReportState; meta: ReportMeta }) {
  const { t } = useTranslation('reports');
  const set = (k: keyof Search) => (v: string) => s.set({ [k]: v });
  const style = 'min-w-36 flex-1 sm:w-52 sm:flex-none';
  return (
    <>
      {s.filters.includes('type') ? <Select label={t('filter.type')} className={style} value={s.q.type ?? ''} onChange={set('type')} options={[{ value: '', label: t('filter.allTypes') }, ...ORDER_TYPES.map((v) => ({ value: v as string, label: t(`common:type.${v}`) }))]} /> : null}
      {s.filters.includes('category') ? <Select label={t('filter.category')} className={clsx(style, 'max-sm:min-w-[186px]')} value={s.q.category ?? ''} onChange={set('category')} options={[{ value: '', label: t('filter.allCategories') }, ...meta.categories.map((c) => ({ value: c.id, label: c.name }))]} /> : null}
      {s.filters.includes('user') ? <Select label={t('filter.user')} className={style} value={s.q.user ?? ''} onChange={set('user')} options={[{ value: '', label: t('filter.allUsers') }, ...meta.users.map((u) => ({ value: u.id, label: u.name }))]} /> : null}
      {s.filters.includes('group') ? <Segmented className="max-sm:w-full" label={t('filter.group')} value={s.q.group ?? (s.name === 'taxes' ? 'month' : 'day')} onChange={(v) => s.set({ group: v })} options={GROUPINGS.map((value) => ({ value, label: t(`by.${value}`) }))} /> : null}
    </>
  );
}

function Tiles({ tiles }: { tiles: ReportTile[] }) {
  const { t } = useTranslation('reports');
  const e = useCells();
  return (
    <Card className="overflow-hidden">
      {/* Bölmeler ince çizgiyle ayrılır; tek kalan son bölme satırı doldurur. */}
      <dl className="-mr-px -mb-px flex flex-wrap">
        {tiles.map((x, i) => {
          const prev = x.prev ?? null;
          const change = x.value !== null && prev ? mulDiv(x.value - prev, 10_000, Math.abs(prev)) : null;
          const good = change === null || !change || !x.up ? null : change > 0 === (x.up === 'good');
          const Arrow = (change ?? 0) < 0 ? ArrowDown : ArrowUp;
          return (
            <div key={x.key} className={clsx('min-w-[148px] flex-1 border-r border-b border-line px-4 py-3.5', !i && tiles.length % 2 && 'max-sm:basis-full')}>
              <dt className="text-sm text-muted">{t(`tile.${x.key}`)}</dt>
              <dd className={clsx('num mt-0.5 font-bold', i ? 'text-xl' : tiles.length % 2 ? 'text-[26px] leading-8' : 'text-xl sm:text-[26px] sm:leading-8')}>{cellText(x.kind, x.value, e)}</dd>
              {change === null ? null : <dd className={clsx('mt-0.5 flex items-center gap-1 text-sm font-semibold', good === null ? 'text-muted' : good ? 'text-green-text' : 'text-coral-text')}>{change ? <Arrow aria-hidden className="size-4" strokeWidth={2.6} /> : null}<span className="num">{change > 0 ? '+' : ''}{cellText('percent', change, e)}</span></dd>}
            </div>
          );
        })}
      </dl>
    </Card>
  );
}
/** `quiet`: başlık sayfa adıyla aynıysa ekranda yinelenmez. */
function Block({ title, hint, end, quiet, children }: { title: string; hint?: string | undefined; end?: ReactNode; quiet?: boolean; children: ReactNode }) {
  return (
    <section className="min-w-0">
      <div className={clsx(quiet ? 'sr-only' : 'mb-2.5 flex min-h-9 flex-wrap items-center justify-between gap-x-4 gap-y-2')}><div className="min-w-0"><h2 className="text-lg font-bold">{title}</h2>{hint ? <p className="text-sm text-pretty text-muted">{hint}</p> : null}</div>{end}</div>
      {children}
    </section>
  );
}
/** Grafik ve sayıları: ikisi aynı yerde, düğmeyle değişir. */
function Figure({ table, chart, hint }: { table: Table; chart: ReactNode; hint?: string }) {
  const { t } = useTranslation('reports');
  const [mode, setMode] = useState<'chart' | 'table'>('chart');
  return (
    <Block title={t(`table.${table.key}`)} hint={hint} end={<Segmented size="sm" label={t('view.label')} value={mode} onChange={setMode} options={(['chart', 'table'] as const).map((value) => ({ value, label: t(`view.${value}`) }))} />}>
      {mode === 'chart' ? <Card className="p-4 sm:p-5">{chart}</Card> : <ReportTable table={table} />}
    </Block>
  );
}

function Closure({ id, row, onClose }: { id: string; row: Cell[]; onClose: () => void }) {
  const { t } = useTranslation('reports');
  const e = useCells();
  const canPrint = useCan('cash.day_close');
  const { data, error, refetch } = useQuery({ queryKey: ['cash', 'closure', id], queryFn: () => api.get<DaySummary>(`/reports/closures/${id}/summary`), staleTime: Number.POSITIVE_INFINITY });
  const print = useCommand(() => api.post(`/cash/closures/${id}/print`), { onDone: () => toast(t('closure.printing')) });
  return (
    <Modal open title={t('closure.title', { day: cellText('date', row[0] ?? null, e), n: row[2] })} onClose={onClose} footer={canPrint ? <Button icon={Printer} busy={print.isPending} onClick={() => print.mutate()}>{t('closure.print')}</Button> : undefined}>
      {data ? <SummaryView s={data} /> : error ? <Failed error={error} onRetry={() => void refetch()} /> : <Loading />}
    </Modal>
  );
}

function Report({ view, name }: { view: ReportView; name: ReportName }) {
  const { t } = useTranslation('reports');
  const e = useCells();
  const [closure, setClosure] = useState<{ id: string; row: Cell[] } | null>(null);
  const { chart } = view;
  const list = view.tables.filter((x) => !x.heat && !(name === 'overview' && x.key === chart?.table));
  const heat = view.tables.find((x) => x.heat);
  const source = chart ? view.tables.find((x) => x.key === chart.table) : undefined;
  const hint = HINTS.find((h) => h === name);
  const empty = !view.tables.length;
  const block = (x: Table) => <Block key={x.key} title={t(`table.${x.key}`)} quiet={t(`table.${x.key}`) === t(`name.${name}`)}><ReportTable table={x} onOpen={x.ids ? (id, row) => setClosure({ id, row }) : undefined} /></Block>;
  return (
    <div className="space-y-6">
      {view.training ? <Notice hue="amber">{t('training', { count: view.training })}</Notice> : null}
      {view.tiles.length ? (
        <div>
          <Tiles tiles={view.tiles} />
          {view.prev && view.tiles.some((x) => x.prev) ? <p className="mt-2 text-sm text-muted">{t(view.to === view.today ? 'comparedNow' : 'compared', { range: rangeText(view.prev, e) })}</p> : null}
        </div>
      ) : null}
      {hint && !empty ? <p className="text-pretty text-muted">{t(`hint.${hint}`)}</p> : null}
      {chart && source ? name === 'overview' ? <Figure table={source} chart={<TimeChart chart={chart} view={view} />} /> : <Card className="p-4 sm:p-5"><TimeChart chart={chart} view={view} /></Card> : null}
      {heat ? <Figure table={heat} hint={t('hint.grid')} chart={<Heat table={heat} />} /> : null}
      {name === 'overview' && list.length > 1 ? <div className="grid gap-6 xl:grid-cols-2 xl:items-start">{block(list[0] as Table)}<div className="grid min-w-0 gap-6">{list.slice(1).map(block)}</div></div> : list.map(block)}
      {empty ? <Empty icon={ChartNoAxesColumn} title={t('empty.title')} body={t('empty.body')} /> : null}
      {closure ? <Closure {...closure} onClose={() => setClosure(null)} /> : null}
    </div>
  );
}

export default function ReportsPage() {
  const { t } = useTranslation('reports');
  const e = useCells();
  const wide = useWide();
  const s = useReport();
  const [saving, setSaving] = useState(false);
  const meta = useQuery({ queryKey: ['reports', 'meta'], queryFn: () => api.get<ReportMeta>('/reports/meta'), staleTime: 60_000 });
  const range = meta.data ? resolvePeriod(s.q, meta.data.today) : null;
  // Kısa dönem her satışta, uzun dönem dakikada bir tazelenir; yıllık raporu her hesapta yeniden hesaplamanın yararı yoktur.
  const live = !!range && range.to === meta.data?.today && ['today', 'week', 'custom'].includes(s.period) && Date.parse(range.to) - Date.parse(range.from) <= 6 * 86_400_000;
  const { data, error, refetch, isPlaceholderData, isFetching } = useQuery({
    queryKey: [live ? (TOPIC[s.name] ?? 'billing') : 'reports', 'report', s.name, s.query], queryFn: () => api.get<ReportView>(`/reports/${s.name}?${s.query}`), placeholderData: keepPreviousData,
    ...(live ? {} : { staleTime: 60_000, ...(range?.to === meta.data?.today ? { refetchInterval: 60_000 } : {}) }),
  });
  const view = data?.name === s.name ? data : undefined;
  const failed = meta.error ?? (view && !isPlaceholderData ? null : error);
  const menu = (
    <nav aria-label={t('title')} className="space-y-4">
      {s.menu.map((g) => (
        <div key={g.key}>
          {g.key === 'main' ? null : <p className="mb-1.5 px-3 text-sm font-semibold text-muted">{t(`menu.${g.key}`)}</p>}
          <ul>{g.items.map((n) => (
            <li key={n}><Link to={`/reports/${n}` as never} search={(({ period, from, to }: Search) => ({ period, from, to })) as never} aria-current={n === s.name ? 'page' : undefined} className={clsx('flex h-11 items-center rounded-ctl px-3 font-semibold', n === s.name ? 'bg-primary-soft text-primary-text' : 'hover:bg-sunk')}><span className="truncate">{t(`name.${n}`)}</span></Link></li>
          ))}</ul>
        </div>
      ))}
    </nav>
  );
  return (
    <div className="flex min-h-0 flex-1">
      {wide ? <aside className="w-[236px] shrink-0 overflow-y-auto border-r border-line px-3 py-4"><h1 className="mb-4 px-3 text-[22px] font-extrabold tracking-[-0.01em]">{t('title')}</h1>{menu}</aside> : null}
      <div className="flex min-w-0 flex-1 flex-col">
        <PageHeader title={wide ? t(`name.${s.name}`) : t('title')} sub={range ? rangeText(range, e) : undefined}>
          <Button icon={Download} disabled={!view || !meta.data} onClick={() => setSaving(true)}>{t('download.open')}</Button>
        </PageHeader>
        <Page key={s.name}>
          <div className="max-w-6xl">
            {meta.data && range ? (
              <div className="mb-5 flex flex-wrap items-center gap-2 sm:gap-3">
                {wide ? null : <Select label={t('filter.report')} className="font-semibold" value={s.name} onChange={(n) => s.go(n)} options={s.menu.flatMap((g) => g.items).map((value) => ({ value, label: t(`name.${value}`) }))} />}
                <Periods s={s} meta={meta.data} range={range} />
                <Filters s={s} meta={meta.data} />
              </div>
            ) : null}
            {failed ? <Failed error={failed} onRetry={() => void (meta.error ? meta : { refetch }).refetch()} /> : view ? <div aria-busy={isPlaceholderData} className={clsx('transition-opacity', isPlaceholderData && isFetching && 'opacity-55')}><Report view={view} name={s.name} /></div> : <Loading />}
          </div>
        </Page>
      </div>
      {saving && view && meta.data ? <DownloadModal view={view} query={s.query} meta={meta.data} onClose={() => setSaving(false)} /> : null}
    </div>
  );
}
