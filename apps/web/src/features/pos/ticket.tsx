import type { OrderLineView, OrderView } from '@ubipos/contracts';
import { openQty, sum, unitWithModifiers } from '@ubipos/core';
import clsx from 'clsx';
import { BellRing, CheckCheck, ChefHat, Flame, Gift, Hourglass, Minus, Pause, Plus, SendHorizontal, ShoppingBasket, Trash2, Wallet } from 'lucide-react';
import { Fragment, useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { type Format, useFormat } from '../../lib/format.ts';
import { draftsOf, removeDraft, sendDrafts, setLine } from '../../lib/order-queue.ts';
import { useSession, useSettings } from '../../lib/session.ts';
import { toast } from '../../lib/toast.ts';
import { Badge, Button, Empty } from '../../ui/index.ts';

const KITCHEN = { held: Pause, new: Hourglass, preparing: Flame, ready: BellRing, served: CheckCheck, cancelled: Trash2 } as const;

function Line({ l, f, oid, onOpen, showCourse }: { l: OrderLineView; f: Format; oid: string; onOpen: (l: OrderLineView) => void; showCourse: boolean }) {
  const { t } = useTranslation('pos');
  const draft = l.status === 'draft';
  // Teslimat ücreti paket bilgisinden değişir.
  const fee = draft && !l.productId;
  const left = openQty(l);
  const paid = l.billedQty > 0 && left <= 0;
  const gone = left <= 0 && !paid;
  const Icon = l.kitchen ? KITCHEN[l.kitchen] : null;
  const sub = [l.portionName, ...l.modifiers.map((m) => (m.qty > 1 ? `${m.qty}× ${m.name}` : m.name))].filter(Boolean).join(', ');
  const qty = draft ? l.qty : left > 0 ? left : l.qty;
  const total = Math.round((unitWithModifiers(l) * qty) / 1000) - (left > 0 ? l.discount : 0);
  return (
    <li className={clsx('flex items-stretch gap-1', draft && 'bg-amber-soft/60', l.status === 'held' && 'held-lines')}>
      <button type="button" disabled={gone || paid || fee} onClick={() => onOpen(l)} className="flex min-w-0 flex-1 items-start gap-2.5 py-2.5 pr-1 pl-4 text-left hover:bg-ink/4 disabled:pointer-events-none">
        {draft && !fee ? null : <span className={clsx('num w-8 shrink-0 text-lg leading-snug font-bold', (gone || paid) && 'text-muted')}>{f.qty(qty)}</span>}
        <span className="min-w-0 flex-1">
          <span className={clsx('block text-[15.5px] leading-snug font-semibold break-words', gone && 'text-muted line-through', paid && 'text-muted')}>{l.name}</span>
          {sub ? <span className="block text-sm leading-snug text-muted">{sub}</span> : null}
          {l.note ? <span className="block text-sm leading-snug font-medium text-amber-text">{l.note}</span> : null}
          {l.comped || l.voidedQty > 0 || paid || l.discount || l.listPrice || (showCourse && l.course > 1 && l.status !== 'sent') ? <span className="mt-1 flex flex-wrap gap-1">{l.comped ? <Badge hue="teal" icon={Gift}>{t('comp.badge')}</Badge> : null}{l.voidedQty > 0 ? <Badge hue="coral">{t('voided', { n: f.qty(l.voidedQty) })}</Badge> : null}{paid ? <Badge hue="green">{t('paid')}</Badge> : null}{l.listPrice && !l.comped ? <Badge hue="amber">{t('happyHour', { price: f.money(l.listPrice) })}</Badge> : null}{l.discount && !l.comped ? <Badge hue="amber">−{f.money(l.discount)}</Badge> : null}{showCourse && l.course > 1 && l.status !== 'sent' ? <Badge>{t('courseN', { n: l.course })}</Badge> : null}</span> : null}
        </span>
      </button>
      {draft && !fee ? (
        <span className="flex items-center gap-0.5 self-center">
          <button type="button" aria-label={l.qty <= 1000 ? t('common:delete') : t('less')} onClick={() => (l.qty <= 1000 ? removeDraft(oid, l) : setLine(oid, l, { qty: l.qty - 1000 }))} className="grid size-10 place-items-center rounded-ctl hover:bg-ink/8">{l.qty <= 1000 ? <Trash2 aria-hidden className="size-[18px] text-muted" /> : <Minus aria-hidden className="size-5" />}</button>
          <span className="num min-w-6 text-center text-lg font-bold">{f.qty(l.qty)}</span>
          <button type="button" aria-label={t('moreQty')} onClick={() => setLine(oid, l, { qty: l.qty + 1000 })} className="grid size-10 place-items-center rounded-ctl hover:bg-ink/8"><Plus aria-hidden className="size-5" /></button>
        </span>
      ) : Icon && !gone && !paid ? <span title={t(`kitchen.${l.kitchen}`)} className={clsx('mt-3 shrink-0', l.kitchen === 'ready' ? 'text-green-text' : 'text-muted')}><Icon aria-label={t(`kitchen.${l.kitchen}`)} className="size-[18px]" /></span> : null}
      <span className={clsx('num w-[76px] shrink-0 pt-2.5 pr-4 text-right text-[16.5px] font-semibold', (gone || l.comped) && 'text-muted line-through', paid && 'text-muted')}>{f.plain(total)}</span>
    </li>
  );
}

/** Adisyon: gönderilenler üstte, yeni eklenenler altta ve renkli. */
export function Ticket({ order, oid, pending, onOpenLine, onPay, onFire, onSent, payFirst }: { order: OrderView; oid: string; pending: number; onOpenLine: (l: OrderLineView) => void; onPay: () => void; onFire: () => void; onSent: () => void; payFirst?: boolean }) {
  const { t } = useTranslation('pos');
  const f = useFormat();
  const { can, users } = useSession();
  const { courses } = useSettings().orders;
  const list = useRef<HTMLDivElement>(null);
  const { own, others, goods: drafts } = draftsOf(order);
  const sent = order.lines.filter((l) => l.status === 'sent');
  const held = order.lines.filter((l) => l.status === 'held');
  const count = own.length;
  useEffect(() => {
    if (count) list.current?.scrollTo({ top: list.current.scrollHeight, behavior: 'smooth' });
  }, [count]);
  const send = (hold: boolean) => {
    const n = sum(drafts.map((l) => Math.ceil(l.qty / 1000)));
    sendDrafts(oid, hold);
    toast(t(hold ? 'heldToast' : 'sentToast', { count: n }));
    onSent();
  };
  const reductions = order.due.lineDiscounts + order.due.billDiscount;
  const group = (title: string, hue: string, ls: OrderLineView[], action?: React.ReactNode) => (ls.length ? (
    <section><h3 className={clsx('sticky top-0 z-10 flex min-h-9 items-center justify-between gap-2 px-4 text-sm font-bold', hue)}>{title}{action}</h3><ul className="divide-y divide-line">{ls.map((l) => <Line key={l.id} l={l} f={f} oid={oid} onOpen={onOpenLine} showCourse={courses} />)}</ul></section>
  ) : null);
  return (
    <div className="flex min-h-0 flex-1 flex-col bg-card">
      <div ref={list} className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
        {order.lines.length ? (
          <>
            {group(t('sentLines'), 'bg-sunk text-muted', sent)}
            {group(t('heldLines'), 'bg-sunk text-ink', held, <button type="button" onClick={onFire} className="flex h-9 items-center gap-1.5 text-primary-text"><Flame aria-hidden className="size-4" />{t('fire')}</button>)}
            {[...Map.groupBy(others, (l) => l.createdBy)].map(([id, ls]) => <Fragment key={id}>{group(t('addingBy', { name: users.find((u) => u.id === id)?.name ?? '?' }), 'bg-sunk text-ink', ls)}</Fragment>)}
            {group(t('newLines'), 'bg-amber-soft text-amber-text', own)}
          </>
        ) : <Empty icon={ShoppingBasket} title={t('emptyOrder')} body={t('emptyOrderBody')} />}
      </div>
      <footer className="shrink-0 border-t border-line">
        <dl className="num space-y-0.5 px-4 pt-3 text-[16px]">
          {reductions || order.due.comps ? <div className="flex justify-between text-muted"><dt className="font-sans text-[15px]">{t('subtotal')}</dt><dd>{f.money(order.due.subtotal)}</dd></div> : null}
          {reductions ? <div className="flex justify-between text-amber-text"><dt className="font-sans text-[15px]">{t('discount')}{order.discount?.kind === 'percent' ? ` ${f.percent(order.discount.bp)}` : ''}</dt><dd>−{f.money(reductions)}</dd></div> : null}
          {order.due.comps ? <div className="flex justify-between text-teal-text"><dt className="font-sans text-[15px]">{t('comp.badge')}</dt><dd>−{f.money(order.due.comps)}</dd></div> : null}
          {order.paid ? <div className="flex justify-between text-green-text"><dt className="font-sans text-[15px]">{t('received')}</dt><dd>−{f.money(order.paid)}</dd></div> : null}
          <div className="flex items-baseline justify-between"><dt className="font-sans text-lg font-bold">{order.paid ? t('remaining') : t('total')}</dt><dd className="text-[34px] leading-tight font-bold">{f.money(order.remaining)}</dd></div>
        </dl>
        <div className="flex gap-2 p-3">
          {drafts.length && !payFirst ? (
            <>
              <Button size="lg" icon={Pause} onClick={() => send(true)} title={t('holdHint')}>{t('hold')}</Button>
              <Button size="lg" tone="primary" icon={SendHorizontal} className="flex-1" onClick={() => send(false)}>{t('send')}</Button>
              {can('billing.pay') ? <Button size="lg" tone="green" icon={Wallet} aria-label={t('pay')} className="px-4" onClick={onPay} /> : null}
            </>
          ) : can('billing.pay') ? <Button size="lg" tone="green" icon={Wallet} block disabled={!order.due.lines.length} busy={pending > 0 && payFirst === true} onClick={onPay}>{t('pay')}</Button>
            : <Button size="lg" icon={ChefHat} block disabled>{t('allSent')}</Button>}
        </div>
      </footer>
    </div>
  );
}
