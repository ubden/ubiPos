import type { IngredientDetail, IngredientView, StockView } from '@ubipos/contracts';
import { isLow, sum } from '@ubipos/core';
import { useQuery } from '@tanstack/react-query';
import clsx from 'clsx';
import { Archive, ArrowLeftRight, Boxes, Pencil, Plus, SearchX, ShoppingBasket, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { api } from '../../lib/api.ts';
import { fold } from '../../lib/catalog.ts';
import { useFormat } from '../../lib/format.ts';
import { useCommand, useWide } from '../../lib/hooks.ts';
import { useCan } from '../../lib/session.ts';
import { toast } from '../../lib/toast.ts';
import { Button, Chip, DataTable, Empty, Failed, Loading, Modal, Page, SearchInput } from '../../ui/index.ts';
import { ArchiveDialog } from './archive.tsx';
import { refresh } from './data.ts';
import { IngredientForm } from './ingredient-form.tsx';
import { useMeasure } from './measure.tsx';
import { MoveDialog } from './move.tsx';
import { PurchaseDialog } from './purchase.tsx';

type Dialog = { kind: 'purchase' | 'waste' | 'transfer'; item?: IngredientView } | { kind: 'form'; item: IngredientView | null } | { kind: 'archive' };
const qtyClass = (i: IngredientView) => (i.total < 0 ? 'text-coral-text' : isLow(i.total, i.minLevel) ? 'text-amber-text' : '');

export function ItemsTab({ stock, onOpen }: { stock: StockView; onOpen: (documentId: string) => void }) {
  const { t } = useTranslation('stock');
  const f = useFormat();
  const m = useMeasure();
  const wide = useWide();
  const canManage = useCan('stock.manage');
  const [q, setQ] = useState('');
  const [group, setGroup] = useState<string | null>(null);
  const [low, setLow] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const depots = stock.warehouses.filter((w) => !w.archived);
  const groups = [...new Set(stock.ingredients.map((i) => i.group))].filter(Boolean).sort((a, b) => a.localeCompare(b, f.locale));
  const lowCount = stock.ingredients.filter((i) => isLow(i.total, i.minLevel)).length;
  const words = fold(q).split(/\s+/).filter(Boolean);
  const list = stock.ingredients.filter((i) => (!low || isLow(i.total, i.minLevel)) && (group === null || i.group === group) && words.every((w) => fold(`${i.name} ${i.group}`).includes(w)));
  const detail = stock.ingredients.find((i) => i.id === open);
  const add = (primary: boolean) => <Button tone={primary ? 'primary' : 'plain'} icon={Plus} onClick={() => setDialog({ kind: 'form', item: null })}>{t('add')}</Button>;
  const dialogs = (
    <>
      {detail ? <DetailPanel key={detail.id} item={detail} stock={stock} canManage={canManage} onClose={() => setOpen(null)} onOpen={onOpen} onDialog={setDialog} /> : null}
      {dialog?.kind === 'purchase' ? <PurchaseDialog stock={stock} start={dialog.item} onClose={() => setDialog(null)} /> : null}
      {dialog?.kind === 'waste' || dialog?.kind === 'transfer' ? <MoveDialog kind={dialog.kind} stock={stock} start={dialog.item} onClose={() => setDialog(null)} /> : null}
      {dialog?.kind === 'form' ? <IngredientForm stock={stock} item={dialog.item} onClose={() => setDialog(null)} /> : null}
      {dialog?.kind === 'archive' ? <ArchiveDialog kind="ingredients" onClose={() => setDialog(null)} /> : null}
    </>
  );
  if (!stock.ingredients.length) return <><Empty icon={Boxes} title={t('empty')} body={t('emptyBody')} {...(canManage ? { action: <div className="flex flex-wrap justify-center gap-2">{add(true)}<Button tone="ghost" icon={Archive} onClick={() => setDialog({ kind: 'archive' })}>{t('archive.title')}</Button></div> } : {})} />{dialogs}</>;
  return (
    <Page className="pt-4">
      {canManage ? (
        <div className="mb-3 flex flex-wrap items-center gap-2 max-sm:[&>button]:flex-1">
          <Button tone="primary" icon={ShoppingBasket} onClick={() => setDialog({ kind: 'purchase' })}>{t('purchase.title')}</Button>
          <Button icon={Trash2} onClick={() => setDialog({ kind: 'waste' })}>{t('waste.title')}</Button>
          {depots.length > 1 ? <Button icon={ArrowLeftRight} onClick={() => setDialog({ kind: 'transfer' })}>{t('transfer.title')}</Button> : null}
          {add(false)}
        </div>
      ) : null}
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <SearchInput value={q} onChange={setQ} placeholder={t('search')} className="min-w-0 flex-1 basis-60" />
        {lowCount || low ? <Chip className="!min-h-11" on={low} onClick={() => setLow(!low)}>{t('low', { count: lowCount })}</Chip> : null}
        {groups.length > 1 ? <div className="no-bar flex max-w-full gap-2 overflow-x-auto">{[null, ...groups].map((g) => <Chip key={g ?? ''} className="!min-h-11 shrink-0 whitespace-nowrap" on={g === group} onClick={() => setGroup(g)}>{g ?? t('common:all')}</Chip>)}</div> : null}
      </div>
      {!list.length ? <Empty icon={SearchX} title={q ? t('notFound', { q }) : t('noneHere')} /> : wide ? (
        <DataTable head={[{ label: t('ingredient') }, { label: t('group') }, ...(depots.length > 1 ? depots.map((w) => ({ key: w.id, label: w.name, right: true })) : []), { label: t(depots.length > 1 ? 'total' : 'onHand'), right: true }, { label: t('min'), right: true }, { label: t('unitCost'), right: true }, { label: t('value'), right: true }]}>
          {list.map((i) => (
            <tr key={i.id} onClick={() => setOpen(i.id)} className="cursor-pointer hover:bg-sunk">
              <td className="!py-0"><button type="button" className="min-h-12 w-full text-left font-semibold">{i.name}</button></td><td className="text-muted">{i.group}</td>
              {depots.length > 1 ? depots.map((w) => <td key={w.id} className="num text-right whitespace-nowrap text-muted">{m.show(i.levels[w.id] ?? 0, i.unit)}</td>) : null}
              <td className={clsx('num text-right font-bold whitespace-nowrap', qtyClass(i))}>{m.show(i.total, i.unit)}</td>
              <td className="num text-right whitespace-nowrap text-muted">{i.minLevel ? m.show(i.minLevel, i.unit) : ''}</td>
              <td className="num text-right whitespace-nowrap text-muted">{i.costPerThousand ? m.price(i.costPerThousand, i.unit) : ''}</td>
              <td className="num text-right whitespace-nowrap">{f.money(i.value)}</td>
            </tr>
          ))}
        </DataTable>
      ) : (
        <ul className="divide-y divide-line overflow-hidden rounded-card border border-line bg-card">
          {list.map((i) => (
            <li key={i.id}>
              <button type="button" onClick={() => setOpen(i.id)} className="flex min-h-15 w-full items-center gap-3 px-4 py-2 text-left hover:bg-sunk">
                <span className="min-w-0 flex-1"><span className="block truncate font-semibold">{i.name}</span><span className="num block truncate text-sm text-muted">{[i.group, i.minLevel ? t('minOf', { qty: m.show(i.minLevel, i.unit) }) : ''].filter(Boolean).join(' · ')}</span></span>
                <span className="num shrink-0 text-right"><span className={clsx('block font-bold', qtyClass(i))}>{m.show(i.total, i.unit)}</span><span className="block text-sm text-muted">{f.money(i.value)}</span></span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
        {canManage ? <Button tone="ghost" icon={Archive} onClick={() => setDialog({ kind: 'archive' })}>{t('archive.title')}</Button> : <span />}
        <p className="text-muted">{t('worth')} <b className="num ml-1 text-lg text-ink">{f.money(sum(list.map((i) => i.value)))}</b></p>
      </div>
      {dialogs}
    </Page>
  );
}

function DetailPanel({ item: i, stock, canManage, onClose, onOpen, onDialog }: { item: IngredientView; stock: StockView; canManage: boolean; onClose: () => void; onOpen: (documentId: string) => void; onDialog: (d: Dialog) => void }) {
  const { t } = useTranslation('stock');
  const f = useFormat();
  const m = useMeasure();
  const { data, error, refetch } = useQuery({ queryKey: ['stock', 'ingredient', i.id], queryFn: () => api.get<IngredientDetail>(`/stock/ingredients/${i.id}`) });
  const restore = useCommand(() => api.post(`/stock/archive/ingredients/${i.id}/restore`), { refresh });
  const remove = useCommand(() => api.del(`/stock/ingredients/${i.id}`), { refresh, onDone: () => { onClose(); toast(t('archive.done', { name: i.name }), { action: { label: t('common:undo'), run: () => restore.mutate() } }); } });
  const depots = stock.warehouses.filter((w) => !w.archived || i.levels[w.id]);
  const place = (id: string) => stock.warehouses.find((w) => w.id === id)?.name ?? '';
  const facts = [[t('min'), i.minLevel ? m.show(i.minLevel, i.unit) : ''], [t('unitCost'), i.costPerThousand ? m.price(i.costPerThousand, i.unit) : ''], [t('value'), f.money(i.value)], [t('form.pack'), m.pack(i)]].filter(([, v]) => v);
  return (
    <Modal open side title={i.name} {...(i.group ? { subtitle: i.group } : {})} onClose={onClose}
      {...(canManage ? { footer: <><Button icon={Archive} className="mr-auto" busy={remove.isPending} onClick={() => remove.mutate()}>{t('archive.do')}</Button><Button icon={Pencil} onClick={() => onDialog({ kind: 'form', item: i })}>{t('common:edit')}</Button></> } : {})}>
      <p className={clsx('num text-3xl font-extrabold', qtyClass(i))}>{m.show(i.total, i.unit)}</p>
      {i.total < 0 ? <p className="mt-1 text-[15px] text-pretty text-muted">{t('negative')}</p> : null}
      {depots.length > 1 ? <dl className="mt-3 divide-y divide-line border-y border-line">{depots.map((w) => <div key={w.id} className="flex justify-between gap-4 py-2"><dt>{w.name}</dt><dd className={clsx('num font-semibold', (i.levels[w.id] ?? 0) < 0 && 'text-coral-text')}>{m.show(i.levels[w.id] ?? 0, i.unit)}</dd></div>)}</dl> : null}
      <dl className="mt-3 space-y-1">{facts.map(([k, v]) => <div key={k} className="flex justify-between gap-4"><dt className="text-muted">{k}</dt><dd className="num text-right font-medium">{v}</dd></div>)}</dl>
      {canManage ? (
        <div className="mt-4 flex flex-wrap gap-2">
          <Button tone="soft" icon={ShoppingBasket} onClick={() => onDialog({ kind: 'purchase', item: i })}>{t('purchase.title')}</Button>
          <Button tone="soft" icon={Trash2} onClick={() => onDialog({ kind: 'waste', item: i })}>{t('waste.title')}</Button>
          {stock.warehouses.filter((w) => !w.archived).length > 1 ? <Button tone="soft" icon={ArrowLeftRight} onClick={() => onDialog({ kind: 'transfer', item: i })}>{t('transfer.title')}</Button> : null}
        </div>
      ) : null}
      {!data ? (error ? <Failed error={error} onRetry={() => void refetch()} /> : <Loading />) : (
        <>
          <h3 className="mt-6 mb-1 font-bold">{t('usedIn')}</h3>
          {data.usedIn.length ? <ul className="divide-y divide-line border-y border-line">{data.usedIn.map((u) => <li key={`${u.kind}:${u.id}`} className="flex justify-between gap-4 py-2"><span className="min-w-0 break-words">{u.name}</span><span className="num shrink-0 text-muted">{u.wasteBp ? t('withLoss', { qty: m.show(u.qty, i.unit), rate: f.percent(u.wasteBp) }) : m.show(u.qty, i.unit)}</span></li>)}</ul> : <p className="text-[15px] text-muted">{t('usedNowhere')}</p>}
          <h3 className="mt-6 mb-1 font-bold">{t('movements')}</h3>
          {data.movements.length ? (
            <ul className="divide-y divide-line border-y border-line">
              {data.movements.map((x) => {
                const body = (
                  <>
                    <span className="min-w-0 flex-1"><span className="block truncate font-medium">{t(`move.${x.kind}`)}{x.what ? <span className="font-normal text-muted">, {x.what}</span> : null}</span><span className="num block truncate text-sm text-muted">{[f.dateTime(x.at), x.userName, depots.length > 1 ? place(x.warehouseId) : '', x.reversal ? t('document.reversal') : ''].filter(Boolean).join(' · ')}</span></span>
                    <span className={clsx('num shrink-0 font-semibold', x.qty > 0 && 'text-green-text')}>{m.delta(x.qty, i.unit)}</span>
                  </>
                );
                const cls = 'flex min-h-13 w-full items-center gap-3 py-1.5 text-left';
                return <li key={x.id}>{x.documentId ? <button type="button" onClick={() => onOpen(x.documentId as string)} className={clsx(cls, 'hover:bg-sunk')}>{body}</button> : <div className={cls}>{body}</div>}</li>;
              })}
            </ul>
          ) : <p className="text-[15px] text-muted">{t('noMovements')}</p>}
        </>
      )}
    </Modal>
  );
}
