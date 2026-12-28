import clsx from 'clsx';
import { Delete } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Spinner } from './button.tsx';

const KEY = 'num grid h-16 place-items-center rounded-ctl bg-sunk text-[26px] font-semibold transition-colors select-none hover:bg-line active:bg-line-strong';

/** PIN uzunluğu biliniyorsa son hanede kendiliğinden denenir; bilinmiyorsa onay düğmesi çıkar. */
export function PinPad({ onSubmit, busy, error, length = null, className }: { onSubmit: (pin: string) => void; busy?: boolean; error?: string | null; length?: number | null; className?: string }) {
  const { t } = useTranslation();
  const [pin, setPin] = useState('');
  const box = useRef<HTMLDivElement>(null);
  const press = (d: string) => {
    if (busy) return;
    setPin((p) => {
      const next = (p + d).slice(0, 8);
      if (next.length === length && p.length < length) queueMicrotask(() => onSubmit(next));
      return next;
    });
  };
  useEffect(() => {
    if (error) setPin('');
  }, [error]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (/^\d$/.test(e.key)) press(e.key);
      else if (e.key === 'Backspace') setPin((p) => p.slice(0, -1));
      else if (e.key === 'Enter' && pin.length >= 4) onSubmit(pin);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });
  return (
    <div ref={box} className={clsx('w-[300px] max-w-full', className)}>
      <div key={error ?? 'ok'} className={clsx('mb-2 flex h-10 items-center justify-center gap-3.5', error && 'animate-shake')} aria-hidden>
        {busy ? <Spinner /> : Array.from({ length: Math.max(length ?? 4, pin.length) }, (_, i) => <span key={i} className={clsx('size-4 rounded-full border-2 transition-colors', i < pin.length ? 'border-primary bg-primary' : 'border-line-strong')} />)}
      </div>
      <p role="alert" className="mb-2 min-h-6 text-center text-[15px] font-medium text-coral-text">{error}</p>
      <div className="grid grid-cols-3 gap-2.5">
        {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((d) => <button key={d} type="button" className={KEY} onClick={() => press(d)}>{d}</button>)}
        {length === null && pin.length >= 4 ? <button type="button" className={clsx(KEY, 'font-sans text-base')} onClick={() => onSubmit(pin)}>{t('common:ok')}</button> : <span />}
        <button type="button" className={KEY} onClick={() => press('0')}>0</button>
        <button type="button" aria-label={t('common:delete')} className={KEY} onClick={() => setPin((p) => p.slice(0, -1))}><Delete aria-hidden className="size-7" /></button>
      </div>
    </div>
  );
}

/** Tutar tuşları: kuruş ayrı yazılmaz, rakamlar sağdan dolar. */
export function MoneyPad({ value, onChange, className }: { value: number; onChange: (v: number) => void; className?: string }) {
  const { t } = useTranslation();
  const add = (d: string) => {
    const next = Number(`${value}${d}`);
    if (next <= 99_999_999) onChange(next);
  };
  return (
    <div className={clsx('grid grid-cols-3 gap-2', className)}>
      {['7', '8', '9', '4', '5', '6', '1', '2', '3', '00', '0'].map((d) => <button key={d} type="button" className={clsx(KEY, 'h-14')} onClick={() => add(d)}>{d}</button>)}
      <button type="button" aria-label={t('common:delete')} className={clsx(KEY, 'h-14')} onClick={() => onChange(Math.floor(value / 10))} onDoubleClick={() => onChange(0)}><Delete aria-hidden className="size-6" /></button>
    </div>
  );
}
