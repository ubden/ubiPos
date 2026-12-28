import type { OrderLineView, OrderView, ProductView } from '@qr/contracts';
import { openQty, priceFor } from '@qr/core';
import { useNavigate } from '@tanstack/react-router';
import { ArrowLeft, ArrowRightLeft, ChevronUp, CircleX, Combine, Ellipsis, Flame, Percent, ReceiptText, SendHorizontal, StickyNote, UserRound, Users, Wallet } from 'lucide-react';
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { api } from '../../lib/api.ts';
import { defaultModifiers, defaultPortion, groupsOf, needsChoice, useCatalog } from '../../lib/catalog.ts';
import { useFormat } from '../../lib/format.ts';
import { useCommand, useNow, useWide } from '../../lib/hooks.ts';
import { addLine, enqueue, type NewLine, openOp, type OrderSeed, putOrder, removeDraft, sendDrafts, setLine, settled, useAlias, useOrder } from '../../lib/order-queue.ts';
import { useSession, useSettings } from '../../lib/session.ts';
import { toast } from '../../lib/toast.ts';
import { Badge, Button, Empty, IconButton, Input, Loading, Modal, ReasonModal, Spinner } from '../../ui/index.ts';
import { CustomerPicker } from '../customers/picker.tsx';
import { useMoveTable } from '../floor/move.tsx';
import { GuestsModal, TablePicker } from '../floor/pickers.tsx';
import { SheetRow } from '../floor/table-sheet.tsx';
import { DiscountDialog } from './discount.tsx';
import { LineDialog } from './line-dialog.tsx';
import { PayScreen } from './pay.tsx';
import { SentDialog } from './sent-dialog.tsx';
import { Ticket } from './ticket.tsx';
import { ProductGrid } from './product-grid.tsx';

type Dialog = null | 'menu' | 'discount' | 'guests' | 'move' | 'join' | 'customer' | 'note' | 'cancel' | 'fire';

/** Sipariş ekranının tamamı: masa, gel-al, paket ve hızlı satış aynı ekranı kullanır. */
export function OrderScreen({ id, seed, onExit, onPaid, payNow, quick, title }: { id: string; seed?: OrderSeed | undefined; onExit?: () => void; onPaid: () => void; payNow?: boolean; quick?: boolean; title?: ReactNode }) {
  const { t } = useTranslation('pos');
  const f = useFormat();
  const go = useNavigate();
  const wide = useWide();
  const catalog = useCatalog();
  const { can, device, user } = useSession();
  const settings = useSettings();
  const { order, pending, exists, error } = useOrder(id, seed);
  const alias = useAlias((s) => s[id]);
  const now = useNow(30_000);
  const [dialog, setDialog] = useState<Dialog>(null);
  const [adding, setAdding] = useState<ProductView | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [paying, setPaying] = useState(!!payNow);
  const [sheet, setSheet] = useState(false);
  const opened = useRef(!seed);
  useEffect(() => {
    if (exists) opened.current = true;
  }, [exists]);
  const live = useRef({ order, pending });
  live.current = { order, pending };

  /** Adisyon ilk ürünle birlikte açılır; masaya bakıp çıkmak boş adisyon bırakmaz. */
  const ensure = useCallback(() => {
    if (opened.current || !seed) return;
    opened.current = true;
    enqueue(id, openOp(seed));
  }, [id, seed]);
  const add = useCallback((n: NewLine) => {
    ensure();
    const o = live.current.order;
    if (o) addLine(id, o, n);
  }, [ensure, id]);
  const type = order?.type ?? seed?.type ?? 'dine_in';
  const tap = useCallback((p: ProductView) => {
    if (!catalog) return;
    if (needsChoice(p, catalog)) return setAdding(p);
    const portion = defaultPortion(p);
    navigator.vibrate?.(8);
    add({ productId: p.id, portionId: portion.id, name: p.name, portionName: p.portions.length > 1 ? portion.name : null, unitPrice: priceFor(portion, type), qty: 1000, modifiers: defaultModifiers(groupsOf(p, catalog)), note: '', course: p.defaultCourse ?? 1 });
  }, [add, catalog, type]);
  const long = useCallback((p: ProductView) => setAdding(p), []);
  const counts = useMemo(() => {
    const m = new Map<string, number>();
    for (const l of order?.lines ?? []) if (l.status === 'draft' && l.productId) m.set(l.productId, (m.get(l.productId) ?? 0) + l.qty);
    return m;
  }, [order?.lines]);

  // Tüm ürünleri silinen adisyon masayı dolu göstermesin; tek başına kalan teslimat ücreti de sayılmaz.
  useEffect(() => () => {
    void settled(id).then((real) => {
      const o = live.current.order;
      if (o && o.status === 'open' && o.version > 0 && o.lines.every((l) => !l.productId || (openQty(l) <= 0 && l.billedQty === 0)) && !o.paid) void api.post(`/orders/${real}/cancel`, { reason: '-' }).catch(() => {});
    });
  }, [id]);

  const act = <V,>(fn: (oid: string, v: V) => Promise<OrderView>) => async (v: V) => {
    ensure();
    return fn(await settled(id), v);
  };
  const apply = { onDone: (o: OrderView) => { putOrder(o); setDialog(null); } };
  const patch = useCommand(act((oid, b: Record<string, unknown>) => api.patch<OrderView>(`/orders/${oid}`, b)), apply);
  const fire = useCommand(act((oid, course: number | undefined) => api.post<OrderView>(`/orders/${oid}/fire`, course ? { course } : {})), { onDone: (o) => { putOrder(o); setDialog(null); toast(t('fired')); } });
  const join = useCommand(act((oid, tableIds: string[]) => api.post<OrderView>(`/orders/${oid}/join`, { tableIds })), apply);
  const cancel = useCommand(async (reason: string) => api.post(`/orders/${await settled(id)}/cancel`, { reason }), { onDone: () => { toast(t('cancelled')); onExit?.(); } });
  const pre = useCommand(async () => api.post<{ printed: boolean }>(`/orders/${await settled(id)}/pre-bill`), { onDone: (r) => { setDialog(null); toast(t(r.printed ? 'floor:preBillPrinted' : 'floor:noPrinter'), { tone: r.printed ? 'ok' : 'warn' }); } });
  const move = useMoveTable((o) => {
    setDialog(null);
    putOrder(o);
    void go({ to: '/order/$id', params: { id: o.id }, replace: true });
  });
  const pay = async () => {
    await settled(id);
    setSheet(false);
    setPaying(true);
  };

  if (error && !order) return <Empty icon={CircleX} title={t('gone')} action={<Button tone="primary" onClick={onExit}>{t('common:back')}</Button>} />;
  if (!order || !catalog) return <Loading />;
  if (order.status !== 'open' && !paying) return <Empty icon={ReceiptText} title={t(order.status === 'merged' ? 'merged' : 'closedOrder')} action={<Button tone="primary" onClick={onExit}>{t('common:back')}</Button>} />;
  const line: OrderLineView | undefined = order.lines.find((l) => l.id === editing);
  const lineProduct = line ? catalog.products.find((p) => p.id === line.productId) : undefined;
  const drafts = order.lines.filter((l) => l.status === 'draft' && l.productId);
  const draftQty = drafts.reduce((a, l) => a + l.qty, 0);
  const askFire = () => (order.heldCourses.length > 1 ? setDialog('fire') : fire.mutate(undefined));
  const heading = title ?? (order.tableName ? t('floor:table', { name: order.tableName }) : t(`common:type.${order.type}`));
  const meta = [order.number ? `#${order.number}` : '', order.guests ? t('floor:people', { count: order.guests }) : '', order.waiter && order.waiter.id !== user?.id ? order.waiter.name : '', order.customer?.name, order.number ? f.elapsed(now - order.openedAt) : ''].filter(Boolean).join(', ');
  const head = (
    <header className="flex min-h-16 shrink-0 items-center gap-1 border-b border-line bg-card py-1.5 pr-2 pl-2">
      {onExit ? <IconButton icon={ArrowLeft} label={t('common:back')} onClick={onExit} className="rtl:rotate-180" /> : <span className="w-2" />}
      <div className="min-w-0 flex-1 pl-1"><h1 className="flex items-center gap-2 truncate text-xl leading-tight font-extrabold">{heading}{order.billRequestedAt ? <Badge hue="amber" icon={ReceiptText}>{t('floor:state.bill')}</Badge> : null}{pending ? <Spinner className="size-4 text-muted" /> : null}</h1><p className="truncate text-sm text-muted">{meta || t('newOrder')}</p></div>
      <IconButton icon={Ellipsis} label={t('actions')} onClick={() => setDialog('menu')} />
    </header>
  );
  const ticket = <Ticket order={order} oid={id} pending={pending} payFirst={!!quick} onOpenLine={(l) => setEditing(l.id)} onPay={() => void pay()} onFire={askFire} onSent={() => { setSheet(false); if (!wide && device.mode !== 'register') onExit?.(); }} />;
  return (
    <div className="flex min-h-0 flex-1">
      <div inert={paying} className="flex min-h-0 min-w-0 flex-1 flex-col">
        {wide ? null : head}
        <ProductGrid catalog={catalog} surface={device.mode === 'register' ? 'pos' : 'waiter'} type={type} counts={counts} onTap={tap} onLong={long} />
        {wide ? null : (
          <div className="safe-bottom shrink-0 border-t border-line bg-card">
            <div className="flex items-center gap-2 p-2.5">
              <button type="button" onClick={() => setSheet(true)} className="flex h-14 min-w-0 flex-1 items-center gap-3 rounded-ctl bg-sunk px-3.5 text-left"><ChevronUp aria-hidden className="size-5 shrink-0 text-muted" /><span className="min-w-0 leading-tight"><span className="block truncate text-sm text-muted">{drafts.length ? t('newCount', { count: Math.ceil(draftQty / 1000) }) : t('lineCount', { count: order.due.lines.length })}</span><span className="num block text-xl font-bold">{f.money(order.remaining)}</span></span></button>
              {drafts.length && !quick ? <Button size="lg" tone="primary" icon={SendHorizontal} onClick={() => { sendDrafts(id, false); toast(t('sentToast', { count: Math.ceil(draftQty / 1000) })); }}>{t('send')}</Button> : can('billing.pay') && order.due.lines.length ? <Button size="lg" tone="green" icon={Wallet} onClick={() => void pay()}>{t('payShort')}</Button> : null}
            </div>
          </div>
        )}
      </div>
      {wide ? <aside inert={paying} className="flex w-[372px] shrink-0 flex-col border-l border-line xl:w-[400px]">{head}{ticket}</aside> : null}
      {sheet && !wide ? <Modal open onClose={() => setSheet(false)} title={heading} subtitle={meta} bare size="full"><div className="flex h-[78dvh] flex-col">{ticket}</div></Modal> : null}

      {adding ? <LineDialog product={adding} catalog={catalog} type={type} onClose={() => setAdding(null)} onSave={(n) => { add(n); setAdding(null); }} /> : null}
      {line && line.status === 'draft' && lineProduct ? <LineDialog key={line.id} product={lineProduct} catalog={catalog} type={type} line={line} onClose={() => setEditing(null)} onDelete={() => { removeDraft(id, line); setEditing(null); }} onSave={(n) => { setLine(id, line, { qty: n.qty, note: n.note, course: n.course, portionId: n.portionId, portionName: n.portionName, unitPrice: n.unitPrice, modifiers: n.modifiers }); setEditing(null); }} /> : null}
      {line && line.status !== 'draft' ? <SentDialog key={line.id} order={order} line={line} onClose={() => setEditing(null)} /> : null}
      {paying ? <PayScreen order={order} onClose={() => setPaying(false)} onDone={onPaid} /> : null}

      {dialog === 'menu' ? (
        <Modal open onClose={() => setDialog(null)} size="sm" title={heading} subtitle={meta}>
          <div className="-mx-2">
            {order.due.lines.length ? <SheetRow icon={ReceiptText} label={t('floor:preBill')} disabled={pre.isPending} onClick={() => pre.mutate()} /> : null}
            {order.heldCourses.length ? <SheetRow icon={Flame} label={t('fire')} onClick={askFire} /> : null}
            <SheetRow icon={Percent} label={t('discount')} onClick={() => setDialog('discount')} />
            <SheetRow icon={UserRound} label={order.customer ? order.customer.name : t('chooseCustomer')} onClick={() => setDialog('customer')} />
            <SheetRow icon={StickyNote} label={order.note || t('orderNote')} onClick={() => setDialog('note')} />
            {type === 'dine_in' ? <SheetRow icon={Users} label={order.guests ? `${t('floor:guests')}: ${order.guests}` : t('floor:guests')} onClick={() => setDialog('guests')} /> : null}
            {order.number ? <SheetRow icon={ArrowRightLeft} label={type === 'dine_in' ? t('floor:move') : t('toTable')} onClick={() => setDialog('move')} /> : null}
            {order.number && type === 'dine_in' ? <SheetRow icon={Combine} label={t('floor:join')} onClick={() => setDialog('join')} /> : null}
            {order.number ? <SheetRow icon={CircleX} label={t('cancelOrder')} onClick={() => setDialog('cancel')} /> : null}
          </div>
        </Modal>
      ) : null}
      {dialog === 'discount' ? <DiscountDialog order={order} onClose={() => setDialog(null)} /> : null}
      {dialog === 'guests' ? <GuestsModal title={typeof heading === 'string' ? heading : ''} value={order.guests} onClose={() => setDialog(null)} onPick={(guests) => patch.mutate({ guests })} /> : null}
      {dialog === 'customer' ? <CustomerPicker title={t('chooseCustomer')} onClose={() => setDialog(null)} onPick={(c) => patch.mutate({ customerId: c.id })} /> : null}
      {dialog === 'note' ? <NoteModal value={order.note} onClose={() => setDialog(null)} onSave={(note) => patch.mutate({ note })} /> : null}
      {dialog === 'move' ? <TablePicker title={t('floor:moveTo', { table: order.tableName ?? `#${order.number}` })} exclude={order.tableId ? [order.tableId] : []} onClose={() => setDialog(null)} onPick={([x]) => x && move(alias ?? id, x)} /> : null}
      {dialog === 'join' ? <TablePicker multi title={t('floor:joinTo', { table: order.tableName ?? '' })} exclude={order.tableId ? [order.tableId] : []} filter={(x) => !x.joinedToId || x.joinedToId === order.tableId} onClose={() => setDialog(null)} onPick={(l) => join.mutate(l.map((x) => x.id))} /> : null}
      {dialog === 'cancel' ? <ReasonModal open title={t('cancelOrder')} reasons={settings.orders.voidReasons} yes={t('cancelOrder')} onClose={() => setDialog(null)} onPick={(r) => cancel.mutate(r)} /> : null}
      {dialog === 'fire' ? <Modal open size="sm" title={t('fire')} onClose={() => setDialog(null)}><div className="grid gap-2">{order.heldCourses.map((c) => <Button key={c} size="lg" icon={Flame} onClick={() => fire.mutate(c)}>{t('courseN', { n: c })}</Button>)}<Button size="lg" tone="primary" onClick={() => fire.mutate(undefined)}>{t('common:all')}</Button></div></Modal> : null}
    </div>
  );
}
function NoteModal({ value, onClose, onSave }: { value: string; onClose: () => void; onSave: (v: string) => void }) {
  const { t } = useTranslation('pos');
  const [v, set] = useState(value);
  return <Modal open size="sm" title={t('orderNote')} onClose={onClose} footer={<Button tone="primary" size="lg" block onClick={() => onSave(v.trim())}>{t('common:save')}</Button>}><Input autoFocus value={v} maxLength={300} onChange={(e) => set(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && onSave(v.trim())} aria-label={t('orderNote')} /></Modal>;
}
