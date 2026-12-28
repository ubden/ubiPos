import type { CatalogView, LineModifier, OrderLineView, ProductView } from '@ubipos/contracts';
import { type OrderType, priceFor, sum } from '@ubipos/core';
import clsx from 'clsx';
import { Minus, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { defaultModifiers, defaultPortion, groupsOf } from '../../lib/catalog.ts';
import { useFormat } from '../../lib/format.ts';
import type { NewLine } from '../../lib/order-queue.ts';
import { useSettings } from '../../lib/session.ts';
import { Badge, Button, IconButton, Input, Modal, MoneyInput } from '../../ui/index.ts';

const QUICK = [500, 1000, 1500, 2000, 3000, 4000, 5000];
const Pick = ({ on, onClick, children, extra }: { on: boolean; onClick: () => void; children: React.ReactNode; extra?: React.ReactNode }) => (
  <button type="button" aria-pressed={on} onClick={onClick} className={clsx('flex min-h-12 items-center gap-2 rounded-ctl border-2 px-3.5 py-1.5 text-left leading-tight font-semibold transition-colors', on ? 'border-primary bg-primary-soft text-primary-text' : 'border-line bg-card hover:border-line-strong')}>{children}{extra}</button>
);

export function Stepper({ value, onChange, min = 1000, step = 1000 }: { value: number; onChange: (v: number) => void; min?: number; step?: number }) {
  const { t } = useTranslation('pos');
  const f = useFormat();
  return <span className="inline-flex items-center gap-1"><IconButton icon={Minus} tone="soft" label={t('less')} disabled={value <= min} onClick={() => onChange(Math.max(min, value - step))} /><output className="num min-w-14 text-center text-2xl font-bold">{f.qty(value)}</output><IconButton icon={Plus} tone="soft" label={t('moreQty')} onClick={() => onChange(value + step)} /></span>;
}

/** Porsiyon, seçenek, not ve servis sırası. Yeni ürün eklerken ve gönderilmemiş satırı düzenlerken aynı pencere açılır. */
export function LineDialog({ product, catalog, type, line, onClose, onSave, onDelete }: { product: ProductView; catalog: CatalogView; type: OrderType; line?: OrderLineView; onClose: () => void; onSave: (n: NewLine) => void; onDelete?: () => void }) {
  const { t } = useTranslation('pos');
  const f = useFormat();
  const { courses } = useSettings().orders;
  const groups = groupsOf(product, catalog);
  const [portionId, setPortion] = useState(line?.portionId ?? defaultPortion(product).id);
  const [mods, setMods] = useState<LineModifier[]>(line?.modifiers ?? defaultModifiers(groups));
  const [qty, setQty] = useState(line?.qty ?? 1000);
  const [note, setNote] = useState(line?.note ?? '');
  const [course, setCourse] = useState(line?.course ?? product.defaultCourse ?? 1);
  const portion = product.portions.find((p) => p.id === portionId) ?? defaultPortion(product);
  const [open, setOpen] = useState<number>(line?.unitPrice ?? priceFor(portion, type));
  const unit = product.openPrice ? open : line && line.portionId === portionId ? line.unitPrice : priceFor(portion, type);
  const total = Math.round(((unit + sum(mods.map((m) => m.price * m.qty))) * qty) / 1000);
  const countIn = (g: string) => sum(mods.filter((m) => m.groupId === g).map((m) => m.qty));
  const missing = groups.find((g) => countIn(g.id) < g.min);
  const toggle = (g: (typeof groups)[number], m: (typeof groups)[number]['modifiers'][number]) => {
    const mine = mods.find((x) => x.id === m.id);
    if (mine) return setMods(mods.filter((x) => x.id !== m.id));
    const add = { id: m.id, groupId: g.id, name: m.name, price: m.price, qty: 1 };
    // Tek seçimlik grupta yeni seçim eskisinin yerine geçer.
    if (g.max === 1) setMods([...mods.filter((x) => x.groupId !== g.id), add]);
    else if (countIn(g.id) < g.max) setMods([...mods, add]);
  };
  const notes = catalog.notes.filter((n) => !n.categoryId || n.categoryId === product.categoryId);
  const parts = note.split(', ').filter(Boolean);
  const save = () => onSave({ productId: product.id, portionId: portion.id, name: product.name, portionName: product.portions.length > 1 ? portion.name : null, unitPrice: unit, openPrice: product.openPrice, qty, modifiers: mods, note: note.trim(), course });
  return (
    <Modal open onClose={onClose} title={product.name} subtitle={product.description || undefined} size="md"
      footer={<>
        {onDelete ? <IconButton icon={Trash2} label={t('common:delete')} tone="plain" size="lg" className="text-coral-text" onClick={onDelete} /> : null}
        <Stepper value={qty} min={500} step={qty < 1000 ? 500 : 1000} onChange={setQty} />
        <Button tone="primary" size="lg" className="min-w-48 flex-1" disabled={!!missing} onClick={save}>{missing ? t('chooseFirst', { group: missing.name }) : line ? t('common:save') : t('add')}<span className="num ml-1">{f.money(total)}</span></Button>
      </>}>
      <div className="space-y-6">
        {product.openPrice ? <div><p className="mb-2 font-bold">{t('price')}</p><MoneyInput autoFocus value={open} onChange={(v) => setOpen(v ?? 0)} className="max-w-52" /></div> : null}
        {product.portions.length > 1 ? <div><p className="mb-2 font-bold">{t('portion')}</p><div className="flex flex-wrap gap-2">{product.portions.map((p) => <Pick key={p.id} on={p.id === portionId} onClick={() => setPortion(p.id)} extra={<span className="num font-medium text-muted">{f.short(priceFor(p, type))}</span>}>{p.name}</Pick>)}</div></div> : null}
        {groups.map((g) => (
          <div key={g.id}>
            <p className="mb-2 flex items-center gap-2 font-bold">{g.name}{g.min > 0 ? <Badge hue={countIn(g.id) < g.min ? 'coral' : 'green'}>{t('required')}</Badge> : null}{g.max > 1 ? <span className="text-sm font-normal text-muted">{t('upTo', { max: g.max })}</span> : null}</p>
            <div className="flex flex-wrap gap-2">{g.modifiers.map((m) => <Pick key={m.id} on={mods.some((x) => x.id === m.id)} onClick={() => toggle(g, m)} extra={m.price ? <span className="num font-medium text-muted">+{f.short(m.price)}</span> : null}>{m.name}</Pick>)}</div>
          </div>
        ))}
        <div><p className="mb-2 font-bold">{t('quantity')}</p><div className="flex flex-wrap gap-2">{QUICK.map((q) => <Pick key={q} on={q === qty} onClick={() => setQty(q)}><span className="num min-w-6 text-center text-xl">{f.qty(q)}</span></Pick>)}</div></div>
        <div>
          <p className="mb-2 font-bold">{t('note')}</p>
          {notes.length ? <div className="mb-2.5 flex flex-wrap gap-2">{notes.map((n) => <button key={n.id} type="button" aria-pressed={parts.includes(n.text)} onClick={() => setNote((parts.includes(n.text) ? parts.filter((x) => x !== n.text) : [...parts, n.text]).join(', '))} className={clsx('min-h-10 rounded-full border px-3.5 text-[15px] font-medium', parts.includes(n.text) ? 'border-primary bg-primary text-white' : 'border-line-strong hover:bg-sunk')}>{n.text}</button>)}</div> : null}
          <Input value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} placeholder={t('notePlaceholder')} aria-label={t('note')} />
        </div>
        {courses ? <div><p className="mb-2 font-bold">{t('course')}</p><div className="flex flex-wrap gap-2">{[1, 2, 3, 4].map((c) => <Pick key={c} on={c === course} onClick={() => setCourse(c)}>{t('courseN', { n: c })}</Pick>)}</div></div> : null}
      </div>
    </Modal>
  );
}
