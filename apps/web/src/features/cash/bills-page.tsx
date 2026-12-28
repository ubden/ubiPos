import type { BillSummary, BillView } from '@ubipos/contracts';
import { newId, sum } from '@ubipos/core';
import { useQuery } from '@tanstack/react-query';
import clsx from 'clsx';
import { ArrowRight, Minus, Plus, Printer, ReceiptText, RefreshCw, Undo2 } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { api } from '../../lib/api.ts';
import { useFormat } from '../../lib/format.ts';
import { useCommand, useDebounced } from '../../lib/hooks.ts';
import { useSettings } from '../../lib/session.ts';
import { toast } from '../../lib/toast.ts';
import { Badge, Button, Chip, Empty, IconButton, Input, Loading, Modal, Page, SearchInput } from '../../ui/index.ts';
import { METHOD_ICON, useMethods } from '../pos/pay.tsx';
import { CashHeader, Sum } from './tabs.tsx';

export default function BillsPage() {
  const { t } = useTranslation('cash');
  const f = useFormat();
  const [q, setQ] = useState('');
  const [date, setDate] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const needle = useDebounced(q.trim(), 200);
  const { data } = useQuery({ queryKey: ['bills', 'list', needle, date], queryFn: () => api.get<BillSummary[]>(`/bills?${new URLSearchParams({ ...(needle ? { q: needle } : {}), ...(date ? { date } : {}) })}`), placeholderData: (o) => o });
  return (
    <>
      <CashHeader><Input type="date" aria-label={t('date')} value={date} onChange={(e) => setDate(e.target.value)} className="!w-40" /><SearchInput value={q} onChange={setQ} placeholder={t('searchBill')} className="w-full sm:w-72" /></CashHeader>
      <Page>
        {!data ? <Loading /> : data.length ? (
          <ul className="overflow-hidden rounded-card border border-line bg-card divide-y divide-line">
            {data.map((b) => (
              <li key={b.id}>
                <button type="button" onClick={() => setOpen(b.id)} className="grid min-h-16 w-full grid-cols-[64px_minmax(0,1fr)_auto] items-center gap-3 px-4 py-2.5 text-left hover:bg-sunk sm:grid-cols-[64px_minmax(0,1.2fr)_minmax(0,1.4fr)_auto]">
                  <span className="num text-muted">{f.time(b.closedAt ?? b.createdAt)}</span>
                  <span className="min-w-0"><span className="block truncate font-bold">{b.tableName ? t('floor:table', { name: b.tableName }) : t(`common:type.${b.orderType}`)}</span><span className="num block text-sm text-muted">{b.number ? t('billNo', { n: b.number }) : `#${b.orderNumber}`}</span></span>
                  <span className="truncate text-muted max-sm:hidden">{b.methods.join(', ')}{b.userName ? `, ${b.userName}` : ''}</span>
                  <span className="flex items-center gap-2 justify-self-end">{b.kind === 'refund' ? <Badge hue="coral">{t('refund')}</Badge> : b.status === 'refunded' ? <Badge hue="coral">{t('refunded')}</Badge> : b.status === 'open' ? <Badge hue="amber">{t('partial')}</Badge> : null}<span className={clsx('num min-w-24 text-right text-lg font-bold', b.total < 0 && 'text-coral-text')}>{f.money(b.total)}</span></span>
                </button>
              </li>
            ))}
          </ul>
        ) : <Empty icon={ReceiptText} title={needle || date ? t('noBillFound') : t('noBills')} />}
      </Page>
      {open ? <BillPanel id={open} onClose={() => setOpen(null)} onOpen={setOpen} /> : null}
    </>
  );
}
export function BillPanel({ id, onClose, onOpen }: { id: string; onClose: () => void; onOpen: (id: string) => void }) {
  const { t } = useTranslation('cash');
  const f = useFormat();
  const { data: b } = useQuery({ queryKey: ['bills', id], queryFn: () => api.get<BillView>(`/bills/${id}`) });
  const [refunding, setRefunding] = useState(false);
  const [changing, setChanging] = useState<BillView['payments'][number] | null>(null);
  const methods = useMethods();
  const print = useCommand(() => api.post<{ printed: boolean }>(`/bills/${id}/print`), { onDone: (r) => toast(t(r.printed ? 'pos:receiptPrinting' : 'floor:noPrinter'), { tone: r.printed ? 'ok' : 'warn' }) });
  const change = useCommand((methodId: string) => api.post(`/bills/${id}/payments/${changing?.id}/change`, { id: newId(), methodId, reason: '' }), { refresh: [['bills'], ['cash']], onDone: () => { setChanging(null); toast(t('methodChanged')); } });
  if (!b) return <Modal open side onClose={onClose} title="…"><Loading /></Modal>;
  const left = b.lines.some((l) => l.qty - l.refundedQty > 0);
  const reversed = new Set(b.payments.filter((p) => p.amount < 0).map((p) => `${p.methodId}:${-p.amount}`));
  return (
    <Modal open side onClose={onClose} title={b.kind === 'refund' ? t('refundNo', { n: b.number }) : b.number ? t('billNo', { n: b.number }) : t('openBill')} subtitle={[b.tableName ? t('floor:table', { name: b.tableName }) : t(`common:type.${b.orderType}`), f.dateTime(b.closedAt ?? b.createdAt), b.userName].filter(Boolean).join(', ')}
      footer={<>{b.kind === 'sale' && b.status !== 'open' && left ? <Button size="lg" icon={Undo2} onClick={() => setRefunding(true)}>{t('refundAction')}</Button> : null}<Button size="lg" tone="primary" className="flex-1" icon={Printer} busy={print.isPending} onClick={() => print.mutate()}>{t('common:print')}</Button></>}>
      {b.training ? <Badge hue="amber" className="mb-3">{t('common:status.training')}</Badge> : null}
      {b.reason ? <p className="mb-3 text-muted">{b.reason}</p> : null}
      <ul className="divide-y divide-line">{b.lines.map((l) => <li key={l.id} className="flex items-baseline gap-3 py-2.5"><span className="num w-8 font-bold">{f.qty(l.qty)}</span><span className="min-w-0 flex-1"><span className="font-semibold">{l.name}</span>{l.portionName ? <span className="text-muted">, {l.portionName}</span> : null}{l.refundedQty ? <Badge hue="coral" className="ml-2">{t('refundedN', { n: f.qty(l.refundedQty) })}</Badge> : null}{l.comp ? <Badge hue="teal" className="ml-2">{t('pos:comp.badge')}</Badge> : null}</span><span className="num font-semibold">{f.plain(l.total)}</span></li>)}</ul>
      <dl className="mt-2 border-t border-line">
        {b.discount ? <><Sum label={t('pos:subtotal')} value={f.money(b.subtotal)} /><Sum label={t('pos:discount')} value={`−${f.money(b.discount)}`} /></> : null}
        <Sum strong label={t('total')} value={f.money(b.total)} />
        {b.taxes.map((x) => <Sum key={x.rateBp} label={t('taxAt', { rate: f.percent(x.rateBp) })} value={f.money(x.tax)} tone="muted" />)}
      </dl>
      <h3 className="mt-5 mb-1 font-bold">{t('payments')}</h3>
      <ul className="divide-y divide-line">{b.payments.map((p) => {
        const Icon = METHOD_ICON[p.kind as keyof typeof METHOD_ICON] ?? ReceiptText;
        const canChange = p.amount > 0 && b.kind === 'sale' && !reversed.has(`${p.methodId}:${p.amount}`) && p.kind !== 'account';
        return <li key={p.id} className="flex min-h-14 items-center gap-3 py-1.5"><Icon aria-hidden className="size-6 text-muted" /><span className="min-w-0 flex-1"><span className="font-semibold">{p.methodName}</span><span className="num block text-sm text-muted">{f.time(p.at)}{p.change ? `, ${t('pos:change')} ${f.money(p.change)}` : ''}{p.tip ? `, ${t('pos:tip')} ${f.money(p.tip)}` : ''}</span></span><span className={clsx('num text-lg font-bold', p.amount < 0 && 'text-coral-text')}>{f.money(p.amount)}</span>{canChange ? <IconButton icon={RefreshCw} label={t('changeMethod')} onClick={() => setChanging(p)} /> : null}</li>;
      })}</ul>
      {b.refunds.map((r) => <button key={r.id} type="button" onClick={() => onOpen(r.id)} className="mt-3 flex min-h-12 w-full items-center gap-3 rounded-ctl bg-coral-soft px-4 font-semibold text-coral-text"><Undo2 aria-hidden className="size-5" /><span className="flex-1 text-left">{t('refundNo', { n: r.number })}</span><span className="num">{f.money(r.total)}</span><ArrowRight aria-hidden className="size-5" /></button>)}
      {b.refundOfId ? <Button className="mt-3" onClick={() => onOpen(b.refundOfId as string)}>{t('originalBill')}</Button> : null}
      {refunding ? <Refund b={b} onClose={() => setRefunding(false)} onDone={(x) => { setRefunding(false); onOpen(x); }} /> : null}
      {changing ? <Modal open size="sm" title={t('changeMethod')} subtitle={t('changeMethodHint', { from: changing.methodName })} onClose={() => setChanging(null)}><div className="grid gap-2">{methods.filter((m) => m.id !== changing.methodId && m.kind !== 'account' && m.kind !== 'platform').map((m) => <Button key={m.id} size="lg" icon={METHOD_ICON[m.kind]} disabled={change.isPending} onClick={() => change.mutate(m.id)}>{m.name}</Button>)}</div></Modal> : null}
    </Modal>
  );
}
function Refund({ b, onClose, onDone }: { b: BillView; onClose: () => void; onDone: (id: string) => void }) {
  const { t } = useTranslation('cash');
  const f = useFormat();
  const { voidReasons } = useSettings().orders;
  const lines = b.lines.map((l) => ({ ...l, max: l.qty - l.refundedQty })).filter((l) => l.max > 0);
  const [pick, setPick] = useState<Record<string, number>>(() => Object.fromEntries(lines.map((l) => [l.id, l.max])));
  const methods = useMethods().filter((m) => m.kind !== 'platform' && (m.kind !== 'account' || b.customer));
  const [method, setMethod] = useState(b.payments[0]?.methodId ?? '');
  const [reason, setReason] = useState('');
  const [id] = useState(newId);
  const amount = sum(lines.map((l) => Math.round((l.total * (pick[l.id] ?? 0)) / l.qty)));
  const all = lines.every((l) => pick[l.id] === l.max && l.refundedQty === 0) && lines.length === b.lines.length;
  const save = useCommand(() => api.post<BillView>(`/bills/${b.id}/refund`, { id, methodId: method, reason: reason.trim(), ...(all ? {} : { lines: Object.entries(pick).filter(([, q]) => q > 0).map(([x, qty]) => ({ id: x, qty })) }) }), { refresh: [['bills'], ['cash']], onDone: (r) => { toast(t('refundDone')); onDone(r.id); } });
  return (
    <Modal open onClose={onClose} title={t('refundTitle')} subtitle={t('refundHint')} size="md" footer={<Button tone="coral" size="lg" block disabled={!amount || !method || !reason.trim()} busy={save.isPending} onClick={() => save.mutate()}>{t('refundYes')}<span className="num">{f.money(all ? b.total : amount)}</span></Button>}>
      <ul className="-mt-3 divide-y divide-line">{lines.map((l) => {
        const q = pick[l.id] ?? 0;
        const step = l.max % 1000 === 0 ? 1000 : l.max;
        const set = (v: number) => setPick({ ...pick, [l.id]: Math.min(l.max, Math.max(0, v)) });
        return <li key={l.id} className={clsx('flex items-center gap-2 py-2', !q && 'opacity-55')}><span className="min-w-0 flex-1 font-semibold">{l.name}</span><IconButton icon={Minus} label={t('pos:less')} disabled={!q} onClick={() => set(q - step)} /><span className="num w-14 text-center text-lg font-bold">{f.qty(q)}/{f.qty(l.max)}</span><IconButton icon={Plus} label={t('pos:moreQty')} disabled={q >= l.max} onClick={() => set(q + step)} /></li>;
      })}</ul>
      <h3 className="mt-4 mb-2 text-sm font-semibold">{t('refundWith')}</h3>
      <div className="flex flex-wrap gap-2">{methods.map((m) => <Chip key={m.id} on={m.id === method} onClick={() => setMethod(m.id)}>{m.name}</Chip>)}</div>
      <h3 className="mt-4 mb-2 text-sm font-semibold">{t('common:reason')}</h3>
      <div className="mb-2 flex flex-wrap gap-2">{voidReasons.map((r) => <Chip key={r} on={r === reason} onClick={() => setReason(r)}>{r}</Chip>)}</div>
      <Input value={reason} maxLength={200} placeholder={t('common:otherReason')} aria-label={t('common:reason')} onChange={(e) => setReason(e.target.value)} />
    </Modal>
  );
}
