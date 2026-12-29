import type { OrderView, Quote, SettleInput } from '@ubipos/contracts';
import { COUNTRIES, newId, openQty, splitEven, sum, unitWithModifiers } from '@ubipos/core';
import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import clsx from 'clsx';
import { ArrowLeft, Banknote, Check, CreditCard, HandCoins, Landmark, type LucideIcon, Minus, NotebookPen, Percent, Plus, Printer, Smartphone, Undo2, UtensilsCrossed, X } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ApiError, api } from '../../lib/api.ts';
import { useFormat } from '../../lib/format.ts';
import { useCommand, useStored, useWide } from '../../lib/hooks.ts';
import { putOrder } from '../../lib/order-queue.ts';
import { useSession } from '../../lib/session.ts';
import { showError, toast } from '../../lib/toast.ts';
import { Badge, Button, IconButton, Loading, Modal, MoneyPad, Segmented, Switch } from '../../ui/index.ts';
import { CustomerPicker } from '../customers/picker.tsx';
import { DiscountDialog } from './discount.tsx';

export interface PaymentMethod { id: string; name: string; kind: 'cash' | 'card' | 'meal_card' | 'transfer' | 'account' | 'platform'; opensDrawer: boolean; active: boolean; sort: number }
export const METHOD_ICON: Record<PaymentMethod['kind'], LucideIcon> = { cash: Banknote, card: CreditCard, meal_card: UtensilsCrossed, transfer: Landmark, account: NotebookPen, platform: Smartphone };
export const useMethods = () => useQuery({ queryKey: ['payment-methods'], queryFn: () => api.get<PaymentMethod[]>('/payment-methods') }).data?.filter((m) => m.active) ?? [];
interface SettleOut { billId: string; closed: boolean; orderClosed: boolean; change: number; remaining: number; order: OrderView }
type Pay = SettleInput['payments'][number];
type Mode = 'all' | 'people' | 'items' | 'amount';

/** Uzatılacak olası banknotlar: 485 için 490, 500, 600. */
export function cashHints(due: number, notes: readonly number[]): number[] {
  const out = new Set<number>();
  for (const n of [...notes].filter((x) => x >= 500).sort((a, b) => a - b)) out.add(Math.ceil(due / n) * n);
  return [...out].filter((x) => x > due).sort((a, b) => a - b).slice(0, 4);
}

export function PayScreen({ order, onClose, onDone }: { order: OrderView; onClose: () => void; onDone: () => void }) {
  const { t } = useTranslation('pos');
  const f = useFormat();
  const wide = useWide();
  const { venue, can } = useSession();
  const profile = COUNTRIES[venue.country];
  const methods = useMethods();
  const cash = useQuery({ queryKey: ['cash', 'current'], queryFn: () => api.get<{ session: unknown }>('/cash/current') });
  const [mode, setMode] = useState<Mode>('all');
  const [picked, setPicked] = useState<Record<string, number>>({});
  const [people, setPeople] = useState(Math.max(2, Math.min(order.guests || 2, 20)));
  const [share, setShare] = useState(0);
  const [entered, setEntered] = useState(0);
  const [tip, setTip] = useState(0);
  const [collected, setCollected] = useState<(Pay & { name: string })[]>([]);
  const [print, setPrint] = useStored('qa-print-receipt', true);
  const [dialog, setDialog] = useState<'tip' | 'discount' | 'account' | null>(null);
  const [result, setResult] = useState<{ change: number; billId: string } | null>(null);
  // Yeniden denemede aynı hesap iki kez kesilmesin diye kimlik tutar değişene kadar sabittir.
  const [billId, setBillId] = useState(newId);
  const lines = order.lines.filter((l) => openQty(l) > 0);
  const selection = mode === 'items' ? Object.entries(picked).filter(([, q]) => q > 0).map(([lineId, qty]) => ({ lineId, qty })) : null;
  const key = selection?.map((s) => `${s.lineId}:${s.qty}`).join(',') ?? '';
  const quote = useQuery({ queryKey: ['orders', order.id, 'quote', key, order.version], queryFn: () => api.get<Quote>(`/orders/${order.id}/quote?lines=${key}`), enabled: !!key, placeholderData: (o) => o });
  const due = mode === 'items' ? (key ? (quote.data?.remaining ?? 0) : 0) : order.remaining;
  const got = sum(collected.map((p) => p.amount));
  const left = due - got;
  const shares = useMemo(() => splitEven(order.remaining - (mode === 'people' ? got : 0), Math.max(1, people - share)), [order.remaining, people, share, got, mode]);
  const target = mode === 'people' ? (shares[0] ?? 0) : left;
  const reset = () => {
    setEntered(0);
    setTip(0);
  };

  const settle = useCommand(async (payments: (Pay & { name: string })[]) => {
    const total = sum(payments.map((p) => p.amount));
    const closes = total === due;
    return api.post<SettleOut>(`/orders/${order.id}/settle`, { billId, payments: payments.map(({ name: _, ...p }) => p), expectedTotal: due, allowPartial: !closes, printReceipt: print, ...(selection ? { selection } : {}) } satisfies SettleInput);
  }, {
    onDone: (r) => {
      putOrder(r.order);
      setCollected([]);
      reset();
      setBillId(newId());
      if (mode === 'people' && !r.orderClosed) setShare((s) => s + 1);
      if (mode === 'items') setPicked({});
      if (!r.closed) return toast(t('partial', { amount: f.money(r.remaining) }));
      if (r.change > 0 || r.orderClosed) setResult({ change: r.change, billId: r.billId });
      else toast(t('billClosed'));
    },
    onError: (e) => {
      if (e instanceof ApiError && e.code === 'TOTAL_CHANGED') setCollected([]);
      showError(e);
    },
  });
  const take = (m: PaymentMethod, customerId?: string) => {
    if (due <= 0 && lines.length === 0) return;
    if (m.kind === 'account' && !order.customer && !customerId) return setDialog('account');
    const cash = m.kind === 'cash';
    const amount = Math.min(entered || target, left);
    if (mode === 'amount' && !entered) return toast(t('enterAmount'), { tone: 'warn' });
    const pay = { id: newId(), methodId: m.id, name: m.name, amount: mode === 'people' && cash ? Math.min(target, left) : amount, ...(cash && entered > target ? { tendered: entered + (entered >= target + tip ? 0 : tip) } : {}), tip };
    const all = [...collected, pay];
    const closes = sum(all.map((p) => p.amount)) === due;
    if (closes || (profile.partialPayments && !venue.collectAll && !selection)) settle.mutate(all);
    else {
      setCollected(all);
      if (mode === 'people') setShare((s) => s + 1);
      reset();
    }
  };
  const withCustomer = async (c: { id: string }) => {
    setDialog(null);
    try {
      putOrder(await api.patch<OrderView>(`/orders/${order.id}`, { customerId: c.id }));
      const m = methods.find((x) => x.kind === 'account');
      if (m) take(m, c.id);
    } catch (e) {
      showError(e);
    }
  };
  if (result) return <Closed change={result.change} billId={result.billId} last={order.status !== 'open'} onNext={() => { setResult(null); if (order.status !== 'open' || order.remaining === 0) onDone(); }} />;

  const change = entered > target + tip ? entered - target - tip : 0;
  const list = (
    <ul className="divide-y divide-line">
      {lines.map((l) => {
        const max = openQty(l);
        const q = picked[l.id] ?? 0;
        const on = q > 0;
        const step = max % 1000 === 0 ? 1000 : max;
        const set = (v: number) => setPicked({ ...picked, [l.id]: Math.max(0, Math.min(max, v)) });
        return (
          <li key={l.id} className={clsx('flex items-center', mode === 'items' && on && 'bg-green-soft')}>
            <button type="button" disabled={mode !== 'items'} aria-pressed={mode === 'items' ? on : undefined} onClick={() => set(on && q === max ? 0 : q + step)} className="flex min-w-0 flex-1 items-start gap-3 px-5 py-3 text-left">
              {mode === 'items' ? <span aria-hidden className={clsx('mt-0.5 grid size-6 shrink-0 place-items-center rounded-md border-2', on ? 'border-green bg-green text-white' : 'border-line-strong')}>{on ? <Check className="size-4" strokeWidth={3.5} /> : null}</span> : null}
              <span className="num w-8 shrink-0 text-lg leading-snug font-bold">{mode === 'items' && on && max > 1000 ? `${f.qty(q)}/${f.qty(max)}` : f.qty(max)}</span>
              <span className="min-w-0 flex-1"><span className="block leading-snug font-semibold">{l.name}</span>{l.modifiers.length || l.portionName ? <span className="block text-sm text-muted">{[l.portionName, ...l.modifiers.map((m) => m.name)].filter(Boolean).join(', ')}</span> : null}</span>
              <span className={clsx('num shrink-0 text-lg font-semibold', l.comped && 'text-muted line-through')}>{f.plain(Math.round((unitWithModifiers(l) * max) / 1000) - l.discount)}</span>
            </button>
            {mode === 'items' && max > 1000 && on ? <span className="flex pr-3"><IconButton size="sm" icon={Minus} label={t('less')} onClick={() => set(q - step)} /><IconButton size="sm" icon={Plus} label={t('moreQty')} onClick={() => set(q + step)} /></span> : null}
          </li>
        );
      })}
    </ul>
  );
  return (
    <div className="fixed inset-0 z-30 flex flex-col bg-bg">
      <header className="flex min-h-16 shrink-0 items-center gap-2 border-b border-line bg-card px-2 sm:px-4">
        <IconButton icon={ArrowLeft} label={t('common:back')} onClick={onClose} />
        <h1 className="min-w-0 flex-1 truncate text-xl font-extrabold">{order.tableName ? t('floor:table', { name: order.tableName }) : t(`common:type.${order.type}`)}<span className="num ml-2 text-base font-medium text-muted">#{order.number}</span></h1>
        <Button icon={Percent} onClick={() => setDialog('discount')}><span className="max-sm:hidden">{t('discount')}</span></Button>
        <Button icon={HandCoins} onClick={() => setDialog('tip')}><span className="max-sm:hidden">{t('tip')}</span>{tip ? <span className="num">{f.short(tip)}</span> : null}</Button>
      </header>
      <div className="mx-auto flex min-h-0 w-full max-w-[1240px] flex-1 flex-col overflow-y-auto lg:flex-row lg:gap-5 lg:overflow-hidden lg:p-5">
        {wide || mode === 'items' ? (
          <section className="flex min-h-0 flex-col overflow-hidden border-line bg-card max-lg:shrink-0 max-lg:border-b lg:w-[42%] lg:rounded-card lg:border">
            <div className="min-h-0 flex-1 overflow-y-auto max-lg:max-h-[34dvh]">{list}</div>
            <dl className="num shrink-0 space-y-1 border-t border-line px-5 py-3 text-lg max-lg:hidden">
              <div className="flex justify-between text-muted"><dt className="font-sans text-base">{t('subtotal')}</dt><dd>{f.money(order.due.subtotal)}</dd></div>
              {order.due.lineDiscounts + order.due.billDiscount ? <div className="flex justify-between text-amber-text"><dt className="font-sans text-base">{t('discount')}</dt><dd>−{f.money(order.due.lineDiscounts + order.due.billDiscount)}</dd></div> : null}
              {order.due.comps ? <div className="flex justify-between text-teal-text"><dt className="font-sans text-base">{t('comp.badge')}</dt><dd>−{f.money(order.due.comps)}</dd></div> : null}
              {order.payments.map((p) => <div key={p.id} className="flex justify-between text-green-text"><dt className="font-sans text-base">{p.methodName}, {f.time(p.at)}</dt><dd>−{f.money(p.amount)}</dd></div>)}
            </dl>
          </section>
        ) : null}
        <section className="flex flex-col gap-4 p-4 lg:min-h-0 lg:flex-1 lg:overflow-y-auto lg:p-0">
          {cash.data && !cash.data.session ? <p className="flex items-center gap-3 rounded-ctl bg-amber-soft px-4 py-2 text-[15px] font-medium text-amber-text"><span className="flex-1">{t('noSession')}</span>{can('cash.session') ? <Link to="/cash" className="font-bold underline underline-offset-2">{t('cash:open')}</Link> : null}</p> : null}
          <Segmented label={t('splitMode')} value={mode} onChange={(m) => { setMode(m); setCollected([]); setShare(0); setPicked({}); reset(); }} options={(['all', 'people', 'items', 'amount'] as const).map((m) => ({ value: m, label: t(`mode.${m}`), disabled: collected.length > 0 && m !== mode }))} />
          <div className="rounded-card border border-line bg-card px-5 py-4">
            {mode === 'people' ? (
              <div className="mb-3 flex items-center justify-between gap-3 border-b border-line pb-3"><span className="font-semibold">{t('people')}{share ? <Badge hue="green" className="ml-2">{t('sharesPaid', { n: share, total: people })}</Badge> : null}</span>
                <span className="flex items-center gap-1"><IconButton icon={Minus} tone="soft" label={t('less')} disabled={people <= Math.max(2, share + 1)} onClick={() => setPeople(people - 1)} /><output className="num w-12 text-center text-2xl font-bold">{people}</output><IconButton icon={Plus} tone="soft" label={t('moreQty')} disabled={people >= 40} onClick={() => setPeople(people + 1)} /></span></div>
            ) : null}
            <div className="flex items-end justify-between gap-4">
              <div><p className="text-[15px] font-medium text-muted">{mode === 'people' ? t('perPerson') : mode === 'items' ? t('selected') : got || order.paid ? t('remaining') : t('toPay')}</p><p className="num text-[46px] leading-none font-bold tracking-[-0.02em]">{quote.isFetching && mode === 'items' && !quote.data ? '…' : f.money(target)}</p>{tip ? <p className="num mt-1 text-teal-text">+ {f.money(tip)} {t('tip')}</p> : null}</div>
              <div className="text-right"><p className="text-[15px] font-medium text-muted">{change ? t('change') : mode === 'amount' ? t('amount') : t('given')}</p><p className={clsx('num text-[32px] leading-none font-bold', change ? 'text-green-text' : entered ? '' : 'text-muted/50')}>{f.money(change || entered)}</p>{entered ? <button type="button" onClick={() => setEntered(0)} className="mt-1 h-8 font-medium text-muted underline underline-offset-2">{t('common:clear')}</button> : null}</div>
            </div>
            {collected.length ? <ul className="mt-3 flex flex-wrap gap-2 border-t border-line pt-3">{collected.map((p) => <li key={p.id} className="flex h-10 items-center gap-2 rounded-ctl bg-green-soft pl-3 font-semibold text-green-text">{p.name}<span className="num">{f.money(p.amount)}</span><button type="button" aria-label={t('common:delete')} onClick={() => { setCollected(collected.filter((x) => x.id !== p.id)); if (mode === 'people') setShare(Math.max(0, share - 1)); }} className="grid size-10 place-items-center"><X aria-hidden className="size-4" /></button></li>)}</ul> : null}
          </div>
          <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]">
            <div className="max-sm:order-last">
              {target > 0 && mode !== 'amount' ? <div className="mb-2 grid grid-cols-4 gap-2">{cashHints(target, profile.cashDenominations).map((v) => <button key={v} type="button" onClick={() => setEntered(v)} className={clsx('num h-11 rounded-ctl border text-lg font-semibold', entered === v ? 'border-primary bg-primary-soft text-primary-text' : 'border-line-strong bg-card hover:bg-sunk')}>{f.short(v)}</button>)}</div> : null}
              <MoneyPad value={entered} onChange={setEntered} />
            </div>
            <div className="grid auto-rows-min grid-cols-2 gap-2.5 sm:grid-cols-1">
              {methods.filter((m) => m.kind !== 'platform' || order.source === 'platform').map((m) => {
                const Icon = METHOD_ICON[m.kind];
                return (
                  <button key={m.id} type="button" disabled={settle.isPending || (target <= 0 && !(lines.length && due === 0 && mode === 'all'))} onClick={() => take(m)}
                    className={clsx('flex min-h-[62px] items-center gap-2.5 rounded-ctl px-3 text-left leading-tight font-bold sm:gap-3 sm:px-4 sm:text-lg transition-transform active:scale-[0.98] disabled:opacity-40', m.kind === 'cash' ? 'bg-green text-white' : m.kind === 'card' ? 'bg-primary text-white' : 'border-2 border-line-strong bg-card')}>
                    <Icon aria-hidden className="size-6 shrink-0 sm:size-7" strokeWidth={1.9} /><span className="line-clamp-2 min-w-0 flex-1 break-words">{m.name}</span>
                  </button>
                );
              })}
              <div className="col-span-2 sm:col-span-1">{venue.receiptRequired ? <p className="py-2.5 text-muted">{t('receiptAlways')}</p> : <Switch label={t('printReceipt')} checked={print} onChange={setPrint} />}</div>
            </div>
          </div>
        </section>
      </div>
      {settle.isPending ? <div className="absolute inset-0 z-10 grid place-items-center bg-bg/60"><Loading /></div> : null}
      {dialog === 'discount' ? <DiscountDialog order={order} onClose={() => setDialog(null)} /> : null}
      {dialog === 'account' ? <CustomerPicker accountOnly title={t('chooseAccount')} onClose={() => setDialog(null)} onPick={(c) => void withCustomer(c)} /> : null}
      {dialog === 'tip' ? <TipDialog value={tip} base={target} onClose={() => setDialog(null)} onSave={(v) => { setTip(v); setDialog(null); }} /> : null}
    </div>
  );
}
function TipDialog({ value, base, onClose, onSave }: { value: number; base: number; onClose: () => void; onSave: (v: number) => void }) {
  const { t } = useTranslation('pos');
  const f = useFormat();
  const [v, setV] = useState(value);
  return (
    <Modal open onClose={onClose} size="sm" title={t('tip')} subtitle={t('tipHint')} footer={<Button tone="primary" size="lg" block onClick={() => onSave(v)}>{t('common:ok')}</Button>}>
      <p className="num mb-4 text-center text-[42px] font-bold">{f.money(v)}</p>
      <div className="mb-3 grid grid-cols-3 gap-2">{[500, 1000, 1500].map((bp) => <Button key={bp} onClick={() => setV(Math.round((base * bp) / 10_000 / 50) * 50)}>{f.percent(bp)}</Button>)}</div>
      <MoneyPad value={v} onChange={setV} />
    </Modal>
  );
}
/** Para üstü büyük yazılır; kasiyer parayı verene kadar ekranda kalır. */
function Closed({ change, billId, onNext, last }: { change: number; billId: string; onNext: () => void; last: boolean }) {
  const { t } = useTranslation('pos');
  const f = useFormat();
  const print = useCommand(() => api.post<{ printed: boolean }>(`/bills/${billId}/print`), { onDone: (r) => toast(t(r.printed ? 'receiptPrinting' : 'floor:noPrinter'), { tone: r.printed ? 'ok' : 'warn' }) });
  return (
    <div className="fixed inset-0 z-30 grid place-items-center bg-bg p-5">
      <div className="animate-pop w-full max-w-md text-center">
        <span className="mx-auto mb-5 grid size-16 place-items-center rounded-full bg-green text-white"><Check aria-hidden className="size-9" strokeWidth={3} /></span>
        <h1 className="text-2xl font-extrabold">{t('billClosed')}</h1>
        {change ? <div className="mt-6 rounded-card border-2 border-green bg-card px-6 py-5"><p className="text-lg font-semibold text-muted">{t('change')}</p><p className="num text-[72px] leading-none font-bold text-green-text">{f.money(change)}</p></div> : null}
        <div className="mt-8 grid grid-cols-2 gap-3"><Button size="lg" icon={Printer} busy={print.isPending} onClick={() => print.mutate()}>{t('printAgain')}</Button><Button size="lg" tone="primary" icon={last ? Check : Undo2} autoFocus onClick={onNext}>{last ? t('common:ok') : t('continueBill')}</Button></div>
      </div>
    </div>
  );
}
