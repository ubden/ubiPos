import type { StockDocumentKind, StockDocumentSummary, StockDocumentView } from '@ubipos/contracts';
import { newId } from '@ubipos/core';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import clsx from 'clsx';
import { ArrowRight, FileStack, Undo2 } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { api } from '../../lib/api.ts';
import { useFormat } from '../../lib/format.ts';
import { useCommand } from '../../lib/hooks.ts';
import { useCan } from '../../lib/session.ts';
import { toast } from '../../lib/toast.ts';
import { Badge, Button, Chip, confirm, Empty, Failed, Loading, Modal, Page } from '../../ui/index.ts';
import { refresh } from './data.ts';
import { useMeasure } from './measure.tsx';

const KINDS: StockDocumentKind[] = ['purchase', 'waste', 'count', 'transfer'];
const PAGE = 50;
const place = (d: StockDocumentSummary) => (d.targetName ? `${d.warehouseName} → ${d.targetName}` : d.warehouseName);

export function DocumentsTab({ onOpen }: { onOpen: (id: string) => void }) {
  const { t } = useTranslation('stock');
  const f = useFormat();
  const [kind, setKind] = useState<StockDocumentKind | 'all'>('all');
  const q = useInfiniteQuery({
    queryKey: ['stock', 'documents', kind], initialPageParam: 0,
    queryFn: ({ pageParam }) => api.get<StockDocumentSummary[]>(`/stock/documents?${new URLSearchParams({ ...(kind === 'all' ? {} : { kind }), ...(pageParam ? { before: String(pageParam) } : {}) })}`),
    getNextPageParam: (last) => (last.length === PAGE ? last.at(-1)?.at : undefined),
  });
  const rows = q.data?.pages.flat() ?? [];
  return (
    <Page className="pt-4">
      <div className="mx-auto max-w-4xl">
        <div className="mb-4 flex flex-wrap gap-2">{(['all', ...KINDS] as const).map((k) => <Chip key={k} className="!min-h-11" on={k === kind} onClick={() => setKind(k)}>{t(k === 'all' ? 'common:all' : `kind.${k}`)}</Chip>)}</div>
        {q.isPending ? <Loading /> : q.error ? <Failed error={q.error} onRetry={() => void q.refetch()} /> : rows.length ? (
          <ul className="divide-y divide-line overflow-hidden rounded-card border border-line bg-card">
            {rows.map((d) => (
              <li key={d.id}>
                <button type="button" onClick={() => onOpen(d.id)} className="flex min-h-16 w-full items-center gap-4 px-4 py-2.5 text-left hover:bg-sunk">
                  <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-center gap-x-2"><span className="font-bold">{t(`kind.${d.kind}`)}</span><span className="num text-muted">{d.number}</span>{d.reversesId ? <Badge hue="coral">{t('document.reversal')}</Badge> : d.reversedById ? <Badge>{t('document.reversed')}</Badge> : null}</span>
                    <span className="block truncate text-[15px] text-muted">{[d.supplierName ?? (d.kind === 'waste' ? d.reason : place(d)), d.names.join(', ') + (d.lineCount > d.names.length ? ` +${d.lineCount - d.names.length}` : '')].filter(Boolean).join(' · ')}</span>
                  </span>
                  <span className="num shrink-0 text-right"><span className={clsx('block font-semibold', d.total < 0 && 'text-coral-text', d.reversedById && 'line-through opacity-60')}>{d.kind === 'transfer' ? '' : f.money(d.total)}</span><span className="block text-sm text-muted">{f.dateTime(d.at)}</span></span>
                </button>
              </li>
            ))}
          </ul>
        ) : <Empty icon={FileStack} title={t('document.none')} body={t('document.noneBody')} />}
        {q.hasNextPage ? <Button block className="mt-3" busy={q.isFetchingNextPage} onClick={() => void q.fetchNextPage()}>{t('common:more')}</Button> : null}
      </div>
    </Page>
  );
}

export function DocumentPanel({ id, onClose, onOpen }: { id: string; onClose: () => void; onOpen: (id: string) => void }) {
  const { t } = useTranslation('stock');
  const f = useFormat();
  const m = useMeasure();
  const canManage = useCan('stock.manage');
  const [cancelId] = useState(newId);
  const { data: d, error, refetch } = useQuery({ queryKey: ['stock', 'document', id], queryFn: () => api.get<StockDocumentView>(`/stock/documents/${id}`) });
  const reverse = useCommand(() => api.post(`/stock/documents/${id}/reverse`, { id: cancelId }), { refresh, onDone: () => { toast(t('document.cancelled')); onClose(); } });
  if (!d) return <Modal open side title="…" onClose={onClose}>{error ? <Failed error={error} onRetry={() => void refetch()} /> : <Loading />}</Modal>;
  const ask = async () => (await confirm(t('document.ask', { kind: t(`kind.${d.kind}`), n: d.number }), { body: t('document.askBody'), yes: t('document.cancel') })) && reverse.mutate();
  const other = d.reversesId ?? d.reversedById;
  const info = [[t('supplier'), d.supplierName], [t('purchase.invoiceNo'), d.invoiceNo], [t('warehouse'), place(d)], [t(d.kind === 'waste' ? 'common:reason' : 'common:note'), d.reason], [t('document.by'), d.userName]].filter(([, v]) => v);
  return (
    <Modal open side title={`${t(`kind.${d.kind}`)} ${d.number}`} subtitle={f.dateTime(d.at)} onClose={onClose} {...(canManage && !other ? { footer: <Button icon={Undo2} busy={reverse.isPending} onClick={() => void ask()}>{t('document.cancel')}</Button> } : {})}>
      {other ? <button type="button" onClick={() => onOpen(other)} className="mb-4 flex min-h-12 w-full items-center gap-3 rounded-ctl bg-coral-soft px-4 text-left font-semibold text-coral-text"><Undo2 aria-hidden className="size-5 shrink-0" /><span className="flex-1">{t(d.reversesId ? 'document.isReversal' : 'document.isReversed')}</span><ArrowRight aria-hidden className="size-5 shrink-0 rtl:rotate-180" /></button> : null}
      <dl className="mb-4 space-y-1">{info.map(([k, v]) => <div key={k} className="flex justify-between gap-4"><dt className="text-muted">{k}</dt><dd className="min-w-0 text-right font-medium break-words">{v}</dd></div>)}</dl>
      <ul className="divide-y divide-line border-y border-line">
        {d.lines.map((l) => {
          const diff = l.expected === null ? 0 : l.qty - l.expected;
          return (
            <li key={l.id} className="flex items-baseline gap-3 py-2.5">
              <span className="min-w-0 flex-1"><span className="font-semibold break-words">{l.name}</span>{l.expected === null ? null : <span className="num block text-sm text-muted">{t('count.line', { counted: m.show(l.qty, l.unit), expected: m.show(l.expected, l.unit) })}</span>}</span>
              <span className="shrink-0 text-right">{l.expected === null ? <span className="num font-semibold">{m.show(l.qty, l.unit)}</span> : <span className={clsx('num font-semibold', diff < 0 && 'text-coral-text')}>{diff ? m.delta(diff, l.unit) : t('count.same')}</span>}{d.kind === 'transfer' || (d.kind === 'count' && !diff) ? null : <span className="num block text-sm text-muted">{f.money(l.cost)}</span>}</span>
            </li>
          );
        })}
      </ul>
      {d.kind === 'transfer' ? null : <p className="flex items-baseline justify-between gap-4 py-3 text-lg font-bold"><span>{t(d.kind === 'count' ? 'count.value' : 'total')}</span><span className={clsx('num', d.total < 0 && 'text-coral-text')}>{f.money(d.total)}</span></p>}
    </Modal>
  );
}
