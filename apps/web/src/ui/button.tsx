import clsx from 'clsx';
import type { LucideIcon } from 'lucide-react';
import type { ButtonHTMLAttributes, ReactNode, Ref } from 'react';

export type Tone = 'primary' | 'green' | 'coral' | 'amber' | 'teal' | 'plain' | 'soft' | 'ghost';
const TONES: Record<Tone, string> = {
  primary: 'bg-primary text-white hover:bg-primary-hover',
  green: 'bg-green text-white hover:brightness-110',
  coral: 'bg-coral text-white hover:brightness-110',
  amber: 'bg-amber text-[#14202b] hover:brightness-105',
  teal: 'bg-teal text-white hover:brightness-110',
  plain: 'border border-line-strong bg-card text-ink hover:bg-sunk',
  soft: 'bg-sunk text-ink hover:bg-line',
  ghost: 'text-ink hover:bg-sunk',
};
const SIZES = { sm: 'h-9 gap-1.5 px-3 text-sm', md: 'h-11 gap-2 px-4 text-[15px]', lg: 'h-14 gap-2.5 px-5 text-[17px]' };

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  tone?: Tone;
  size?: keyof typeof SIZES;
  icon?: LucideIcon;
  busy?: boolean;
  block?: boolean;
  ref?: Ref<HTMLButtonElement>;
}
export function Button({ tone = 'plain', size = 'md', icon: Icon, busy, block, className, children, disabled, type = 'button', ...rest }: ButtonProps) {
  return (
    <button type={type} disabled={disabled || busy} aria-busy={busy || undefined}
      className={clsx('inline-flex shrink-0 items-center justify-center rounded-ctl font-semibold whitespace-nowrap transition-[background-color,filter,transform] active:scale-[0.98] disabled:pointer-events-none disabled:opacity-45', TONES[tone], SIZES[size], block && 'w-full', className)} {...rest}>
      {busy ? <Spinner className="size-5" /> : Icon ? <Icon aria-hidden className={size === 'lg' ? 'size-6' : 'size-5'} strokeWidth={2.2} /> : null}
      {children}
    </button>
  );
}
export interface IconButtonProps extends Omit<ButtonProps, 'children' | 'icon' | 'block'> { icon: LucideIcon; label: string }
export function IconButton({ icon: Icon, label, tone = 'ghost', size = 'md', className, busy, disabled, ...rest }: IconButtonProps) {
  return (
    <button type="button" aria-label={label} title={label} disabled={disabled || busy}
      className={clsx('inline-flex shrink-0 items-center justify-center rounded-ctl transition-colors active:scale-95 disabled:pointer-events-none disabled:opacity-40', TONES[tone], { sm: 'size-9', md: 'size-11', lg: 'size-14' }[size], className)} {...rest}>
      {busy ? <Spinner className="size-5" /> : <Icon aria-hidden className={size === 'lg' ? 'size-7' : 'size-[22px]'} strokeWidth={2.1} />}
    </button>
  );
}
export const Spinner = ({ className }: { className?: string }) => (
  <span role="status" aria-label="…" className={clsx('inline-block animate-[spin_0.8s_linear_infinite] rounded-full border-[2.5px] border-current border-r-transparent opacity-80', className ?? 'size-6')} />
);
export const Loading = () => <div className="grid min-h-40 flex-1 place-items-center text-muted"><Spinner className="size-8" /></div>;

/** Birbirini dışlayan seçenekler. */
export function Segmented<T extends string | number>({ value, onChange, options, className, size = 'md', label }: { value: T; onChange: (v: T) => void; options: { value: T; label: ReactNode; icon?: LucideIcon; disabled?: boolean }[]; className?: string; size?: 'sm' | 'md'; label?: string }) {
  return (
    <div role="radiogroup" aria-label={label} className={clsx('no-bar flex min-h-fit max-w-full gap-1 overflow-x-auto rounded-ctl bg-sunk p-1', className)}>
      {options.map((o) => (
        <button key={o.value} type="button" role="radio" aria-checked={o.value === value} disabled={o.disabled} onClick={() => onChange(o.value)}
          className={clsx('flex flex-1 items-center justify-center gap-1.5 rounded-[7px] px-2 sm:px-3 font-semibold whitespace-nowrap transition-colors disabled:opacity-40', size === 'sm' ? 'h-8 text-sm' : 'h-10 text-[15px]', o.value === value ? 'bg-card text-ink shadow-tile dark:bg-line-strong' : 'text-muted hover:text-ink')}>
          {o.icon ? <o.icon aria-hidden className="size-[18px]" /> : null}{o.label}
        </button>
      ))}
    </div>
  );
}
/** Çoklu seçim veya süzgeç düğmesi. */
export function Chip({ on, onClick, children, color, className, disabled }: { on?: boolean; onClick?: () => void; children: ReactNode; color?: string | undefined; className?: string; disabled?: boolean }) {
  return (
    <button type="button" aria-pressed={on} onClick={onClick} disabled={disabled} style={color ? ({ '--tint': color } as React.CSSProperties) : undefined}
      className={clsx('inline-flex min-h-10 items-center gap-2 rounded-full border px-4 text-[15px] font-medium transition-colors disabled:opacity-40', on ? 'border-primary bg-primary text-white' : 'border-line-strong bg-card hover:bg-sunk', className)}>
      {color ? <span aria-hidden className="size-2.5 rounded-full" style={{ background: color }} /> : null}{children}
    </button>
  );
}
