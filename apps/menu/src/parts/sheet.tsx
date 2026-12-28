import { type ReactNode, useEffect, useRef } from 'react';
import { useModel } from '../model.ts';
import { Icon } from './icons.tsx';

/** Alttan açılan pencere. Tarayıcının kendi dialog öğesi odağı içeride tutar ve Esc ile kapanır. */
export function Sheet({ title, children, footer, picture, hideTitle }: { title: string; children: ReactNode; footer?: ReactNode; picture?: ReactNode; hideTitle?: boolean }) {
  const { t, close } = useModel();
  const box = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = box.current;
    if (!el?.open) el?.showModal();
    document.documentElement.classList.add('locked');
    return () => document.documentElement.classList.remove('locked');
  }, []);
  return (
    // biome-ignore lint/a11y/useKeyWithClickEvents: Esc tuşu onCancel ile gelir
    <dialog ref={box} className="sheet" aria-label={title} onCancel={(e) => { e.preventDefault(); close(); }} onClick={(e) => e.target === box.current && close()}>
      <div className="sheet-in">
        <button type="button" className="round sheet-close" aria-label={t('close')} onClick={close}><Icon name="close" /></button>
        <div className="sheet-body">
          {picture}
          <div className="sheet-pad">{hideTitle ? null : <h2 className="sheet-title">{title}</h2>}{children}</div>
        </div>
        {footer ? <div className="sheet-foot">{footer}</div> : null}
      </div>
    </dialog>
  );
}
export function Stepper({ value, onChange, min = 1, label }: { value: number; onChange: (v: number) => void; min?: number; label: string }) {
  const { t } = useModel();
  return (
    <div className="stepper" role="group" aria-label={label}>
      <button type="button" aria-label={value <= 1 && min === 0 ? t('remove') : t('less')} disabled={value <= min} onClick={() => onChange(value - 1)}><Icon name={value <= 1 && min === 0 ? 'trash' : 'minus'} size={20} /></button>
      <output aria-live="polite">{value}</output>
      <button type="button" aria-label={t('more')} disabled={value >= 50} onClick={() => onChange(value + 1)}><Icon name="plus" size={20} /></button>
    </div>
  );
}
