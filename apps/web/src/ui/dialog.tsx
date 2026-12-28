import { Dialog as D } from '@base-ui/react/dialog';
import clsx from 'clsx';
import { X } from 'lucide-react';
import { type ReactNode, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { create } from 'zustand';
import { Button, IconButton, type Tone } from './button.tsx';

const WIDTH = { sm: 'sm:max-w-md', md: 'sm:max-w-xl', lg: 'sm:max-w-3xl', xl: 'sm:max-w-5xl', full: 'sm:max-w-none sm:h-[calc(100dvh-32px)] sm:mx-4' };
export interface ModalProps {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  subtitle?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  size?: keyof typeof WIDTH;
  /** Yandan açılan düzenleme paneli. */
  side?: boolean;
  /** İçerik kendi boşluğunu yönetir. */
  bare?: boolean;
  head?: ReactNode;
}
/** Telefonda alttan, büyük ekranda ortadan (veya yandan) açılan pencere. */
export function Modal({ open, onClose, title, subtitle, children, footer, size = 'md', side, bare, head }: ModalProps) {
  const { t } = useTranslation();
  return (
    <D.Root open={open} onOpenChange={(o) => !o && onClose()}>
      <D.Portal>
        <D.Backdrop className="animate-fade fixed inset-0 z-40 bg-[#0a131b]/55" />
        <D.Viewport className={clsx('fixed inset-0 z-50 flex', side ? 'items-stretch justify-end' : 'items-end justify-center sm:items-center sm:p-4')}>
          <D.Popup className={clsx('flex w-full flex-col overflow-hidden bg-card shadow-pop outline-none', side ? 'animate-sheet h-full sm:max-w-[560px]' : ['animate-rise sm:animate-pop max-h-[94dvh] rounded-t-[20px] sm:rounded-[18px]', WIDTH[size]])}>
            <header className="flex min-h-16 shrink-0 items-center gap-3 border-b border-line py-2 pr-2 pl-5">
              <div className="min-w-0 flex-1">
                <D.Title className="truncate text-lg font-bold">{title}</D.Title>
                {subtitle ? <D.Description render={<div />} className="truncate text-sm text-muted">{subtitle}</D.Description> : null}
              </div>
              {head}
              <IconButton icon={X} label={t('common:close')} onClick={onClose} />
            </header>
            <div className={clsx('min-h-0 flex-1 overflow-y-auto overscroll-contain', !bare && 'p-5')}>{children}</div>
            {footer ? <footer className="safe-bottom shrink-0 border-t border-line bg-card"><div className="flex flex-wrap items-center justify-end gap-2 p-4">{footer}</div></footer> : null}
          </D.Popup>
        </D.Viewport>
      </D.Portal>
    </D.Root>
  );
}

interface Ask { title: string; body?: string | undefined; yes: string; tone: Tone; resolve: (v: boolean) => void }
const useAsk = create<{ ask: Ask | null }>(() => ({ ask: null }));
/** Yalnız geri alınamayan işler için; diğerlerinde "geri al" kullanılır. */
export const confirm = (title: string, opts: { body?: string; yes: string; tone?: Tone }) => new Promise<boolean>((resolve) => useAsk.setState({ ask: { title, body: opts.body, yes: opts.yes, tone: opts.tone ?? 'coral', resolve } }));
export function ConfirmHost() {
  const { t } = useTranslation();
  const ask = useAsk((s) => s.ask);
  const done = (v: boolean) => {
    ask?.resolve(v);
    useAsk.setState({ ask: null });
  };
  if (!ask) return null;
  return (
    <Modal open onClose={() => done(false)} title={ask.title} size="sm" footer={<><Button onClick={() => done(false)}>{t('common:cancel')}</Button><Button tone={ask.tone} onClick={() => done(true)}>{ask.yes}</Button></>}>
      <p className="leading-relaxed text-pretty">{ask.body ?? ''}</p>
    </Modal>
  );
}

/** Hazır nedenlerden biri veya serbest metin. */
export function ReasonModal({ open, title, reasons, yes, onClose, onPick, optional, children }: { open: boolean; title: string; reasons: string[]; yes: string; onClose: () => void; onPick: (reason: string) => void; optional?: boolean; children?: ReactNode }) {
  const { t } = useTranslation();
  const [text, setText] = useState('');
  return (
    <Modal open={open} onClose={onClose} title={title} size="sm" footer={<Button tone="coral" block size="lg" disabled={!optional && !text.trim()} onClick={() => onPick(text.trim())}>{yes}</Button>}>
      {children}
      <div className="mb-4 flex flex-wrap gap-2">
        {reasons.map((r) => <button key={r} type="button" onClick={() => setText(r)} className={clsx('min-h-11 rounded-ctl border px-4 font-medium', r === text ? 'border-primary bg-primary-soft text-primary-text' : 'border-line-strong hover:bg-sunk')}>{r}</button>)}
      </div>
      <input value={text} onChange={(e) => setText(e.target.value)} maxLength={200} placeholder={t('common:otherReason')} aria-label={t('common:reason')} className="h-12 w-full rounded-ctl border border-line-strong bg-card px-3.5" />
    </Modal>
  );
}
