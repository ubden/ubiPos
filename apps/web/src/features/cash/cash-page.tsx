import type { SessionView } from '@ubipos/contracts';
import { newId, sum } from '@ubipos/core';
import { useQuery } from '@tanstack/react-query';
import { ArrowDownToLine, ArrowUpFromLine, Inbox, Landmark, LockKeyhole, Printer, ReceiptText, Wallet } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { api } from '../../lib/api.ts';
import { useFormat } from '../../lib/format.ts';
import { useCommand } from '../../lib/hooks.ts';
import { useSession } from '../../lib/session.ts';
import { toast } from '../../lib/toast.ts';
import { Button, Card, Chip, Empty, Field, Input, Loading, Modal, MoneyInput, MoneyPad, NumberInput, Page, Segmented } from '../../ui/index.ts';
import { CashHeader, Sum } from './tabs.tsx';

interface Current { session: SessionView | null; denominations: number[] }
interface Register { id: string; name: string; sessionId: string | null }
type Kind = 'expense' | 'in' | 'out' | 'bank';
const KINDS = { expense: ReceiptText, in: ArrowDownToLine, out: ArrowUpFromLine, bank: Landmark } as const;
const refresh = [['cash']];

export default function CashPage() {
  const { t } = useTranslation('cash');
  const f = useFormat();
  const { can } = useSession();
  const { data } = useQuery({ queryKey: ['cash', 'current'], queryFn: () => api.get<Current>('/cash/current') });
  const [dialog, setDialog] = useState<Kind | 'close' | null>(null);
  const drawer = useCommand(() => api.post('/drawer', {}), { onDone: () => toast(t('drawerOpened')) });
  const print = useCommand((id: string) => api.post<{ printed: boolean }>(`/cash/sessions/${id}/print`), { onDone: (r) => toast(t(r.printed ? 'printing' : 'floor:noPrinter'), { tone: r.printed ? 'ok' : 'warn' }) });
  if (!data) return <Loading />;
  const s = data.session;
  if (!s) return <><CashHeader />{can('cash.session') ? <Open /> : <Empty icon={LockKeyhole} title={t('closed')} body={t('closedBody')} />}</>;
  const c = s.summary.cash;
  return (
    <>
      <CashHeader>
        <Button icon={Inbox} busy={drawer.isPending} onClick={() => drawer.mutate()}><span className="max-sm:hidden">{t('openDrawer')}</span></Button>
        {can('cash.session') ? <><Button icon={Printer} onClick={() => print.mutate(s.id)}><span className="max-sm:hidden">{t('interim')}</span></Button><Button tone="primary" icon={LockKeyhole} onClick={() => setDialog('close')}>{t('close')}</Button></> : null}
      </CashHeader>
      <Page>
        <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
          <Card className="p-5">
            <p className="text-muted">{s.registerName}, {t('openedBy', { name: s.openedBy ?? '', at: f.dateTime(s.openedAt) })}</p>
            <p className="mt-4 font-medium text-muted">{t('expected')}</p>
            <p className="num text-[52px] leading-none font-bold tracking-[-0.02em]">{f.money(c.expected)}</p>
            <dl className="mt-5 divide-y divide-line">
              <Sum label={t('opening')} value={f.money(c.opening)} />
              <Sum label={t('cashSales')} value={f.money(c.sales)} />
              {c.tips ? <Sum label={t('cashTips')} value={f.money(c.tips)} /> : null}
              {c.accountPayments ? <Sum label={t('accountPayments')} value={f.money(c.accountPayments)} /> : null}
              {c.courier ? <Sum label={t('kind.courier')} value={f.money(c.courier)} /> : null}
              {c.in ? <Sum label={t('kind.in')} value={f.money(c.in)} /> : null}
              {c.expenses ? <Sum label={t('kind.expense')} value={`−${f.money(c.expenses)}`} /> : null}
              {c.out ? <Sum label={t('kind.out')} value={`−${f.money(c.out)}`} /> : null}
              {c.bank ? <Sum label={t('kind.bank')} value={`−${f.money(c.bank)}`} /> : null}
            </dl>
          </Card>
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
              {(Object.keys(KINDS) as Kind[]).map((k) => {
                const Icon = KINDS[k];
                return <button key={k} type="button" onClick={() => setDialog(k)} className="flex min-h-24 flex-col justify-between rounded-card border border-line bg-card p-3.5 text-left font-semibold hover:bg-sunk"><Icon aria-hidden className="size-6 text-muted" />{t(`kind.${k}`)}</button>;
              })}
            </div>
            <Card className="p-5">
              <h2 className="mb-1 font-bold">{t('allPayments')}</h2>
              {s.summary.payments.length ? <dl className="divide-y divide-line">{s.summary.payments.map((p) => <Sum key={p.methodId} label={<>{p.name} <span className="num">({p.count})</span></>} value={f.money(p.amount)} />)}<Sum strong label={t('total')} value={f.money(sum(s.summary.payments.map((p) => p.amount)))} /></dl> : <p className="py-3 text-muted">{t('noSales')}</p>}
            </Card>
            {s.movements.length ? (
              <Card className="p-5">
                <h2 className="mb-1 font-bold">{t('movements')}</h2>
                <ul className="divide-y divide-line">{s.movements.map((m) => <li key={m.id} className="flex items-baseline gap-3 py-2.5"><span className="num text-muted">{f.time(m.at)}</span><span className="min-w-0 flex-1"><span className="font-semibold">{m.category || t(`kind.${m.kind}`)}</span><span className="block truncate text-sm text-muted">{[m.note, m.userName].filter(Boolean).join(', ')}</span></span><span className="num text-[17px] font-semibold">{m.kind === 'in' || m.kind === 'courier' ? '+' : '−'}{f.money(m.amount)}</span></li>)}</ul>
              </Card>
            ) : null}
          </div>
        </div>
      </Page>
      {dialog === 'close' ? <Close s={s} denominations={data.denominations} onClose={() => setDialog(null)} /> : dialog ? <Movement kind={dialog} sessionId={s.id} onClose={() => setDialog(null)} /> : null}
    </>
  );
}
function Open() {
  const { t } = useTranslation('cash');
  const f = useFormat();
  const { data } = useQuery({ queryKey: ['cash', 'registers'], queryFn: () => api.get<Register[]>('/registers') });
  const free = data?.filter((r) => !r.sessionId) ?? [];
  const [reg, setReg] = useState('');
  const [amount, setAmount] = useState(0);
  const registerId = reg || free[0]?.id || '';
  const open = useCommand(() => api.post('/cash/sessions', { id: newId(), registerId, openingFloat: amount }), { refresh, onDone: () => toast(t('opened')) });
  if (!data) return <Loading />;
  return (
    <Page className="flex flex-col items-center">
      <Card className="my-auto w-full max-w-md p-6">
        <span className="mb-4 grid size-12 place-items-center rounded-full bg-primary-soft text-primary-text"><Wallet aria-hidden className="size-6" /></span>
        <h2 className="text-xl font-extrabold">{t('openTitle')}</h2>
        <p className="mt-1 text-muted">{t('openBody')}</p>
        {free.length > 1 ? <Segmented className="mt-5" label={t('register')} value={registerId} onChange={setReg} options={free.map((r) => ({ value: r.id, label: r.name }))} /> : null}
        <p className="num my-5 text-center text-[44px] leading-none font-bold">{f.money(amount)}</p>
        <MoneyPad value={amount} onChange={setAmount} />
        <Button tone="primary" size="lg" block className="mt-4" disabled={!registerId} busy={open.isPending} onClick={() => open.mutate()}>{t('open')}</Button>
      </Card>
    </Page>
  );
}
function Movement({ kind, sessionId, onClose }: { kind: Kind; sessionId: string; onClose: () => void }) {
  const { t } = useTranslation('cash');
  const [id] = useState(newId);
  const [amount, setAmount] = useState(0);
  const [category, setCategory] = useState('');
  const [note, setNote] = useState('');
  const save = useCommand(() => api.post(`/cash/sessions/${sessionId}/movements`, { id, kind, amount, category, note }), { refresh, onDone: () => { toast(t('common:saved')); onClose(); } });
  return (
    <Modal open onClose={onClose} title={t(`kind.${kind}`)} subtitle={t(`kindHint.${kind}`)} size="sm" footer={<Button tone="primary" size="lg" block disabled={amount <= 0} busy={save.isPending} onClick={() => save.mutate()}>{t('common:save')}</Button>}>
      <div className="space-y-4">
        <Field label={t('amount')}><MoneyInput autoFocus value={amount} onChange={(v) => setAmount(v ?? 0)} /></Field>
        {kind === 'expense' ? <div><p className="mb-1.5 text-sm font-semibold">{t('category')}</p><div className="flex flex-wrap gap-2">{(['supplies', 'wages', 'transport', 'repair', 'other'] as const).map((c) => <Chip key={c} on={category === t(`cat.${c}`)} onClick={() => setCategory(t(`cat.${c}`))}>{t(`cat.${c}`)}</Chip>)}</div></div> : null}
        <Field label={t('common:note')} hint={t('common:optional')}><Input value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} /></Field>
      </div>
    </Modal>
  );
}
/** Sayım: banknot adetleri yazılır, toplam ve fark kendiliğinden çıkar. */
export function Close({ s, denominations, onClose }: { s: Pick<SessionView, 'id' | 'expected' | 'registerName'>; denominations: number[]; onClose: () => void }) {
  const { t } = useTranslation('cash');
  const f = useFormat();
  const [mode, setMode] = useState<'count' | 'total'>('count');
  const [detail, setDetail] = useState<Record<string, number>>({});
  const [typed, setTyped] = useState(0);
  const [note, setNote] = useState('');
  const counted = mode === 'count' ? sum(Object.entries(detail).map(([v, n]) => Number(v) * n)) : typed;
  const diff = counted - s.expected;
  const save = useCommand(() => api.post(`/cash/sessions/${s.id}/close`, { counted, countDetail: mode === 'count' ? Object.fromEntries(Object.entries(detail).filter(([, n]) => n > 0)) : {}, note }), { refresh, onDone: () => { toast(t('closedToast')); onClose(); } });
  return (
    <Modal open onClose={onClose} title={t('closeTitle', { name: s.registerName })} size="md" footer={<Button tone="primary" size="lg" block busy={save.isPending} onClick={() => save.mutate()}>{t('closeYes')}</Button>}>
      <Segmented label={t('countMode')} value={mode} onChange={setMode} options={[{ value: 'count', label: t('byNotes') }, { value: 'total', label: t('byTotal') }]} className="mb-4" />
      {mode === 'count' ? (
        <div className="grid grid-cols-2 gap-x-6 gap-y-2 sm:grid-cols-3">{denominations.map((d) => <div key={d} className="flex items-center gap-2"><span aria-hidden className="num w-16 text-right text-lg font-bold">{f.short(d)}</span><span aria-hidden className="text-muted">×</span><NumberInput aria-label={f.short(d)} value={detail[d] ?? 0} max={99_999} onChange={(v) => setDetail({ ...detail, [d]: v })} className="!h-11 min-w-0 text-center" /></div>)}</div>
      ) : <Field label={t('counted')}><MoneyInput autoFocus value={typed} onChange={(v) => setTyped(v ?? 0)} /></Field>}
      <dl className="mt-5 divide-y divide-line border-t border-line"><Sum label={t('expected')} value={f.money(s.expected)} /><Sum label={t('counted')} value={f.money(counted)} /><Sum strong label={t(diff < 0 ? 'short' : diff > 0 ? 'over' : 'noDiff')} value={f.money(Math.abs(diff))} {...(diff ? { tone: diff < 0 ? 'coral' : 'green' } as const : {})} /></dl>
      {diff ? <Field className="mt-4" label={t('diffNote')} hint={t('common:optional')}><Input value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} /></Field> : null}
    </Modal>
  );
}
