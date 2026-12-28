import { type CellEnv, type Period, REPORT_NAMES, reportFilters, type ReportName, type ReportQuery, REPORTS, zReportQuery } from '@ubipos/contracts';
import { useNavigate, useParams, useSearch } from '@tanstack/react-router';
import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { useFormat } from '../../lib/format.ts';
import { useSession } from '../../lib/session.ts';

export const MENU: { key: 'main' | 'sales' | 'money' | 'records'; items: ReportName[] }[] = [
  { key: 'main', items: ['overview'] },
  { key: 'sales', items: ['sales', 'products', 'categories', 'hours', 'tables', 'types', 'delivery'] },
  { key: 'money', items: ['payments', 'taxes', 'staff', 'corrections', 'profit'] },
  { key: 'records', items: ['stock', 'closures'] },
];
export type Search = Partial<Record<keyof ReportQuery, string>>;

/** Dönem ve süzgeçler adres çubuğunda durur: geri tuşu, yenileme ve paylaşılan bağlantı aynı raporu açar. */
export function useReport() {
  const { can } = useSession();
  const nav = useNavigate();
  const { report } = useParams({ strict: false }) as { report?: string };
  const search = useSearch({ strict: false }) as Search;
  const allowed = (n: ReportName) => can(REPORTS[n].perm) || (REPORTS[n].perm === 'reports.sales' && can('reports.financial'));
  const menu = MENU.map((g) => ({ ...g, items: g.items.filter(allowed) })).filter((g) => g.items.length);
  const name = REPORT_NAMES.includes(report as ReportName) && allowed(report as ReportName) ? (report as ReportName) : 'overview';
  const parsed = zReportQuery.safeParse(search);
  const q: ReportQuery = parsed.success ? parsed.data : { period: 'today' };
  const filters = reportFilters(name).filter((f) => f !== 'user' || can('reports.financial'));
  const go = (to: ReportName, patch: Search = {}, replace = false) => {
    const next = Object.fromEntries(Object.entries({ ...search, ...patch }).filter(([k, v]) => v && (['period', 'from', 'to'].includes(k) || (reportFilters(to) as readonly string[]).includes(k)))) as Search;
    // Tarihler yalnız özel aralıkta anlamlıdır.
    if ((next.period ?? 'today') !== 'custom') {
      delete next.from;
      delete next.to;
    }
    void nav({ to: `/reports/${to}` as never, search: next as never, replace });
  };
  const query = new URLSearchParams(Object.entries(q).filter(([k, v]) => v && (['period', 'from', 'to'].includes(k) || (filters as string[]).includes(k))) as [string, string][]).toString();
  return { name, q, query, filters, menu, period: q.period as Period, go, set: (patch: Search, replace = false) => go(name, patch, replace) };
}
export type ReportState = ReturnType<typeof useReport>;

/** Sunucudaki PDF ile aynı hücre yazımı. */
export function useCells(): CellEnv {
  const f = useFormat();
  const { t } = useTranslation('reports');
  return useMemo(() => ({ locale: f.locale, currency: f.currency, timeZone: f.timeZone ?? 'UTC', t: (key, params) => t(key, params as never) as unknown as string }), [f, t]);
}
