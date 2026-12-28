import clsx from 'clsx';
import { formatMoney, parseMoney } from '@ubipos/core';
import { Check, ImagePlus, Search, Trash2, X } from 'lucide-react';
import { type ComponentProps, type ReactNode, useEffect, useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { api, fileUrl } from '../lib/api.ts';
import { useFormat } from '../lib/format.ts';
import { showError } from '../lib/toast.ts';
import { IconButton, Spinner } from './button.tsx';

export const inputClass = 'h-11 w-full rounded-ctl border border-line-strong bg-card px-3.5 placeholder:text-muted/70 disabled:opacity-50 aria-invalid:border-coral';
/** Etiket ve açıklama; içindeki ilk girişe bağlanır. */
export function Field({ label, hint, error, children, className }: { label: ReactNode; hint?: ReactNode; error?: ReactNode; children: ReactNode; className?: string }) {
  return (
    // biome-ignore lint/a11y/noLabelWithoutControl: giriş alanı children ile gelir
    <label className={clsx('block', className)}>
      <span className="mb-1.5 block text-sm font-semibold">{label}</span>
      {children}
      {error ? <span className="mt-1.5 block text-sm font-medium text-coral-text">{error}</span> : hint ? <span className="mt-1.5 block text-sm text-pretty text-muted">{hint}</span> : null}
    </label>
  );
}
export const Input = ({ className, ...p }: ComponentProps<'input'>) => <input {...p} className={clsx(inputClass, className)} />;
export const Textarea = ({ className, ...p }: ComponentProps<'textarea'>) => <textarea rows={3} {...p} className={clsx(inputClass, 'h-auto py-2.5 leading-relaxed', className)} />;

export function Select<T extends string>({ value, onChange, options, className, label, ...p }: { value: T; onChange: (v: T) => void; options: { value: T; label: string }[]; className?: string; label?: string; disabled?: boolean }) {
  return (
    <select {...p} aria-label={label} value={value} onChange={(e) => onChange(e.target.value as T)} className={clsx(inputClass, 'pr-8', className)}>
      {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
    </select>
  );
}

/** Tutar girişi; "12,5" ve "12.50" aynı şeydir. Değer kuruş olarak tutulur. */
export function MoneyInput({ value, onChange, className, nullable, ...p }: Omit<ComponentProps<'input'>, 'value' | 'onChange'> & { value: number | null; onChange: (v: number | null) => void; nullable?: boolean }) {
  const { currency, locale } = useFormat();
  const show = (v: number | null) => (v === null ? '' : formatMoney(v, currency, locale, { plain: true }));
  const [text, setText] = useState(show(value));
  const own = useRef(value);
  useEffect(() => {
    if (own.current === value) return;
    own.current = value;
    setText(show(value));
  });
  const symbol = formatMoney(0, currency, locale).replace(/[\d.,\s]/g, '');
  return (
    <span className={clsx('relative block', className)}>
      <input {...p} inputMode="decimal" value={text} className={clsx(inputClass, 'num pr-9 text-right text-[17px] font-semibold')}
        onFocus={(e) => e.target.select()} onBlur={(e) => { setText(show(value)); p.onBlur?.(e); }}
        onChange={(e) => {
          setText(e.target.value);
          const v = e.target.value.trim() === '' ? (nullable ? null : 0) : parseMoney(e.target.value, currency);
          if (v === null && !(nullable && e.target.value.trim() === '')) return;
          own.current = v;
          onChange(v);
        }} />
      <span aria-hidden className="pointer-events-none absolute inset-y-0 right-3.5 grid place-items-center text-muted">{symbol}</span>
    </span>
  );
}
export function NumberInput({ value, onChange, min = 0, max = 100_000, className, ...p }: Omit<ComponentProps<'input'>, 'value' | 'onChange' | 'min' | 'max'> & { value: number; onChange: (v: number) => void; min?: number; max?: number }) {
  const [text, setText] = useState(String(value));
  const own = useRef(value);
  useEffect(() => {
    if (own.current === value) return;
    own.current = value;
    setText(String(value));
  }, [value]);
  return (
    <input {...p} inputMode="numeric" value={text} className={clsx(inputClass, 'num', className)} onFocus={(e) => e.target.select()} onBlur={() => setText(String(value))}
      onChange={(e) => {
        const s = e.target.value.replace(/[^\d-]/g, '');
        setText(s);
        const v = Number.parseInt(s, 10);
        if (Number.isNaN(v)) return;
        own.current = Math.min(max, Math.max(min, v));
        onChange(own.current);
      }} />
  );
}

const Track = ({ on }: { on: boolean }) => (
  <span aria-hidden className={clsx('relative h-7 w-12 shrink-0 rounded-full transition-colors peer-focus-visible:outline-3 peer-focus-visible:outline-primary-text', on ? 'bg-green' : 'bg-line-strong')}>
    <span className={clsx('absolute top-0.5 size-6 rounded-full bg-white shadow-sm transition-[left]', on ? 'left-[22px]' : 'left-0.5')} />
  </span>
);
export function Switch({ checked, onChange, label, hint, disabled }: { checked: boolean; onChange: (v: boolean) => void; label: ReactNode; hint?: ReactNode; disabled?: boolean }) {
  return (
    <label className={clsx('flex min-h-11 items-center gap-4 py-1.5', disabled && 'opacity-50')}>
      <span className="min-w-0 flex-1"><span className="block font-medium">{label}</span>{hint ? <span className="block text-sm text-pretty text-muted">{hint}</span> : null}</span>
      <input type="checkbox" role="switch" aria-checked={checked} checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} className="peer sr-only" />
      <Track on={checked} />
    </label>
  );
}
/** Yazısı yanında duran satırlar için yalnız düğme; ad ekran okuyucuya verilir. */
export function Toggle({ checked, onChange, label, disabled }: { checked: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean }) {
  return (
    <label className={clsx('flex min-h-11 shrink-0 items-center', disabled && 'opacity-50')}>
      <input type="checkbox" role="switch" aria-label={label} aria-checked={checked} checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} className="peer sr-only" />
      <Track on={checked} />
    </label>
  );
}
export function Checkbox({ checked, onChange, label, disabled }: { checked: boolean; onChange: (v: boolean) => void; label: ReactNode; disabled?: boolean }) {
  return (
    <label className={clsx('flex min-h-11 items-center gap-3', disabled && 'opacity-50')}>
      <input type="checkbox" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} className="peer sr-only" />
      <span aria-hidden className={clsx('grid size-6 shrink-0 place-items-center rounded-md border-2 peer-focus-visible:outline-3 peer-focus-visible:outline-primary-text', checked ? 'border-primary bg-primary text-white' : 'border-line-strong')}>{checked ? <Check className="size-4" strokeWidth={3.5} /> : null}</span>
      <span className="min-w-0">{label}</span>
    </label>
  );
}

export const PALETTE = ['#1746a2', '#2f6690', '#0f8b8d', '#3f7d20', '#7a8b2e', '#c98a1b', '#d9622b', '#b23a2e', '#a23b72', '#7a5c99', '#6b4f3a', '#566876'];
export function ColorPicker({ value, onChange, label }: { value: string; onChange: (v: string) => void; label: string }) {
  const id = useId();
  return (
    <fieldset>
      <legend className="mb-1.5 text-sm font-semibold">{label}</legend>
      <div className="flex flex-wrap gap-2">
        {[...new Set([...PALETTE, value])].map((c) => (
          <label key={c} className="relative size-10">
            <input type="radio" name={id} aria-label={c} checked={c === value} onChange={() => onChange(c)} className="peer sr-only" />
            <span className="grid size-10 place-items-center rounded-full border-2 border-card text-white ring-primary-text peer-checked:ring-3 peer-focus-visible:ring-3" style={{ background: c }}>{c === value ? <Check className="size-5" strokeWidth={3} /> : null}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

export function SearchInput({ value, onChange, placeholder, className, autoFocus }: { value: string; onChange: (v: string) => void; placeholder: string; className?: string; autoFocus?: boolean }) {
  const { t } = useTranslation();
  return (
    <span className={clsx('relative block', className)}>
      <Search aria-hidden className="pointer-events-none absolute top-1/2 left-3.5 size-5 -translate-y-1/2 text-muted" />
      <input type="search" value={value} autoFocus={autoFocus} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} aria-label={placeholder} enterKeyHint="search" className={clsx(inputClass, 'pr-11 pl-11 [&::-webkit-search-cancel-button]:hidden')} />
      {value ? <IconButton icon={X} label={t('common:clear')} size="sm" className="absolute top-1 right-1" onClick={() => onChange('')} /> : null}
    </span>
  );
}

export function ImagePicker({ value, onChange, label }: { value: string | null; onChange: (id: string | null) => void; label: string }) {
  const { t } = useTranslation();
  const [busy, setBusy] = useState(false);
  const pick = async (f: File | undefined) => {
    if (!f) return;
    setBusy(true);
    try {
      onChange(await api.upload(f));
    } catch (e) {
      showError(e);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div>
      <div className="mb-1.5 text-sm font-semibold">{label}</div>
      <div className="flex items-center gap-3">
        <label className="grid size-28 place-items-center overflow-hidden rounded-card border-2 border-dashed border-line-strong bg-sunk text-muted hover:border-primary focus-within:border-primary">
          <input type="file" accept="image/*" className="sr-only" onChange={(e) => void pick(e.target.files?.[0])} />
          {busy ? <Spinner /> : value ? <img src={fileUrl(value)} alt="" className="size-full object-cover" /> : <span className="grid justify-items-center gap-1 text-sm"><ImagePlus aria-hidden />{t('common:addImage')}</span>}
        </label>
        {value ? <IconButton icon={Trash2} label={t('common:removeImage')} onClick={() => onChange(null)} /> : null}
      </div>
    </div>
  );
}
