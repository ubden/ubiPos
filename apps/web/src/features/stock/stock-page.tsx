import type { StockView } from '@ubipos/contracts';
import { Link, useSearch } from '@tanstack/react-router';
import clsx from 'clsx';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useCan } from '../../lib/session.ts';
import { Failed, Loading } from '../../ui/index.ts';
import { CountTab } from './count-tab.tsx';
import { useStock } from './data.ts';
import { DocumentPanel, DocumentsTab } from './documents-tab.tsx';
import { ItemsTab } from './items-tab.tsx';
import { SuppliersTab, WarehousesTab } from './places-tabs.tsx';
import { RecipesTab } from './recipes-tab.tsx';

const TABS = ['items', 'recipes', 'count', 'documents', 'suppliers', 'warehouses'] as const;
type Tab = (typeof TABS)[number];

export default function StockPage() {
  const { t } = useTranslation('stock');
  const canManage = useCan('stock.manage');
  const canRecipe = useCan('catalog.manage') || canManage;
  const { tab: asked } = useSearch({ strict: false }) as { tab?: string };
  const tabs = TABS.filter((x) => x === 'items' || x === 'documents' || (x === 'recipes' ? canRecipe : canManage));
  const tab = tabs.find((x) => x === asked) ?? 'items';
  const { data, error, refetch } = useStock();
  const [doc, setDoc] = useState<string | null>(null);
  return (
    <>
      <Tabs tabs={tabs} tab={tab} label={t('common:nav.stock')} />
      {data ? <Body tab={tab} stock={data} onOpen={setDoc} /> : error ? <Failed error={error} onRetry={() => void refetch()} /> : <Loading />}
      {doc ? <DocumentPanel key={doc} id={doc} onOpen={setDoc} onClose={() => setDoc(null)} /> : null}
    </>
  );
}
function Body({ tab, stock, onOpen }: { tab: Tab; stock: StockView; onOpen: (id: string) => void }) {
  if (tab === 'recipes') return <RecipesTab stock={stock} />;
  if (tab === 'count') return <CountTab stock={stock} onDone={onOpen} />;
  if (tab === 'documents') return <DocumentsTab onOpen={onOpen} />;
  if (tab === 'suppliers') return <SuppliersTab />;
  if (tab === 'warehouses') return <WarehousesTab stock={stock} />;
  return <ItemsTab stock={stock} onOpen={onOpen} />;
}
function Tabs({ tabs, tab, label }: { tabs: Tab[]; tab: Tab; label: string }) {
  const { t } = useTranslation('stock');
  const nav = useRef<HTMLElement>(null);
  // Telefonda sekmeler sığmaz; açık olan görünür kalsın.
  // biome-ignore lint/correctness/useExhaustiveDependencies: sekme değişince yeniden kaydırılır
  useEffect(() => { nav.current?.querySelector('[aria-current]')?.scrollIntoView({ inline: 'center', block: 'nearest' }); }, [tab]);
  return (
    <header className="flex min-h-16 shrink-0 items-center border-b border-line bg-card px-2 py-2 sm:px-4">
      <nav ref={nav} aria-label={label} className="no-bar flex min-w-0 flex-1 gap-1 overflow-x-auto">
        {tabs.map((x) => <Link key={x} to="/stock" search={{ tab: x } as never} {...(x === tab ? { 'aria-current': 'page' as const } : {})} className={clsx('h-11 shrink-0 rounded-ctl px-3 text-[17px] leading-[44px] font-bold whitespace-nowrap hover:text-ink sm:px-3.5', x === tab ? 'bg-sunk text-ink' : 'text-muted')}>{t(`tab.${x}`)}</Link>)}
      </nav>
    </header>
  );
}
