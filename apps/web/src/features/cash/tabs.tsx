import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { useSession } from '../../lib/session.ts';

/** Kasa bölümünün üç ekranı arasında geçiş. */
export function CashHeader({ children }: { children?: ReactNode }) {
  const { t } = useTranslation('cash');
  const { can } = useSession();
  const tabs = [{ to: '/cash', label: t('tab.cash'), on: true }, { to: '/bills', label: t('tab.bills'), on: can('billing.pay') }, { to: '/day', label: t('tab.day'), on: can('cash.day_close') }] as const;
  return (
    <header className="flex min-h-16 shrink-0 flex-wrap items-center gap-3 px-4 py-2.5 sm:px-6">
      <nav aria-label={t('common:nav.cash')} className="flex flex-1 whitespace-nowrap sm:gap-1">
        {tabs.filter((x) => x.on).map((x) => <Link key={x.to} to={x.to} className="h-11 rounded-ctl px-2.5 text-lg leading-[44px] sm:px-3.5 font-bold text-muted hover:text-ink sm:text-[22px] sm:font-extrabold" activeProps={{ className: '!text-ink bg-sunk' }}>{x.label}</Link>)}
      </nav>
      {children}
    </header>
  );
}
/** Tek satır tutar; toplam satırı kalın yazılır. */
export const Sum = ({ label, value, strong, tone }: { label: ReactNode; value: ReactNode; strong?: boolean; tone?: 'green' | 'coral' | 'muted' }) => (
  <div className={`flex items-baseline justify-between gap-4 py-2 ${strong ? 'border-t-2 border-ink text-lg font-bold' : ''}`}><dt className={strong ? '' : 'text-muted'}>{label}</dt><dd className={`num text-[17px] font-semibold ${strong ? 'text-xl font-bold' : ''} ${tone ? { green: 'text-green-text', coral: 'text-coral-text', muted: 'text-muted' }[tone] : ''}`}>{value}</dd></div>
);
