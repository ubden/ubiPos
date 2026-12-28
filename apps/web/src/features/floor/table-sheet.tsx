import type { TableView } from '@ubipos/contracts';
import { Link, useNavigate } from '@tanstack/react-router';
import { ArrowRightLeft, CalendarClock, ChevronRight, Combine, Hand, type LucideIcon, ReceiptText, Smartphone, Unlink, Users, Wallet } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { api } from '../../lib/api.ts';
import { useFormat } from '../../lib/format.ts';
import { useCommand, useNow } from '../../lib/hooks.ts';
import { useSession } from '../../lib/session.ts';
import { toast } from '../../lib/toast.ts';
import { Button, Modal, Notice } from '../../ui/index.ts';
import { openGuestOrders } from '../qrmenu/guest-orders.tsx';
import { useMoveTable } from './move.tsx';
import { GuestsModal, TablePicker } from './pickers.tsx';
import { orderLink } from './use-floor.ts';

export const SheetRow = ({ icon: Icon, label, onClick, disabled }: { icon: LucideIcon; label: string; onClick: () => void; disabled?: boolean }) => (
  <button type="button" onClick={onClick} disabled={disabled} className="flex min-h-14 w-full items-center gap-4 rounded-ctl px-3 text-left text-[17px] font-medium hover:bg-sunk active:bg-line disabled:opacity-40"><Icon aria-hidden className="size-6 shrink-0 text-muted" />{label}</button>
);

/** Yaklaşan rezervasyon; yetkisi olan dokununca kaydı açar. */
function Reserved({ r }: { r: NonNullable<TableView['reservation']> }) {
  const { t } = useTranslation('floor');
  const f = useFormat();
  const { can } = useSession();
  const box = 'mx-2 mb-3 flex items-center gap-3 rounded-card bg-teal-soft px-4 py-3 text-teal-text';
  const body = <><CalendarClock aria-hidden className="size-5 shrink-0" /><span className="min-w-0 flex-1"><b className="num">{f.time(r.startAt)}</b> {r.name}, {t('people', { count: r.guests })}</span></>;
  return can('reservations.manage') ? <Link to="/reservations" search={{ id: r.id } as never} className={box}>{body}<ChevronRight aria-hidden className="size-5 shrink-0" /></Link> : <div className={box}>{body}</div>;
}

/** Masaya uzun basınca açılan işlemler. */
export function TableSheet({ table, all, onClose }: { table: TableView; all: TableView[]; onClose: () => void }) {
  const { t } = useTranslation('floor');
  const f = useFormat();
  const now = useNow();
  const go = useNavigate();
  const { can } = useSession();
  const [mode, setMode] = useState<'menu' | 'move' | 'join' | 'guests'>('menu');
  const root = table.joinedToId ? (all.find((x) => x.id === table.joinedToId) ?? table) : table;
  const o = root.order;
  const move = useMoveTable(onClose);
  const answer = useCommand(() => api.post(`/tables/${table.id}/calls/answer`), { onDone: onClose });
  const pre = useCommand(() => api.post<{ printed: boolean }>(`/orders/${o?.id}/pre-bill`), { onDone: (r) => { toast(t(r.printed ? 'preBillPrinted' : 'noPrinter'), { tone: r.printed ? 'ok' : 'warn' }); onClose(); } });
  const join = useCommand((ids: string[]) => api.post(`/orders/${o?.id}/join`, { tableIds: ids }), { onDone: onClose });
  const unjoin = useCommand(() => api.post(`/tables/${table.id}/unjoin`), { onDone: onClose });
  const guests = useCommand((n: number) => api.patch(`/orders/${o?.id}`, { guests: n }), { onDone: onClose });
  if (mode === 'move' && o) return <TablePicker title={t('moveTo', { table: root.name })} exclude={[root.id]} onClose={onClose} onPick={([x]) => x && move(o.id, x)} />;
  if (mode === 'join' && o) return <TablePicker multi title={t('joinTo', { table: root.name })} exclude={[root.id]} filter={(x) => !x.joinedToId || x.joinedToId === root.id} onClose={onClose} onPick={(l) => join.mutate(l.map((x) => x.id))} />;
  if (mode === 'guests' && o) return <GuestsModal title={root.name} value={o.guests} onClose={onClose} onPick={(n) => guests.mutate(n)} />;
  return (
    <Modal open onClose={onClose} size="sm" title={t('table', { name: root.name })} subtitle={o ? [f.money(o.total), f.elapsed(now - o.openedAt), o.waiterName].filter(Boolean).join(', ') : t(`state.${root.state}`)}
      footer={<Button tone="primary" size="lg" block onClick={() => void go(orderLink(table, all))}>{o ? t('openOrder') : t('startOrder')}</Button>}>
      <div className="-mx-2">
        {table.calls.length ? <div className="mx-2 mb-3"><Notice hue="coral" title={t(table.calls.includes('bill') ? 'calls.bill' : 'calls.waiter')} action={<Button size="sm" tone="coral" icon={Hand} busy={answer.isPending} onClick={() => answer.mutate()}>{t('calls.done')}</Button>} /></div> : null}
        {table.pendingGuestOrders ? <div className="mx-2 mb-3"><Notice hue="coral" title={t('calls.order', { count: table.pendingGuestOrders })} action={can('guest.manage') ? <Button size="sm" tone="coral" icon={Smartphone} onClick={() => { onClose(); openGuestOrders(); }}>{t('common:alerts.look')}</Button> : undefined} /></div> : null}
        {root.reservation ? <Reserved r={root.reservation} /> : null}
        {o ? (
          <>
            {can('billing.pay') ? <SheetRow icon={Wallet} label={t('pay')} onClick={() => void go({ to: '/order/$id', params: { id: o.id }, search: { pay: 1 } as never })} /> : null}
            <SheetRow icon={ReceiptText} label={t('preBill')} disabled={pre.isPending} onClick={() => pre.mutate()} />
            <SheetRow icon={ArrowRightLeft} label={t('move')} onClick={() => setMode('move')} />
            <SheetRow icon={Combine} label={t('join')} onClick={() => setMode('join')} />
            <SheetRow icon={Users} label={o.guests ? `${t('guests')}: ${o.guests}` : t('guests')} onClick={() => setMode('guests')} />
          </>
        ) : null}
        {table.joinedToId ? <SheetRow icon={Unlink} label={t('unjoin', { table: table.name })} disabled={unjoin.isPending} onClick={() => unjoin.mutate()} /> : null}
      </div>
    </Modal>
  );
}
