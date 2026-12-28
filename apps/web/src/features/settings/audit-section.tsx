import type { UserView } from '@ubipos/contracts';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { FileClock } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { api } from '../../lib/api.ts';
import { type Format, useFormat } from '../../lib/format.ts';
import { useSession } from '../../lib/session.ts';
import { Button, Chip, Empty, Input, Loading, Select } from '../../ui/index.ts';

interface Entry { seq: number; at: number; userName: string | null; approverName: string | null; action: string; entityId: string | null; details: Record<string, unknown> | null }
/** Süzgeç düğmeleri; her biri eylem adının başına bakar. */
const GROUPS = {
  money: ['bill.', 'payment.', 'cash.', 'day.', 'drawer.', 'customer.', 'fiscal.'],
  cancels: ['line.', 'order.cancel', 'order.discount', 'bill.refund', 'payment.', 'print.cancel'],
  orders: ['order.', 'line.', 'ticket.', 'table.'],
  menu: ['product.', 'category.', 'modifier_group.', 'layout.', 'catalog.', 'station.', 'stock.'],
  system: ['settings.', 'printer.', 'user.', 'role.', 'device.', 'backup.', 'system.', 'payment_method.', 'area.', 'floor.'],
} as const;
type Group = keyof typeof GROUPS;
const MONEY = new Set(['amount', 'total', 'expected', 'counted', 'difference', 'net']);
const FIELDS = ['number', 'table', 'name', 'line', 'title', 'qty', 'from', 'to', 'count', 'tables', 'amount', 'total', 'expected', 'counted', 'difference', 'net', 'z', 'method', 'category', 'changed', 'created', 'updated', 'role', 'host', 'reason', 'note'];
const PAGE = 60;

function useDescribe(f: Format) {
  const { t } = useTranslation('settings');
  return (d: Record<string, unknown> | null) => FIELDS.flatMap((k) => {
    const v = d?.[k];
    if (v === undefined || v === null || v === '' || typeof v === 'object') return [];
    const text = typeof v === 'number' ? (MONEY.has(k) ? f.money(v) : k === 'qty' ? f.qty(v) : String(v)) : String(v);
    return [{ k, text: `${t(`audit.field.${k}`)}: ${text}` }];
  });
}

export default function AuditSection() {
  const { t } = useTranslation('settings');
  const f = useFormat();
  const { can } = useSession();
  const describe = useDescribe(f);
  const [group, setGroup] = useState<Group | 'all'>('all');
  const [user, setUser] = useState('');
  const [range, setRange] = useState({ from: '', to: '' });
  const users = useQuery({ queryKey: ['users'], queryFn: () => api.get<UserView[]>('/users'), enabled: can('users.manage') });
  const q = useInfiniteQuery({
    queryKey: ['audit', group, user, range], initialPageParam: 0, staleTime: 0,
    queryFn: ({ pageParam }) => {
      const p = new URLSearchParams({ limit: String(PAGE), ...(pageParam ? { before: String(pageParam) } : {}), ...(group === 'all' ? {} : { action: GROUPS[group].join(',') }), ...(user ? { user } : {}), ...(range.from ? { from: range.from } : {}), ...(range.to ? { to: range.to } : {}) });
      return api.get<Entry[]>(`/audit?${p}`);
    },
    getNextPageParam: (last) => (last.length === PAGE ? last.at(-1)?.seq : undefined),
  });
  const rows = q.data?.pages.flat() ?? [];
  return (
    <>
      <p className="mb-4 text-[15px] text-pretty text-muted">{t('audit.hint')}</p>
      <div className="mb-3 flex flex-wrap gap-2">{(['all', ...Object.keys(GROUPS)] as (Group | 'all')[]).map((g) => <Chip key={g} on={g === group} onClick={() => setGroup(g)}>{t(`audit.group.${g}`)}</Chip>)}</div>
      <div className="mb-4 grid grid-cols-2 gap-2.5 sm:grid-cols-3">
        {users.data ? <Select className="col-span-2 sm:col-span-1" label={t('audit.who')} value={user} onChange={setUser} options={[{ value: '', label: t('audit.everyone') }, ...users.data.map((u) => ({ value: u.id, label: u.name }))]} /> : null}
        <Input type="date" aria-label={t('audit.from')} title={t('audit.from')} value={range.from} max={range.to || undefined} onChange={(e) => setRange({ ...range, from: e.target.value })} />
        <Input type="date" aria-label={t('audit.to')} title={t('audit.to')} value={range.to} min={range.from || undefined} onChange={(e) => setRange({ ...range, to: e.target.value })} />
      </div>
      {q.isPending ? <Loading /> : !rows.length ? <Empty icon={FileClock} title={t('audit.empty')} /> : (
        <ol className="divide-y divide-line overflow-hidden rounded-card border border-line bg-card">
          {rows.map((r) => (
            <li key={r.seq} className="flex gap-4 px-4 py-3">
              <time className="num w-24 shrink-0 pt-0.5 text-sm text-muted">{f.dateTime(r.at)}</time>
              <div className="min-w-0 flex-1">
                <p className="font-semibold">{t(`audit.action.${r.action}`, { defaultValue: r.action })}</p>
                <p className="text-[15px] break-words text-muted">{describe(r.details).map((x) => x.text).join(' · ')}</p>
              </div>
              <p className="max-w-32 shrink-0 text-right text-sm"><span className="font-medium">{r.userName ?? t('audit.program')}</span>{r.approverName ? <span className="block text-muted">{t('audit.approved', { name: r.approverName })}</span> : null}</p>
            </li>
          ))}
        </ol>
      )}
      {q.hasNextPage ? <Button block className="mt-3" busy={q.isFetchingNextPage} onClick={() => void q.fetchNextPage()}>{t('common:more')}</Button> : null}
    </>
  );
}
