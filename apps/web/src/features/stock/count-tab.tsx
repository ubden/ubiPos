import type { IngredientView, StockDocumentView, StockView } from '@ubipos/contracts';
import { stockCost, sum } from '@ubipos/core';
import clsx from 'clsx';
import { ClipboardCheck, SearchX } from 'lucide-react';
import { memo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { api } from '../../lib/api.ts';
import { fold } from '../../lib/catalog.ts';
import { useFormat } from '../../lib/format.ts';
import { useCommand, useStored } from '../../lib/hooks.ts';
import { toast } from '../../lib/toast.ts';
import { Button, Chip, confirm, Empty, Field, Input, Modal, Page, SearchInput, Segmented } from '../../ui/index.ts';
import { type CountDraft, type CountLine, countBody, setCount, startCount } from './count-draft.ts';
import { refresh } from './data.ts';
import { QtyInput, useMeasure } from './measure.tsx';

export function CountTab({ stock, onDone }: { stock: StockView; onDone: (documentId: string) => void }) {
  const { t } = useTranslation('stock');
  const depots = stock.warehouses.filter((w) => !w.archived);
  const [draft, setDraft] = useStored<CountDraft | null>('qa-stock-count', null);
  const [warehouseId, setWarehouse] = useState(depots[0]?.id ?? '');
  const depot = depots.find((w) => w.id === draft?.warehouseId);
  if (draft && depot) return <Counting key={draft.id} draft={draft} name={depot.name} stock={stock} onChange={setDraft} onDone={(id) => { setDraft(null); onDone(id); }} />;
  if (!stock.ingredients.length) return <Empty icon={ClipboardCheck} title={t('empty')} body={t('count.noItems')} />;
  return (
    <Empty icon={ClipboardCheck} title={t('count.title')} body={t('count.intro')} action={(
      <div className="flex max-w-full flex-col items-center gap-4">
        {depots.length > 1 ? <Segmented label={t('warehouse')} value={warehouseId} onChange={setWarehouse} options={depots.map((w) => ({ value: w.id, label: w.name }))} /> : null}
        <Button tone="primary" size="lg" onClick={() => setDraft(startCount(warehouseId))}>{t('count.start')}</Button>
      </div>
    )} />
  );
}

function Counting({ draft, name, stock, onChange, onDone }: { draft: CountDraft; name: string; stock: StockView; onChange: (d: CountDraft | null) => void; onDone: (documentId: string) => void }) {
  const { t } = useTranslation('stock');
  const f = useFormat();
  const [q, setQ] = useState('');
  // Süzgeç açıldığı andaki eksikler: yazılan satır parmağın altından kaybolmaz.
  const [left, setLeft] = useState<ReadonlySet<string> | null>(null);
  const [finishing, setFinishing] = useState(false);
  // Satırlar yalnız kendi miktarı değişince çizilir; yazarken hep son taslağın üstüne eklenmeli, yoksa önceki sayılanlar kaybolur.
  const latest = useRef(draft);
  const write = (i: IngredientView, qty: number | null) => {
    latest.current = setCount(latest.current, i, qty);
    onChange(latest.current);
  };
  const items = stock.ingredients;
  const counted = items.filter((i) => draft.lines[i.id]).length;
  const words = fold(q).split(/\s+/).filter(Boolean);
  const list = items.filter((i) => (!left || left.has(i.id)) && words.every((w) => fold(`${i.name} ${i.group}`).includes(w)));
  const groups = [...Map.groupBy(list, (i) => i.group)].sort(([a], [b]) => Number(!a) - Number(!b) || a.localeCompare(b, f.locale));
  const drop = async () => (!counted || (await confirm(t('count.dropAsk'), { body: t('count.dropBody', { count: counted }), yes: t('count.drop') }))) && onChange(null);
  return (
    <>
      <Page className="pt-4">
        <div className="mx-auto max-w-3xl">
          <div className="mb-3 flex items-baseline justify-between gap-3"><h1 className="min-w-0 truncate text-xl font-extrabold">{t('count.of', { name })}</h1><span className="shrink-0 text-sm text-muted">{t('count.startedAt', { at: f.dateTime(draft.startedAt) })}</span></div>
          <div className="mb-4 flex flex-wrap items-center gap-2">
            <SearchInput value={q} onChange={setQ} placeholder={t('search')} className="min-w-0 flex-1 basis-52" />
            <Chip className="!min-h-11" on={!!left} onClick={() => setLeft(left ? null : new Set(items.filter((i) => !draft.lines[i.id]).map((i) => i.id)))}>{t('count.left', { count: items.length - counted })}</Chip>
          </div>
          {groups.map(([group, rows]) => (
            <section key={group} className="mb-5">
              {groups.length > 1 || group ? <h2 className="mb-1.5 font-bold">{group || t('noGroup')}</h2> : null}
              <ul className="divide-y divide-line rounded-card border border-line bg-card">{rows.map((i) => <Row key={i.id} item={i} level={i.levels[draft.warehouseId] ?? 0} line={draft.lines[i.id]} onChange={(qty) => write(i, qty)} />)}</ul>
            </section>
          ))}
          {list.length ? null : <Empty icon={q ? SearchX : ClipboardCheck} title={q ? t('notFound', { q }) : t('count.allDone')} />}
        </div>
      </Page>
      <footer className="flex shrink-0 items-center gap-3 border-t border-line bg-card px-4 py-3 sm:px-6">
        <Button onClick={() => void drop()}>{t('count.drop')}</Button>
        <span className="num ml-auto text-muted">{t('count.progress', { n: counted, all: items.length })}</span>
        <Button tone="primary" disabled={!counted} onClick={() => setFinishing(true)}>{t('count.finish')}</Button>
      </footer>
      {finishing ? <Finish draft={draft} items={items.filter((i) => draft.lines[i.id])} left={items.length - counted} onClose={() => setFinishing(false)} onDone={onDone} /> : null}
    </>
  );
}
const Row = memo(function Row({ item, level, line, onChange }: { item: IngredientView; level: number; line: CountLine | undefined; onChange: (qty: number | null) => void }) {
  const { t } = useTranslation('stock');
  const m = useMeasure();
  const diff = line ? line.qty - line.seen : 0;
  return (
    <li className="flex items-center gap-3 px-4 py-2">
      <span className="min-w-0 flex-1"><span className="block font-semibold break-words">{item.name}</span>
        <span className="num block text-sm text-muted">{t('count.expected', { qty: m.show(line ? line.seen : level, item.unit) })}{diff ? <span className={clsx('ml-2 font-semibold', diff < 0 ? 'text-coral-text' : 'text-green-text')}>{m.delta(diff, item.unit)}</span> : null}</span>
      </span>
      <QtyInput label={t('count.countedOf', { name: item.name })} item={item} value={line?.qty ?? null} onChange={onChange} className="w-40 shrink-0 sm:w-48" />
    </li>
  );
}, (a, b) => a.item === b.item && a.level === b.level && a.line === b.line);

function Finish({ draft, items, left, onClose, onDone }: { draft: CountDraft; items: IngredientView[]; left: number; onClose: () => void; onDone: (documentId: string) => void }) {
  const { t } = useTranslation('stock');
  const f = useFormat();
  const m = useMeasure();
  const [reason, setReason] = useState('');
  const rows = items.map((i) => { const l = draft.lines[i.id] as CountLine; const diff = l.qty - l.seen; return { i, diff, cost: stockCost(diff, i.costPerThousand) }; }).filter((r) => r.diff).sort((a, b) => a.cost - b.cost);
  const total = sum(rows.map((r) => r.cost));
  const save = useCommand(() => api.post<StockDocumentView>('/stock/counts', countBody(draft, items, reason.trim())), { refresh, onDone: (d) => { toast(t('count.saved', { n: d.number })); onDone(d.id); } });
  return (
    <Modal open size="md" title={t('count.finish')} onClose={onClose} footer={<Button tone="primary" block size="lg" busy={save.isPending} onClick={() => save.mutate()}>{t('count.save')}</Button>}>
      <p className="mb-3 text-pretty text-muted">{t(rows.length ? 'count.diffs' : 'count.noDiffs', { count: rows.length })}{left ? ` ${t('count.untouched', { count: left })}` : ''}</p>
      {rows.length ? (
        <>
          <ul className="divide-y divide-line border-y border-line">{rows.map(({ i, diff, cost }) => <li key={i.id} className="flex items-baseline gap-3 py-2"><span className="min-w-0 flex-1 font-medium break-words">{i.name}</span><span className={clsx('num shrink-0 font-semibold', diff < 0 ? 'text-coral-text' : 'text-green-text')}>{m.delta(diff, i.unit)}</span><span className="num w-28 shrink-0 text-right text-muted">{f.money(cost)}</span></li>)}</ul>
          <p className="flex justify-between gap-4 py-3 text-lg font-bold"><span>{t('count.value')}</span><span className="num">{f.money(total)}</span></p>
        </>
      ) : null}
      <Field label={t('common:note')}><Input value={reason} maxLength={200} onChange={(e) => setReason(e.target.value)} /></Field>
    </Modal>
  );
}
