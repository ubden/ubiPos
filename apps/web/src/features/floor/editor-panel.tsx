import clsx from 'clsx';
import {
  AlignCenterHorizontal, AlignCenterVertical, AlignEndHorizontal, AlignEndVertical, AlignHorizontalSpaceAround, AlignStartHorizontal, AlignStartVertical, AlignVerticalSpaceAround, CopyPlus, Minus, Plus, RotateCcw, RotateCw, Trash2,
} from 'lucide-react';
import { type PointerEvent as Press, type Ref, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button, Field, IconButton, Input, NumberInput } from '../../ui/index.ts';
import { columnsFor, DECORS, type DecorKind, type Edge, isEven, isTable, maxColumns, type PlanItem, type PlanTable, SHAPES, sizeForSeats, type TableShape } from './editor-geometry.ts';

/** Şeklin küçük çizimi; simge yerine masanın kendisi gibi görünür. */
export function ShapeIcon({ kind }: { kind: TableShape | DecorKind }) {
  const box = { square: 'size-6 rounded-[5px]', round: 'size-6 rounded-full', rect: 'h-5 w-9 rounded-[5px]', booth: 'h-5 w-9 rounded-[9px] border-y-[5px]', bar: 'h-3 w-10 rounded-[3px]', wall: 'h-1 w-9 rounded-sm bg-current', door: 'h-2 w-7 rounded-sm border-dashed', counter: 'h-5 w-9 rounded-[4px] bg-current/20', plant: 'size-5 rounded-full bg-green-soft !border-green-text', text: '' }[kind];
  return <span aria-hidden className="grid h-7 place-items-center">{kind === 'text' ? <span className="text-xl leading-none font-extrabold">Aa</span> : <span className={clsx('block border-2 border-current', box)} />}</span>;
}
/** Dokununca boş yere ekler, sürükleyince bırakılan yere. */
export function Palette({ onAdd, onDrag, onBulk, tall }: { onAdd: (k: TableShape | DecorKind) => void; onDrag: (k: TableShape | DecorKind, e: Press) => void; onBulk: () => void; tall?: boolean }) {
  const { t } = useTranslation('editor');
  const cell = clsx('flex shrink-0 flex-col items-center justify-center gap-1 rounded-ctl px-2 text-[13px] leading-none font-semibold text-muted hover:bg-sunk hover:text-ink', tall ? 'h-16 min-w-[70px]' : 'h-14 min-w-[74px]');
  const item = (k: TableShape | DecorKind, label: string) => <button key={k} type="button" onClick={() => onAdd(k)} onPointerDown={(e) => e.button === 0 && onDrag(k, e)} className={cell} style={{ touchAction: 'pan-x' }}><ShapeIcon kind={k} />{label}</button>;
  return (
    <div role="toolbar" aria-label={t('add')} className="no-bar flex min-w-0 items-center gap-0.5 overflow-x-auto px-2">
      {SHAPES.map((k) => item(k, t(`shape.${k}`)))}
      <button type="button" onClick={onBulk} className={clsx(cell, '!text-primary-text')}><span aria-hidden className="grid h-7 grid-cols-3 place-content-center gap-1">{Array.from({ length: 6 }, (_, i) => <span key={i} className="size-2 rounded-[2px] bg-current" />)}</span>{t('bulk.short')}</button>
      <span aria-hidden className="mx-1 h-9 w-px shrink-0 bg-line-strong" />
      {DECORS.map((k) => item(k, t(`decor.${k}`)))}
    </div>
  );
}

export function Stepper({ value, onChange, min, max, step = 1, label }: { value: number; onChange: (v: number) => void; min: number; max: number; step?: number; label: string }) {
  const { t } = useTranslation('editor');
  return (
    <span className="flex items-center gap-1">
      <IconButton icon={Minus} tone="soft" label={t('less', { what: label })} disabled={value <= min} onClick={() => onChange(Math.max(min, value - step))} />
      <NumberInput aria-label={label} value={value} min={min} max={max} onChange={onChange} className="!w-16 text-center text-lg font-bold" />
      <IconButton icon={Plus} tone="soft" label={t('more', { what: label })} disabled={value >= max} onClick={() => onChange(Math.min(max, value + step))} />
    </span>
  );
}
const ShapePick = ({ value, onChange }: { value: TableShape | null; onChange: (s: TableShape) => void }) => {
  const { t } = useTranslation('editor');
  return (
    <div role="radiogroup" aria-label={t('shapeLabel')} className="grid grid-cols-5 gap-1.5">
      {SHAPES.map((s) => <button key={s} type="button" role="radio" aria-checked={s === value} aria-label={t(`shape.${s}`)} title={t(`shape.${s}`)} onClick={() => onChange(s)} className={clsx('grid h-11 min-w-0 place-items-center rounded-ctl border', s === value ? 'border-primary bg-primary-soft text-primary-text' : 'border-line-strong text-muted hover:bg-sunk')}><ShapeIcon kind={s} /></button>)}
    </div>
  );
};

export interface PanelActions {
  rename: (name: string) => void; seats: (n: number) => void; shape: (s: TableShape) => void; label: (text: string) => void; size: (w: number, h: number) => void;
  turn: (by: number) => void; align: (e: Edge) => void; distribute: (axis: 'x' | 'y') => void; duplicate: () => void; remove: () => void;
}
const EDGES: [Edge, typeof AlignStartVertical][] = [['left', AlignStartVertical], ['center', AlignCenterVertical], ['right', AlignEndVertical], ['top', AlignStartHorizontal], ['middle', AlignCenterHorizontal], ['bottom', AlignEndHorizontal]];
const same = <T,>(xs: T[]): T | null => (new Set(xs).size === 1 ? (xs[0] as T) : null);

/** Seçili öğelerin ayarları. Birden çok masada kişi ve şekil hepsine birden uygulanır. */
export function Inspector({ items, act, mark, nameRef }: { items: PlanItem[]; act: PanelActions; mark: string | undefined; nameRef?: Ref<HTMLInputElement> }) {
  const { t } = useTranslation('editor');
  const one = items.length === 1 ? (items[0] as PlanItem) : null;
  const tables = items.filter(isTable);
  const seats = same(tables.map((x) => x.seats));
  return (
    <div className="space-y-5">
      {one && isTable(one) ? <Field label={t('name')} error={mark}><Input ref={nameRef} value={one.name} maxLength={20} aria-invalid={!!mark} onChange={(e) => act.rename(e.target.value)} className="num !text-xl font-bold" /></Field> : null}
      {one && !isTable(one) && (one.kind === 'text' || one.kind === 'counter') ? <Field label={t('label')}><Input ref={nameRef} value={one.label ?? ''} maxLength={60} onChange={(e) => act.label(e.target.value)} /></Field> : null}
      {tables.length && tables.length === items.length ? (
        <>
          <div>
            <p className="mb-1.5 text-sm font-semibold">{t('seats')}</p>
            <Stepper label={t('seats')} value={seats ?? (tables[0] as PlanTable).seats} min={1} max={100} onChange={act.seats} />
            <div className="mt-2 flex gap-1.5">{[2, 4, 6, 8, 10].map((n) => <button key={n} type="button" aria-label={t('seatsN', { count: n })} aria-pressed={seats === n} onClick={() => act.seats(n)} className={clsx('num h-11 flex-1 rounded-ctl border text-[17px] font-semibold', seats === n ? 'border-primary bg-primary-soft text-primary-text' : 'border-line-strong hover:bg-sunk')}>{n}</button>)}</div>
          </div>
          <div><p className="mb-1.5 text-sm font-semibold">{t('shapeLabel')}</p><ShapePick value={same(tables.map((x) => x.shape))} onChange={act.shape} /></div>
        </>
      ) : null}
      {items.length > 1 ? (
        <div>
          <p className="mb-1.5 text-sm font-semibold">{t('align.title')}</p>
          <div className="grid grid-cols-6 gap-1">{EDGES.map(([e, icon]) => <IconButton key={e} icon={icon} tone="soft" className="!w-full" label={t(`align.${e}`)} onClick={() => act.align(e)} />)}</div>
          {items.length > 2 ? <div className="mt-1.5 grid grid-cols-2 gap-1.5"><Button icon={AlignHorizontalSpaceAround} tone="soft" onClick={() => act.distribute('x')}>{t('align.x')}</Button><Button icon={AlignVerticalSpaceAround} tone="soft" onClick={() => act.distribute('y')}>{t('align.y')}</Button></div> : null}
        </div>
      ) : null}
      <div>
        <p className="mb-1.5 text-sm font-semibold">{t('turn')}{one ? <span className="num ml-2 font-normal text-muted">{one.rotation}°</span> : null}</p>
        <div className="grid grid-cols-3 gap-1.5"><Button icon={RotateCcw} tone="soft" onClick={() => act.turn(-15)}><span className="num">15°</span></Button><Button icon={RotateCw} tone="soft" onClick={() => act.turn(15)}><span className="num">15°</span></Button><Button icon={RotateCw} tone="soft" onClick={() => act.turn(90)}><span className="num">90°</span></Button></div>
      </div>
      {one ? (
        <div className="space-y-1.5">
          <p className="text-sm font-semibold">{t('size')}</p>
          <Sizer label={t(isEven(one) ? 'size' : 'width')} hidden={isEven(one)} onMinus={() => act.size(one.w - 16, one.h)} onPlus={() => act.size(one.w + 16, one.h)} />
          {isEven(one) ? null : <Sizer label={t('depth')} onMinus={() => act.size(one.w, one.h - 16)} onPlus={() => act.size(one.w, one.h + 16)} />}
        </div>
      ) : null}
      <div className="grid grid-cols-2 gap-2 border-t border-line pt-4"><Button icon={CopyPlus} onClick={act.duplicate}>{t('duplicate')}</Button><Button icon={Trash2} onClick={act.remove}>{t('common:delete')}</Button></div>
    </div>
  );
}
function Sizer({ label, hidden, onMinus, onPlus }: { label: string; hidden?: boolean; onMinus: () => void; onPlus: () => void }) {
  const { t } = useTranslation('editor');
  return <div className="flex items-center gap-1.5"><span className={clsx('w-20 shrink-0 text-[15px] text-muted', hidden && 'sr-only')}>{label}</span><Button icon={Minus} tone="soft" className="flex-1" aria-label={t('less', { what: label })} onClick={onMinus} /><Button icon={Plus} tone="soft" className="flex-1" aria-label={t('more', { what: label })} onClick={onPlus} /></div>;
}

export interface BulkInput { count: number; columns: number; shape: TableShape; seats: number; first: string }
/** Bir seferde sıralı masa ekleme; küçük çizim sonucu önceden gösterir. */
export function BulkForm({ width, first, onAdd, simple }: { width: number; first: string; onAdd: (v: BulkInput) => void; simple?: boolean }) {
  const { t } = useTranslation('editor');
  const [count, setCount] = useState(12);
  const [shape, setShape] = useState<TableShape>('square');
  const [seats, setSeats] = useState(4);
  const [own, setOwn] = useState<number | null>(null);
  const [name, setName] = useState(first);
  const size = sizeForSeats(shape, seats);
  const max = maxColumns(width, size.w);
  const columns = Math.min(max, own ?? columnsFor(count, max));
  return (
    <form className="space-y-5" onSubmit={(e) => { e.preventDefault(); onAdd({ count, columns, shape, seats, first: name.trim() || first }); }}>
      <div className="grid grid-cols-[repeat(auto-fit,minmax(180px,1fr))] gap-x-6 gap-y-4">
        <div><p className="mb-1.5 text-sm font-semibold">{t('bulk.count')}</p><Stepper label={t('bulk.count')} value={count} min={1} max={60} onChange={setCount} /></div>
        <div><p className="mb-1.5 text-sm font-semibold">{t('seats')}</p><Stepper label={t('seats')} value={seats} min={1} max={24} onChange={setSeats} /></div>
        {simple ? null : <><div><p className="mb-1.5 text-sm font-semibold">{t('bulk.columns')}</p><Stepper label={t('bulk.columns')} value={columns} min={1} max={max} onChange={setOwn} /></div><Field label={t('bulk.first')}><Input value={name} maxLength={20} onChange={(e) => setName(e.target.value)} className="num !w-40 !text-lg font-bold" /></Field></>}
      </div>
      <div><p className="mb-1.5 text-sm font-semibold">{t('shapeLabel')}</p><ShapePick value={shape} onChange={setShape} /></div>
      {simple ? null : (
        <div aria-hidden className="grid max-h-44 justify-center gap-1.5 overflow-hidden rounded-card bg-sunk p-3" style={{ gridTemplateColumns: `repeat(${columns}, ${Math.min(40, 340 / columns - 6)}px)` }}>
          {Array.from({ length: count }, (_, i) => <span key={i} className="border-2 border-line-strong bg-card" style={{ aspectRatio: size.w / size.h, borderRadius: shape === 'round' ? 99 : 5 }} />)}
        </div>
      )}
      <Button type="submit" tone="primary" size="lg" block>{t('bulk.yes', { count })}</Button>
    </form>
  );
}

const KEYS: [string, string][] = [['moveKey', '← ↑ → ↓'], ['multiKey', 'Shift'], ['copyKey', 'Ctrl C, V'], ['duplicateKey', 'Ctrl D'], ['undoKey', 'Ctrl Z']];
/** Seçim yokken sağ panel: ne yapılacağı ve bölgenin özeti. */
export function Tips({ tables, seats, keys }: { tables: number; seats: number; keys: boolean }) {
  const { t } = useTranslation('editor');
  return (
    <div className="space-y-5">
      <dl className="grid grid-cols-2 gap-3">{([['tables', tables], ['chairs', seats]] as const).map(([k, v]) => <div key={k} className="rounded-ctl bg-sunk px-3.5 py-2.5"><dt className="text-sm text-muted">{t(k)}</dt><dd className="num text-2xl font-bold">{v}</dd></div>)}</dl>
      <p className="text-[15px] leading-relaxed text-pretty text-muted">{t('tip')}</p>
      {keys ? <dl className="space-y-2 text-[15px]">{KEYS.map(([k, press]) => <div key={k} className="flex items-baseline justify-between gap-3"><dt className="text-muted">{t(`keys.${k}`)}</dt><dd className="num shrink-0 font-semibold">{press}</dd></div>)}</dl> : null}
    </div>
  );
}
