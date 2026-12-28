import type { DeliveryBoard, DeliveryCard } from '@ubipos/contracts';
import { Bike, Check, Navigation, PackageCheck, Phone, RotateCcw, UserRoundX } from 'lucide-react';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useFormat } from '../../lib/format.ts';
import { useNow } from '../../lib/hooks.ts';
import { buzz, play } from '../../lib/sound.ts';
import { Badge, Button, Card, Empty, Page, PageHeader } from '../../ui/index.ts';
import { mapUrl, place, tel, useMove } from './data.ts';
import { DeliverDialog } from './deliver-dialog.tsx';
import { ReturnDialog } from './detail.tsx';
import { Address, PayState, When } from './order-card.tsx';

const link = 'inline-flex h-14 flex-1 items-center justify-center gap-2 rounded-ctl border border-line-strong bg-card px-3 text-[17px] font-semibold hover:bg-sunk';

/** Kuryenin telefonu: yalnız kendi paketleri, sırayla ve büyük düğmelerle. */
export function CourierScreen({ board }: { board: DeliveryBoard }) {
  const { t } = useTranslation('delivery');
  const f = useFormat();
  const now = useNow();
  const move = useMove();
  const [dialog, setDialog] = useState<{ kind: 'deliver' | 'return'; id: string } | null>(null);
  const road = board.cards.filter((c) => c.status === 'on_way');
  const waiting = board.cards.filter((c) => c.status === 'new' || c.status === 'preparing' || c.status === 'ready');
  const done = board.cards.filter((c) => c.status === 'delivered' || c.status === 'returned');
  // Yeni paket verilince telefon cebindeyken de duyulsun.
  const known = useRef<Set<string> | null>(null);
  useEffect(() => {
    const active = board.cards.filter((c) => c.status !== 'delivered' && c.status !== 'returned').map((c) => c.id);
    const seen = known.current;
    if (seen && active.some((id) => !seen.has(id))) {
      play('order');
      buzz([200, 100, 200]);
    }
    known.current = new Set([...(seen ?? []), ...active]);
  }, [board.cards]);
  if (!board.me) return <><PageHeader title={t('mine.title')} /><Empty icon={UserRoundX} title={t('mine.unlinked')} body={t('mine.unlinkedBody')} /></>;
  const card = dialog ? board.cards.find((c) => c.id === dialog.id) : undefined;
  const item = (c: DeliveryCard, actions: ReactNode) => (
    <Card key={c.id} className="p-4">
      <div className="flex items-center gap-2"><span className="num text-xl font-bold">#{c.number}</span>{c.platform ? <Badge hue="teal">{[c.platform, c.platformRef].filter(Boolean).join(' ')}</Badge> : null}<span className="ml-auto"><When c={c} now={now} /></span></div>
      <p className="mt-1 text-lg font-bold">{c.customerName || c.phone}</p>
      <div className="mt-2"><Address c={c} /></div>
      {c.note ? <p className="mt-2 font-medium text-amber-text">{c.note}</p> : null}
      <p className="mt-2 text-[15px] text-muted">{c.items.map((i) => `${f.qty(i.qty)} ${i.name}`).join(', ')}</p>
      <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-line pt-3"><span className="num text-2xl font-bold">{f.money(c.paid ? c.total : c.remaining)}</span><PayState c={c} /></div>
      <div className="mt-3 flex gap-2">
        {c.phone ? <a href={tel(c.phone)} className={link}><Phone aria-hidden className="size-6" />{t('mine.call')}</a> : null}
        {place(c) ? <a href={mapUrl(c)} target="_blank" rel="noreferrer" className={link}><Navigation aria-hidden className="size-6" />{t('mine.map')}</a> : null}
      </div>
      {actions}
    </Card>
  );
  const deliver = (c: DeliveryCard) => (c.paid || c.remaining <= 0 ? move.mutate({ card: c, to: 'delivered' }) : setDialog({ kind: 'deliver', id: c.id }));
  const section = (title: string, cards: DeliveryCard[], actions: (c: DeliveryCard) => ReactNode) => (cards.length ? <section className="space-y-3"><h2 className="text-lg font-bold">{title} <span className="num text-muted">{cards.length}</span></h2>{cards.map((c) => item(c, actions(c)))}</section> : null);
  return (
    <>
      <PageHeader title={t('mine.title')} {...(board.me.cash ? { sub: t('mine.cash', { amount: f.money(board.me.cash) }) } : {})} />
      <Page>
        <div className="mx-auto max-w-xl space-y-6">
          {road.length || waiting.length ? null : <Empty icon={PackageCheck} title={t('mine.none')} body={t('mine.noneBody')} />}
          {section(t('column.road'), road, (c) => (
            <div className="mt-2 grid gap-2"><Button tone="primary" size="lg" block icon={Check} busy={move.isPending && move.variables.card.id === c.id} onClick={() => deliver(c)}>{t('action.delivered')}</Button><Button tone="ghost" block icon={RotateCcw} onClick={() => setDialog({ kind: 'return', id: c.id })}>{t('return.yes')}</Button></div>
          ))}
          {section(t('mine.waiting'), waiting, (c) => <Button size="lg" block className="mt-2" icon={Bike} busy={move.isPending && move.variables.card.id === c.id} onClick={() => move.mutate({ card: c, to: 'on_way' })}>{t('action.left')}</Button>)}
          {done.length ? <section><h2 className="mb-2 text-lg font-bold">{t('column.done')} <span className="num text-muted">{done.length}</span></h2><ul className="divide-y divide-line rounded-card border border-line bg-card">{done.map((c) => <li key={c.id} className="flex min-h-14 items-center gap-3 px-4 py-2"><span className="num font-bold">#{c.number}</span><span className="min-w-0 flex-1"><span className="block truncate font-medium">{c.customerName || c.phone}</span>{c.status === 'returned' ? <span className="block truncate text-sm text-coral-text">{t('returnedWhy', { reason: c.returnReason })}</span> : <span className="block truncate text-sm text-muted">{c.paidWith.join(', ')}</span>}</span><span className="num font-semibold">{f.money(c.total)}</span></li>)}</ul></section> : null}
        </div>
      </Page>
      {card && dialog?.kind === 'deliver' ? <DeliverDialog card={card} courier onClose={() => setDialog(null)} /> : null}
      {card && dialog?.kind === 'return' ? <ReturnDialog card={card} onClose={() => setDialog(null)} /> : null}
    </>
  );
}
