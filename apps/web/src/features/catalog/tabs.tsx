import { Link, useLocation } from '@tanstack/react-router';
import clsx from 'clsx';
import { type ReactNode, useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';

export const TABS = ['products', 'options', 'stations', 'notes'] as const;
export type CatalogTab = (typeof TABS)[number];
export const tabOf = (search: object): CatalogTab => TABS.find((x) => x === (search as { tab?: string }).tab) ?? 'products';

/** Menü bölümünün ekranları arasında geçiş; QR menü ve düğme yerleşimi de aynı üst satırı kullanır. */
export function CatalogHeader({ children }: { children?: ReactNode }) {
  const { t } = useTranslation('catalog');
  const { pathname, search } = useLocation();
  const nav = useRef<HTMLElement>(null);
  const here = pathname === '/menu' ? tabOf(search) : pathname;
  // Telefonda sekmeler sığmaz; açık olan görünür kalsın. (scrollIntoView yeni tarayıcıda Promise döndürür; süslü ayraç gerekli.)
  // biome-ignore lint/correctness/useExhaustiveDependencies: sekme değişince yeniden kaydırılır
  useEffect(() => { nav.current?.querySelector('[aria-current]')?.scrollIntoView({ inline: 'center', block: 'nearest' }); }, [here]);
  const link = (on: boolean) => ({ className: clsx('h-11 shrink-0 rounded-ctl px-3 text-[17px] leading-[44px] font-bold whitespace-nowrap hover:text-ink sm:px-3.5', on ? 'bg-sunk text-ink' : 'text-muted'), ...(on ? { 'aria-current': 'page' as const } : {}) });
  return (
    <header className="flex min-h-16 shrink-0 items-center gap-3 border-b border-line bg-card px-2 py-2 sm:px-4">
      <nav ref={nav} aria-label={t('common:nav.catalog')} className="no-bar flex min-w-0 flex-1 gap-1 overflow-x-auto">
        {TABS.map((tab) => <Link key={tab} to="/menu" search={{ tab } as never} {...link(pathname === '/menu' && tabOf(search) === tab)}>{t(`tab.${tab}`)}</Link>)}
        <Link to="/menu/layout" {...link(pathname === '/menu/layout')}>{t('tab.layout')}</Link>
        <Link to="/menu/qr" {...link(pathname === '/menu/qr')}>{t('tab.qr')}</Link>
      </nav>
      {children}
    </header>
  );
}
