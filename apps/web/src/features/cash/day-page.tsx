import type { ClosureView, DaySummary, DayView } from '@ubipos/contracts';
import { newId } from '@ubipos/core';
import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import clsx from 'clsx';
import { Check, CircleAlert, MoonStar, Printer, TriangleAlert } from 'lucide-react';
import { type ReactNode, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { api } from '../../lib/api.ts';
import { useFormat } from '../../lib/format.ts';
import { useCommand } from '../../lib/hooks.ts';
import { toast } from '../../lib/toast.ts';
import { Button, Card, Checkbox, confirm, IconButton, Loading, Modal, Page } from '../../ui/index.ts';
import { FiscalRecords, useFiscal } from '../settings/fiscal-section.tsx';
import { Close } from './cash-page.tsx';
import { CashHeader, Sum } from './tabs.tsx';

/** Rehberli gün sonu: önce açık işler, sonra sayım, sonra tek düğme. */
export default function DayPage() {
  const { t } = useTranslation('cash');
  const f = useFormat();
  const { data: d } = useQuery({ queryKey: ['cash', 'day'], queryFn: () => api.get<DayView>('/cash/day') });
  const { data: cur } = useQuery({ queryKey: ['cash', 'current'], queryFn: () => api.get<{ denominations: number[] }>('/cash/current') });
  const { data: closures } = useQuery({ queryKey: ['cash', 'closures'], queryFn: () => api.get<ClosureView[]>('/cash/closures') });
  const [carry, setCarry] = useState(false);
  const [fiscal, setFiscal] = useState(false);
  const [count, setCount] = useState<DayView['sessions'][number] | null>(null);
  const [view, setView] = useState<ClosureView | null>(null);
  const [id, setId] = useState(newId);
  const close = useCommand(() => api.post<{ zNumber: number }>('/cash/day/close', { id, carryOpen: carry, print: true }), { refresh: [['cash'], ['bills'], ['reports']], onDone: (r) => { toast(t('dayClosed', { n: r.zNumber })); setId(newId()); setCarry(false); } });
  const print = useCommand((url: string) => api.post<{ printed: boolean }>(url), { onDone: (r) => toast(t(r.printed ? 'printing' : 'floor:noPrinter'), { tone: r.printed ? 'ok' : 'warn' }) });
  if (!d) return <Loading />;
  const openOnes = d.sessions.filter((s) => !s.closedAt);
  const orders = d.issues.openOrders;
  const ready = !openOnes.length && (!orders.length || carry);
  const s = d.summary;
  // Kasa hiç açılmadan alınan nakit; sayılacak kasa olmadığından kapanışı durdurmaz.
  const loose = d.sessions.length ? 0 : s.payments.filter((p) => p.kind === 'cash').reduce((a, p) => a + p.amount, 0);
  return (
    <>
      <CashHeader><Button icon={Printer} onClick={() => print.mutate('/cash/day/print')}><span className="max-sm:hidden">{t('interimDay')}</span></Button></CashHeader>
      <Page>
        <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)]">
          <Card className="overflow-hidden">
            <div className="px-5 pt-5 pb-3"><h2 className="text-xl font-extrabold">{t('dayTitle', { day: f.day(d.businessDate) })}</h2><p className="text-muted">{d.last ? t('since', { at: f.dateTime(d.fromAt) }) : t('firstDay')}</p></div>
            <ol className="divide-y divide-line border-y border-line">
              <Step ok={!orders.length} warn={carry} title={orders.length ? t('openOrders', { count: orders.length }) : t('noOpenOrders')}>
                {orders.length ? <><ul className="mb-2 flex flex-wrap gap-2">{orders.slice(0, 12).map((o) => <li key={o.id}><Link to="/order/$id" params={{ id: o.id }} className="flex h-10 items-center gap-2 rounded-ctl border border-line-strong px-3 font-semibold hover:bg-sunk">{o.title}<span className="num text-muted">{f.short(o.total)}</span></Link></li>)}{orders.length > 12 ? <li className="self-center text-muted">+{orders.length - 12}</li> : null}</ul><Checkbox checked={carry} onChange={setCarry} label={t('carry')} /></> : null}
              </Step>
              <Step ok={!openOnes.length && !loose} warn={!!loose} title={openOnes.length ? t('openSessions', { count: openOnes.length }) : loose ? t('looseCash', { amount: f.money(loose) }) : t('allCounted')}>
                {d.sessions.length ? <ul className="space-y-1.5">{d.sessions.map((x) => <li key={x.id} className="flex min-h-11 items-center gap-3"><span className="flex-1">{x.registerName}<span className="num ml-2 text-muted">{f.time(x.openedAt)}{x.closedAt ? `–${f.time(x.closedAt)}` : ''}</span></span>{x.closedAt ? <span className={clsx('num font-semibold', (x.counted ?? 0) < (x.expected ?? 0) ? 'text-coral-text' : 'text-green-text')}>{f.money((x.counted ?? 0) - (x.expected ?? 0))}</span> : <Button tone="primary" onClick={() => setCount(x)}>{t('countNow')}</Button>}</li>)}</ul> : null}
              </Step>
              {d.issues.courierCash ? <Step ok={false} warn title={t('courierCash', { amount: f.money(d.issues.courierCash) })}><Link to="/delivery" className="font-semibold text-primary-text underline underline-offset-2">{t('settleCouriers')}</Link></Step> : null}
              {d.issues.fiscalPending ? <Step ok={false} warn title={t('fiscalPending', { count: d.issues.fiscalPending })}><Button onClick={() => setFiscal(true)}>{t('common:alerts.look')}</Button></Step> : null}
              {d.issues.printProblems ? <Step ok={false} warn title={t('printProblems', { count: d.issues.printProblems })}><Link to={'/settings/printers' as never} className="font-semibold text-primary-text underline underline-offset-2">{t('common:alerts.look')}</Link></Step> : null}
            </ol>
            <div className="p-5"><Button tone="primary" size="lg" block icon={MoonStar} disabled={!ready} busy={close.isPending} onClick={async () => { if (await confirm(t('closeDayAsk'), { body: t('closeDayBody'), yes: t('closeDay'), tone: 'primary' })) close.mutate(); }}>{t('closeDay')}</Button>{ready ? null : <p className="mt-2 text-center text-sm text-muted">{t('notReady')}</p>}</div>
          </Card>
          <Card className="p-5"><h2 className="mb-1 font-bold">{t('soFar')}</h2><SummaryView s={s} /></Card>
        </div>
        {closures?.length ? (
          <section className="mt-6">
            <h2 className="mb-2 text-lg font-bold">{t('closures')}</h2>
            <ul className="divide-y divide-line overflow-hidden rounded-card border border-line bg-card">{closures.slice(0, 60).map((c) => <li key={c.id} className="flex items-center gap-1 pr-2"><button type="button" onClick={() => setView(c)} className="flex min-h-14 min-w-0 flex-1 items-center gap-4 px-4 text-left hover:bg-sunk"><span className="num w-14 font-bold">Z {c.zNumber}</span><span className="min-w-0 flex-1 truncate">{f.day(c.businessDate)}<span className="text-muted">{c.closedBy ? `, ${c.closedBy}` : ''}</span></span><span className="num text-lg font-bold">{f.money(c.summary.net)}</span></button><IconButton icon={Printer} label={t('common:print')} onClick={() => print.mutate(`/cash/closures/${c.id}/print`)} /></li>)}</ul>
          </section>
        ) : null}
      </Page>
      {fiscal && d.issues.fiscalPending ? <FiscalModal onClose={() => setFiscal(false)} /> : null}
      {count ? <CountModal id={count.id} name={count.registerName} denominations={cur?.denominations ?? []} onClose={() => setCount(null)} /> : null}
      {view ? <Modal open size="md" title={`Z ${view.zNumber}`} subtitle={`${f.dateTime(view.fromAt)} – ${f.dateTime(view.toAt)}`} onClose={() => setView(null)} footer={<Button icon={Printer} onClick={() => print.mutate(`/cash/closures/${view.id}/print`)}>{t('common:print')}</Button>}><SummaryView s={view.summary} /></Modal> : null}
    </>
  );
}
function FiscalModal({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation('fiscal');
  const { data } = useFiscal();
  return <Modal open size="md" title={t('pending.title')} onClose={onClose}>{data ? <FiscalRecords v={data} bare /> : <Loading />}</Modal>;
}
function CountModal({ id, name, denominations, onClose }: { id: string; name: string; denominations: number[]; onClose: () => void }) {
  const { data } = useQuery({ queryKey: ['cash', 'session', id], queryFn: () => api.get<{ expected: number }>(`/cash/sessions/${id}`) });
  return data ? <Close s={{ id, registerName: name, expected: data.expected }} denominations={denominations} onClose={onClose} /> : null;
}
function Step({ ok, warn, title, children }: { ok: boolean; warn?: boolean; title: string; children?: ReactNode }) {
  const Icon = ok ? Check : warn ? TriangleAlert : CircleAlert;
  return <li className="flex gap-3.5 px-5 py-3.5"><span className={clsx('grid size-8 shrink-0 place-items-center rounded-full', ok ? 'bg-green-soft text-green-text' : warn ? 'bg-amber-soft text-amber-text' : 'bg-coral-soft text-coral-text')}><Icon aria-hidden className="size-5" strokeWidth={2.5} /></span><div className="min-w-0 flex-1"><p className="mb-1.5 pt-1 font-bold">{title}</p>{children}</div></li>;
}
export function SummaryView({ s }: { s: DaySummary }) {
  const { t } = useTranslation('cash');
  const f = useFormat();
  return (
    <dl className="divide-y divide-line">
      <Sum label={t('gross')} value={f.money(s.gross)} />
      {s.discounts ? <Sum label={t('pos:discount')} value={`−${f.money(s.discounts)}`} /> : null}
      {s.comps ? <Sum label={t('pos:comp.badge')} value={`−${f.money(s.comps)}`} /> : null}
      {s.refunds ? <Sum label={t('refund')} value={`−${f.money(s.refunds)}`} /> : null}
      <Sum strong label={t('net')} value={f.money(s.net)} />
      {s.payments.map((p) => <Sum key={p.methodId} label={<>{p.name} <span className="num">({p.count})</span></>} value={f.money(p.amount)} />)}
      {s.taxes.map((x) => <Sum key={x.rateBp} label={t('taxAt', { rate: f.percent(x.rateBp) })} value={f.money(x.tax)} tone="muted" />)}
      {s.tips ? <Sum label={t('pos:tip')} value={f.money(s.tips)} /> : null}
      {s.voids ? <Sum label={t('voids')} value={f.money(s.voids)} tone="coral" /> : null}
      {s.expenses.map((e) => <Sum key={e.category} label={e.category || t('kind.expense')} value={`−${f.money(e.amount)}`} />)}
      <Sum label={t('billCount')} value={s.bills} />
      <Sum label={t('guestCount')} value={s.guests} />
      {s.bills ? <Sum label={t('avgBill')} value={f.money(Math.round(s.net / s.bills))} /> : null}
    </dl>
  );
}
