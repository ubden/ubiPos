import type { IngredientView } from '@ubipos/contracts';
import { formatMeasure, parseMeasure, PRICE_SCALE, SCALES, type Scale, stockCost, type StockUnit } from '@ubipos/core';
import clsx from 'clsx';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useFormat } from '../../lib/format.ts';
import { inputClass } from '../../ui/index.ts';

export type Measured = Pick<IngredientView, 'unit' | 'packName' | 'packSize'>;
/** Miktar ve birim fiyat yazımı: 1500 g → "1,5 kg", kilosu 420,00 ₺ → "420,00 ₺/kg". */
export function useMeasure() {
  const { t } = useTranslation('stock');
  const f = useFormat();
  return useMemo(() => {
    const show = (qty: number, unit: StockUnit) => {
      const { text, key } = formatMeasure(qty, unit, f.locale);
      return `${text}\u00a0${t(`unit.${key}`)}`;
    };
    return {
      show,
      /** Değişim: artış da işaretiyle yazılır. */
      delta: (qty: number, unit: StockUnit) => `${qty > 0 ? '+' : ''}${show(qty, unit)}`,
      price: (costPerThousand: number, unit: StockUnit) => `${f.money(stockCost(PRICE_SCALE[unit].size, costPerThousand))}/${t(`unit.${PRICE_SCALE[unit].key}`)}`,
      pack: (i: Measured) => (i.packSize ? `${i.packName}, ${show(i.packSize, i.unit)}` : ''),
    };
  }, [t, f]);
}

const scalesOf = (i: Measured): Scale[] => [...SCALES[i.unit], ...(i.packSize ? [{ key: 'pack', size: i.packSize, names: [i.packName] }] : [])];
export type Prefer = 'small' | 'big' | 'pack';
function startScale(scales: Scale[], i: Measured, value: number | null, prefer: Prefer): Scale {
  const [small] = SCALES[i.unit];
  const big = PRICE_SCALE[i.unit];
  const pack = scales.find((s) => s.key === 'pack');
  if (prefer === 'pack' && pack && (value === null || value % pack.size === 0)) return pack;
  if (value === null || value === 0) return prefer === 'small' ? (small as Scale) : big;
  return value >= big.size ? big : (small as Scale);
}

/** Miktar girişi: ölçü yandan seçilir veya "1,5 kg" gibi yazılır. Boş veya anlaşılmayan yazı `null` verir. */
export function QtyInput({ value, onChange, item, prefer = 'big', label, className, autoFocus, invalid, onEnter }: { value: number | null; onChange: (v: number | null) => void; item: Measured; prefer?: Prefer; label: string; className?: string; autoFocus?: boolean; invalid?: boolean; onEnter?: () => void }) {
  const { t } = useTranslation('stock');
  const { locale } = useFormat();
  const scales = useMemo(() => scalesOf(item), [item]);
  const [picked, setPicked] = useState(() => startScale(scales, item, value, prefer).key);
  // Malzemenin birimi veya paketi değişmiş olabilir.
  const scale = scales.find((s) => s.key === picked) ?? startScale(scales, item, value, prefer);
  const write = (v: number | null, s: Scale) => (v === null ? '' : formatMeasure(v, item.unit, locale, s, false).text);
  const [text, setText] = useState(() => write(value, scale));
  const own = useRef(value);
  useEffect(() => {
    if (own.current === value) return;
    own.current = value;
    setText(write(value, scale));
  });
  const emit = (s: string, by: Scale) => {
    const v = s.trim() ? (parseMeasure(s, scales, by, locale)?.qty ?? null) : null;
    own.current = v;
    onChange(v);
  };
  const settle = () => {
    const r = parseMeasure(text, scales, scale, locale);
    if (!r || !/\p{L}/u.test(text)) return;
    setPicked(r.scale.key);
    setText(write(r.qty, r.scale));
  };
  const wrong = invalid || (!!text.trim() && !parseMeasure(text, scales, scale, locale));
  const name = (s: Scale) => (s.key === 'pack' ? item.packName : t(`unit.${s.key}`));
  return (
    <span className={clsx('flex', className)}>
      <input inputMode="decimal" autoComplete="off" autoFocus={autoFocus} aria-label={label} aria-invalid={wrong || undefined} value={text} onFocus={(e) => e.target.select()} onBlur={settle}
        onChange={(e) => { setText(e.target.value); emit(e.target.value, scale); }} onKeyDown={(e) => { if (e.key === 'Enter' && onEnter) { e.preventDefault(); settle(); onEnter(); } }}
        className={clsx(inputClass, 'num min-w-0 flex-1 rounded-r-none !px-2.5 text-right text-[17px] font-semibold focus:z-10')} />
      {scales.length > 1 ? (
        <select aria-label={t('unitOf', { name: label })} value={scale.key} onChange={(e) => { const next = scales.find((s) => s.key === e.target.value) as Scale; setPicked(next.key); emit(text.replace(/[^\d.,]/g, ''), next); }} className={clsx(inputClass, '-ml-px !w-[84px] shrink-0 rounded-l-none !px-2 font-medium focus:z-10')}>
          {scales.map((s) => <option key={s.key} value={s.key}>{name(s)}</option>)}
        </select>
      ) : <span className="-ml-px grid h-11 shrink-0 place-items-center rounded-r-ctl border border-line-strong bg-sunk px-3 text-[15px] text-muted">{name(scale)}</span>}
    </span>
  );
}
