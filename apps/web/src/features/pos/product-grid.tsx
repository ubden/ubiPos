import type { CatalogView, ProductView } from '@ubipos/contracts';
import type { OrderType } from '@ubipos/core';
import clsx from 'clsx';
import { Search, X } from 'lucide-react';
import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { fileUrl } from '../../lib/api.ts';
import { type GridPage, priceOf, searchProducts, usePages } from '../../lib/catalog.ts';
import { type Format, useFormat } from '../../lib/format.ts';
import { useLongPress, useWide } from '../../lib/hooks.ts';
import { useSettings } from '../../lib/session.ts';
import { Empty, IconButton, SearchInput } from '../../ui/index.ts';

export const GRID = 'grid grid-cols-[repeat(auto-fill,minmax(106px,1fr))] gap-2 sm:grid-cols-[repeat(auto-fill,minmax(134px,1fr))]';
/** Sayfada tek görsel bile yoksa düğmeler kısa kalır, ekrana daha çok ürün sığar. */
export function usePhotos(products: readonly ProductView[]): boolean {
  return useSettings().orders.tilePhotos && products.some((p) => p.imageId);
}
/** Düğmenin görünüşü ayrı durur: düzen ekranı satış ekranıyla aynı düğmeyi çizer. */
export const tileClass = (wide: boolean, soldOut: boolean, photos: boolean) => clsx('tint relative flex min-w-0 flex-col justify-between overflow-hidden rounded-ctl p-2.5 text-left select-none', photos ? 'h-[132px]' : 'h-[84px] sm:h-[92px]', wide && 'col-span-2', soldOut && 'opacity-45');
export function TileFace({ p, count = 0, type, f, photos }: { p: ProductView; count?: number; type: OrderType; f: Format; photos: boolean }) {
  const { t } = useTranslation('pos');
  const { price, from } = priceOf(p, type);
  const photo = photos ? p.imageId : null;
  return (
    <>
      {photo ? <span className="-mx-2.5 -mt-2.5 mb-1.5 block h-16 shrink-0 bg-ink/5"><img src={fileUrl(photo, 150)} alt="" loading="lazy" decoding="async" draggable={false} className="pointer-events-none size-full object-cover" /></span> : null}
      <span className={clsx('line-clamp-2 pr-1 text-[15px] leading-[1.2] font-semibold break-words hyphens-auto', count > 0 && !photo && 'pr-7')}>{p.shortName || p.name}</span>
      <span className={clsx('flex items-end justify-between gap-1 text-[15px]', photo && '-mb-1 mt-auto leading-tight')}>{p.soldOut ? <span className="font-bold text-coral-text">{t('soldOut')}</span> : p.openPrice ? <span className="text-sm text-muted">{t('openPrice')}</span> : <span className="num font-semibold text-muted">{f.short(price)}{from ? '+' : ''}</span>}</span>
      {count ? <span className="num absolute top-1.5 right-1.5 grid h-6 min-w-6 place-items-center rounded-full bg-primary px-1 text-[15px] font-bold text-white">{f.qty(count)}</span> : null}
    </>
  );
}
export const pageClass = (on: boolean) => clsx('flex h-11 shrink-0 items-center gap-2.5 rounded-ctl px-3.5 text-left text-[15px] leading-tight font-semibold whitespace-nowrap transition-colors lg:h-auto lg:min-h-[52px] lg:whitespace-normal', on ? 'text-white' : 'bg-sunk lg:bg-transparent lg:hover:bg-sunk');
export const pageColor = (color: string) => `color-mix(in oklab, ${color} 82%, #14202b)`;

const Tile = memo(function Tile({ p, color, wide, count, type, f, photos, onTap, onLong }: { p: ProductView; color: string; wide: boolean; count: number; type: OrderType; f: Format; photos: boolean; onTap: (p: ProductView) => void; onLong: (p: ProductView) => void }) {
  const h = useLongPress(() => onTap(p), () => onLong(p));
  return (
    <button type="button" {...h} disabled={p.soldOut} style={{ '--tint': color } as React.CSSProperties}
      className={clsx(tileClass(wide, p.soldOut, photos), 'transition-transform active:scale-[0.96]', p.soldOut || 'hot:hover:brightness-[0.97]', count > 0 && 'ring-2 ring-primary')}>
      <TileFace p={p} count={count} type={type} f={f} photos={photos} />
    </button>
  );
});

export function ProductGrid({ catalog, surface, type, counts, onTap, onLong }: { catalog: CatalogView; surface: 'pos' | 'waiter'; type: OrderType; counts: ReadonlyMap<string, number>; onTap: (p: ProductView) => void; onLong: (p: ProductView) => void }) {
  const { t } = useTranslation('pos');
  const f = useFormat();
  const wide = useWide();
  const pages = usePages(catalog, surface, t('top'));
  const [pageId, setPage] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const [searching, setSearching] = useState(false);
  const input = useRef<HTMLDivElement>(null);
  const page: GridPage | undefined = pages.find((p) => p.id === pageId) ?? pages[0];
  const found = useMemo(() => (q ? searchProducts(catalog, q) : null), [catalog, q]);
  const colors = useMemo(() => new Map(catalog.categories.map((c) => [c.id, c.color])), [catalog]);
  const tiles = found ? found.map((product) => ({ product, color: product.color ?? colors.get(product.categoryId) ?? '#566876', wide: false })) : (page?.tiles ?? []);
  const photos = usePhotos(tiles.map((x) => x.product));

  // Klavyede yazmaya başlamak aramayı açar; barkod okuyucu da böyle çalışır.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (e.ctrlKey || e.metaKey || e.altKey || /INPUT|TEXTAREA|SELECT/.test(el.tagName) || document.querySelector('[role=dialog]')) return;
      if (e.key.length === 1 && /[\p{L}\p{N}]/u.test(e.key)) {
        setSearching(true);
        queueMicrotask(() => input.current?.querySelector('input')?.focus());
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  const pick = (id: string) => {
    setPage(id);
    setQ('');
    setSearching(false);
  };
  const search = (
    <search ref={input} onKeyDown={(e) => {
      if (e.key === 'Enter' && found?.[0]) {
        onTap(found[0]);
        setQ('');
      } else if (e.key === 'Escape') {
        setQ('');
        setSearching(false);
        (e.target as HTMLElement).blur();
      }
    }}><SearchInput value={q} onChange={setQ} placeholder={t('searchProduct')} autoFocus={!wide && searching} /></search>
  );
  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col lg:flex-row">
      <nav aria-label={t('categories')} className="no-bar flex shrink-0 gap-1.5 overflow-x-auto border-b border-line px-3 py-2 lg:w-[168px] lg:flex-col lg:overflow-y-auto lg:border-r lg:border-b-0 lg:p-2">
        {wide ? null : <IconButton icon={searching ? X : Search} label={t('searchProduct')} tone="soft" onClick={() => { setSearching(!searching); setQ(''); }} />}
        {pages.map((p) => {
          const on = !found && p.id === page?.id;
          return (
            <button key={p.id} type="button" aria-pressed={on} onClick={() => pick(p.id)} style={on ? { background: pageColor(p.color) } : undefined} className={pageClass(on)}>
              <span aria-hidden className="size-3 shrink-0 rounded-[4px]" style={{ background: on ? '#fff' : p.color }} /><span className="min-w-0 break-words">{p.name}</span>
            </button>
          );
        })}
      </nav>
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        {wide || searching ? <div className="shrink-0 px-3 pt-3 lg:px-4">{search}</div> : null}
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-3 lg:px-4">
          <div className={GRID}>
            {tiles.map((x) => <Tile key={x.product.id} p={x.product} color={x.color} wide={x.wide} count={counts.get(x.product.id) ?? 0} type={type} f={f} photos={photos} onTap={onTap} onLong={onLong} />)}
          </div>
          {tiles.length ? null : <Empty icon={Search} title={found ? t('notFound', { q }) : t('noProducts')} />}
        </div>
      </div>
    </div>
  );
}
