import clsx from 'clsx';
import { ArrowLeft, CircleAlert, CircleCheck, CloudOff, Info, type LucideIcon, TriangleAlert, X } from 'lucide-react';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { closeToast, errorText, useToasts } from '../lib/toast.ts';
import { Button, IconButton } from './button.tsx';

export type Hue = 'gray' | 'primary' | 'green' | 'amber' | 'coral' | 'teal';
const HUES: Record<Hue, string> = {
  gray: 'bg-sunk text-muted', primary: 'bg-primary-soft text-primary-text', green: 'bg-green-soft text-green-text', amber: 'bg-amber-soft text-amber-text', coral: 'bg-coral-soft text-coral-text', teal: 'bg-teal-soft text-teal-text',
};
export const Badge = ({ hue = 'gray', icon: Icon, children, className }: { hue?: Hue; icon?: LucideIcon; children: ReactNode; className?: string }) => (
  <span className={clsx('inline-flex shrink-0 items-center gap-1 rounded-md px-2 py-0.5 text-[13px] font-semibold whitespace-nowrap', HUES[hue], className)}>{Icon ? <Icon aria-hidden className="size-3.5" strokeWidth={2.5} /> : null}{children}</span>
);
export const Card = ({ className, children }: { className?: string; children: ReactNode }) => <section className={clsx('rounded-card border border-line bg-card', className)}>{children}</section>;

export function Empty({ icon: Icon, title, body, action }: { icon: LucideIcon; title: string; body?: string; action?: ReactNode }) {
  return (
    <div className="grid flex-1 place-content-center justify-items-center gap-3 px-6 py-14 text-center">
      <span className="grid size-14 place-items-center rounded-full bg-sunk text-muted"><Icon aria-hidden className="size-7" /></span>
      <div><p className="text-lg font-bold text-balance">{title}</p>{body ? <p className="mx-auto mt-1 max-w-sm text-pretty text-muted">{body}</p> : null}</div>
      {action}
    </div>
  );
}
/** Veri alınamadığında: neden ve yeniden deneme. */
export function Failed({ error, onRetry }: { error: unknown; onRetry: () => void }) {
  const { t } = useTranslation();
  return <Empty icon={CloudOff} title={errorText(error)} action={<Button onClick={onRetry}>{t('common:retry')}</Button>} />;
}
export function Notice({ hue = 'primary', title, children, action }: { hue?: 'primary' | 'amber' | 'coral' | 'green'; title?: ReactNode; children?: ReactNode; action?: ReactNode }) {
  const Icon = { primary: Info, amber: TriangleAlert, coral: CircleAlert, green: CircleCheck }[hue];
  return (
    <div role={hue === 'coral' ? 'alert' : undefined} className={clsx('flex items-start gap-3 rounded-card px-4 py-3', HUES[hue])}>
      <Icon aria-hidden className="mt-0.5 size-5 shrink-0" />
      <div className="min-w-0 flex-1 text-pretty">{title ? <p className="font-bold">{title}</p> : null}{children ? <div className="text-[15px] leading-relaxed text-ink">{children}</div> : null}</div>
      {action}
    </div>
  );
}
/** Her ekranın üst satırı; geri düğmesi yalnız alt sayfalarda. */
export function PageHeader({ title, back, children, sub }: { title: ReactNode; back?: () => void; children?: ReactNode; sub?: ReactNode }) {
  const { t } = useTranslation();
  return (
    <header className="flex min-h-16 shrink-0 flex-wrap items-center gap-x-3 gap-y-2 px-4 py-2.5 sm:px-6">
      {back ? <IconButton icon={ArrowLeft} label={t('common:back')} onClick={back} className="-ml-2 rtl:rotate-180" /> : null}
      <div className="min-w-0 flex-1"><h1 className="truncate text-[22px] font-extrabold tracking-[-0.01em]">{title}</h1>{sub ? <p className="truncate text-sm text-muted">{sub}</p> : null}</div>
      {children}
    </header>
  );
}
export const Page = ({ children, className }: { children: ReactNode; className?: string }) => <div className={clsx('min-h-0 flex-1 overflow-y-auto px-4 pb-8 sm:px-6', className)}>{children}</div>;

/** Basit veri tablosu; dar ekranda yatay kayar. */
export function DataTable({ head, children, className }: { head: { label: ReactNode; right?: boolean; key?: string }[]; children: ReactNode; className?: string }) {
  return (
    <div className={clsx('overflow-x-auto rounded-card border border-line bg-card', className)}>
      <table className="w-full border-collapse text-[15px] [&_td]:border-t [&_td]:border-line [&_td]:px-4 [&_td]:py-2.5 [&_tr:first-child_td]:border-t-0">
        <thead><tr>{head.map((h, i) => <th key={h.key ?? i} scope="col" className={clsx('border-b border-line px-4 py-2.5 text-sm font-semibold whitespace-nowrap text-muted', h.right ? 'text-right' : 'text-left')}>{h.label}</th>)}</tr></thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}
export function Avatar({ name, color, size = 40 }: { name: string; color: string; size?: number }) {
  const letters = name.split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toLocaleUpperCase();
  return <span aria-hidden className="grid shrink-0 place-items-center rounded-full font-bold text-white" style={{ background: color, width: size, height: size, fontSize: size * 0.38 }}>{letters}</span>;
}

export function ToastHost() {
  const { t } = useTranslation();
  const list = useToasts((s) => s.list);
  return (
    <div aria-live="polite" className="pointer-events-none fixed inset-x-0 bottom-[calc(76px+env(safe-area-inset-bottom))] z-[70] flex flex-col items-center gap-2 px-4 lg:bottom-6">
      {list.map((x) => {
        const Icon = { ok: CircleCheck, error: CircleAlert, info: Info, warn: TriangleAlert }[x.tone];
        return (
          <div key={x.id} role={x.tone === 'error' ? 'alert' : 'status'} className="animate-pop pointer-events-auto flex min-h-12 max-w-lg items-center gap-3 rounded-ctl bg-[#14202b] py-1.5 pr-1.5 pl-4 text-white shadow-pop dark:bg-[#e9eff3] dark:text-[#14202b]">
            <Icon aria-hidden className={clsx('size-5 shrink-0', { ok: 'text-[#74dba6] dark:text-green', error: 'text-[#ff9d8a] dark:text-coral', info: 'text-[#9dbdff] dark:text-primary', warn: 'text-amber' }[x.tone])} />
            <span className="flex-1 py-1.5 font-medium text-pretty">{x.text}</span>
            {x.action ? <button type="button" onClick={() => { x.action?.run(); closeToast(x.id); }} className="h-9 rounded-[7px] px-3 font-bold text-[#ffcb66] hover:bg-white/10 dark:text-primary">{x.action.label}</button> : null}
            <button type="button" aria-label={t('common:close')} onClick={() => closeToast(x.id)} className="grid size-9 place-items-center rounded-[7px] opacity-70 hover:bg-white/10"><X aria-hidden className="size-4" /></button>
          </div>
        );
      })}
    </div>
  );
}

/** Numaralı kurulum adımı; `ol` içinde kullanılır. */
export function Step({ n, children }: { n: number; children: ReactNode }) {
  return <li className="flex gap-3.5 py-4"><span className="num grid size-8 shrink-0 place-items-center rounded-full bg-sunk font-bold">{n}</span><div className="min-w-0 flex-1 pt-0.5 text-pretty">{children}</div></li>;
}
