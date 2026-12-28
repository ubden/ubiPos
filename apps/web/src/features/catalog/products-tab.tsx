import type { ArchivedProductView, CatalogView, CategoryView, ProductView } from '@ubipos/contracts';
import { useQuery } from '@tanstack/react-query';
import clsx from 'clsx';
import { Archive, ArchiveRestore, Download, Ellipsis, Eye, EyeOff, FileUp, FolderInput, ListChecks, Pencil, Percent, Plus, Printer, Search, SearchX, UtensilsCrossed, X } from 'lucide-react';
import { type KeyboardEvent, type ReactNode, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { api, fileUrl } from '../../lib/api.ts';
import { searchProducts } from '../../lib/catalog.ts';
import { useFormat } from '../../lib/format.ts';
import { useCommand, useStored, useWide } from '../../lib/hooks.ts';
import { toast } from '../../lib/toast.ts';
import { Badge, Button, Checkbox, Chip, Empty, IconButton, Loading, Modal, MoneyInput, SearchInput, Switch } from '../../ui/index.ts';
import { SortableList } from '../../ui/sortable.tsx';
import { BulkPrice, usePrices } from './bulk-price.tsx';
import { CategoryPanel } from './category-panel.tsx';
import { useExport } from './export.ts';
import { ImportDialog } from './import-dialog.tsx';
import { optionClass, patchProducts, refresh, useCatalogPatch } from './parts.tsx';
import { PriceListDialog } from './price-list.tsx';
import { ProductPanel } from './product-panel.tsx';

type Open = { kind: 'product'; id: string | null } | { kind: 'category'; id: string | null } | { kind: 'price' | 'move' | 'import' | 'print' | 'archive' | 'more' | 'categories' };
export function ProductsTab({ c }: { c: CatalogView }) {
  const { t } = useTranslation('catalog');
  const wide = useWide();
  const [stored, setStored] = useStored<string>('qa-menu-category', '');
  const current = stored === 'all' ? null : (c.categories.find((x) => x.id === stored) ?? c.categories[0] ?? null);
  const [q, setQ] = useState('');
  const [picking, setPicking] = useState(false);
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const [open, setOpen] = useState<Open | null>(null);
  const close = () => setOpen(null);
  const exportCsv = useExport(c);

  const found = useMemo(() => (q.trim() ? searchProducts(c, q) : null), [c, q]);
  const groups = useMemo(() => {
    const list = found ?? c.products;
    return (current && !found ? [current] : c.categories).map((category) => ({ category, products: list.filter((p) => p.categoryId === category.id) })).filter((g) => g.products.length);
  }, [c, current, found]);
  const shown = groups.flatMap((g) => g.products);
  const chosen = c.products.filter((p) => picked.has(p.id));
  const pick = (ids: string[], on: boolean) => setPicked((s) => { const n = new Set(s); for (const id of ids) if (on) n.add(id); else n.delete(id); return n; });
  const clear = () => { setPicked(new Set()); setPicking(false); };

  const { patch, onError } = useCatalogPatch();
  const sort = useCommand((ids: string[]) => api.put('/products-order', { ids }), { onError });
  const bulk = useCommand((b: { ids: string[]; categoryId?: string; showOnQr?: boolean; archived?: boolean }) => api.post('/products/bulk', b), { refresh, onError });
  const archive = (ids: string[]) => bulk.mutate({ ids, archived: true }, { onSuccess: () => { clear(); toast(t('archived', { count: ids.length }), { action: { label: t('common:undo'), run: () => bulk.mutate({ ids, archived: false }) } }); } });
  const move = (to: CategoryView) => {
    const before = [...Map.groupBy(chosen, (p) => p.categoryId)];
    bulk.mutate({ ids: chosen.map((p) => p.id), categoryId: to.id }, { onSuccess: () => {
      close();
      clear();
      toast(t('moved', { count: chosen.length, category: to.name }), { action: { label: t('common:undo'), run: () => { for (const [categoryId, list] of before) bulk.mutate({ ids: list.map((p) => p.id), categoryId }); } } });
    } });
  };
  const onQr = (showOnQr: boolean) => bulk.mutate({ ids: chosen.map((p) => p.id), showOnQr }, { onSuccess: () => { toast(t(showOnQr ? 'qrShown' : 'qrHidden', { count: chosen.length })); clear(); } });

  const tools = (
    <>
      <Tool icon={FileUp} label={t('import.title')} onClick={() => setOpen({ kind: 'import' })} />
      <Tool icon={Download} label={t('export')} disabled={!c.products.length} onClick={() => { exportCsv(); if (!wide) close(); }} />
      <Tool icon={Printer} label={t('priceList.title')} disabled={!c.products.length} onClick={() => setOpen({ kind: 'print' })} />
      <Tool icon={Archive} label={t('archive')} onClick={() => setOpen({ kind: 'archive' })} />
    </>
  );
  const categories = <CategoryList c={c} current={current?.id ?? null} onPick={(id) => { setStored(id); setQ(''); if (!wide) close(); }} onEdit={(id) => setOpen({ kind: 'category', id })} />;
  const addCategory = <Button icon={Plus} tone="soft" block onClick={() => setOpen({ kind: 'category', id: null })}>{t('category.add')}</Button>;

  return (
    <div className="flex min-h-0 flex-1">
      {wide ? (
        <aside className="flex w-[264px] shrink-0 flex-col border-r border-line bg-card">
          <div className="min-h-0 flex-1 overflow-y-auto p-2">{categories}</div>
          <div className="border-t border-line p-2">{addCategory}<div className="mt-1">{tools}</div></div>
        </aside>
      ) : null}
      <section className="flex min-w-0 flex-1 flex-col">
        <div className="flex shrink-0 flex-wrap items-center gap-2 px-3 py-3 sm:px-5">
          <SearchInput value={q} onChange={setQ} placeholder={t('search')} className="min-w-0 flex-1 basis-40" />
          {shown.length && !wide ? <IconButton icon={ListChecks} tone={picking ? 'primary' : 'soft'} label={t('pickMany')} onClick={() => (picking ? clear() : setPicking(true))} /> : null}
          {wide ? null : <IconButton icon={Ellipsis} tone="soft" label={t('common:more')} onClick={() => setOpen({ kind: 'more' })} />}
          <Button tone={chosen.length ? 'plain' : 'primary'} icon={Plus} onClick={() => setOpen({ kind: 'product', id: null })}>{t('product.add')}</Button>
        </div>
        {wide || found || !c.categories.length ? null : (
          <div className="no-bar flex shrink-0 gap-2 overflow-x-auto px-3 pb-3">
            <Chip className="shrink-0 whitespace-nowrap" on={!current} onClick={() => setStored('all')}>{t('common:all')}</Chip>
            {c.categories.map((x) => <Chip key={x.id} className="shrink-0 whitespace-nowrap" color={x.color} on={x.id === current?.id} onClick={() => setStored(x.id)}>{x.name}</Chip>)}
          </div>
        )}
        <div className="min-h-0 flex-1 overflow-y-auto px-3 pb-6 sm:px-5">
          {shown.length ? (
            <>
              <div className="sticky top-0 z-10 flex h-9 items-center gap-2 bg-bg pr-1.5 text-sm font-semibold text-muted">
                {wide || picking ? <span className="w-9 pl-1.5"><Checkbox checked={shown.every((p) => picked.has(p.id))} onChange={(on) => pick(shown.map((p) => p.id), on)} label={<span className="sr-only">{t('pickAll')}</span>} /></span> : null}
                <span className="min-w-0 flex-1 truncate">{found ? t('foundCount', { count: shown.length }) : t('productCount', { count: shown.length })}</span>
                <span className="w-32 text-right">{t('field.price')}</span><span className="w-16 text-center">{t('onSale')}</span><span className="w-16 text-center max-sm:hidden">{t('onQr')}</span><span className="w-11 max-sm:hidden" />
              </div>
              {groups.map(({ category, products }) => (
                <div key={category.id} className="mb-4">
                  {current && !found ? null : <h2 className="flex items-center gap-2 py-2 text-[17px] font-bold"><span aria-hidden className="size-3 rounded-[4px]" style={{ background: category.color }} />{category.name}</h2>}
                  <SortableList items={products} nameOf={(p) => p.name} disabled={!!found || picking} className="rounded-card border border-line bg-card [&>li+li]:border-t [&>li+li]:border-line [&>li:first-child]:rounded-t-card [&>li:last-child]:rounded-b-card"
                    onSort={(list) => { patch((x) => ({ ...x, products: [...x.products.filter((p) => p.categoryId !== category.id), ...list] })); sort.mutate(list.map((p) => p.id)); }}>
                    {(p, handle) => <ProductRow p={p} handle={handle} pick={wide || picking ? { on: picked.has(p.id), set: (on) => pick([p.id], on) } : null} onOpen={() => (picking ? pick([p.id], !picked.has(p.id)) : setOpen({ kind: 'product', id: p.id }))} />}
                  </SortableList>
                </div>
              ))}
            </>
          ) : found ? <Empty icon={SearchX} title={t('notFound', { q })} /> : (
            <Empty icon={UtensilsCrossed} title={c.products.length ? t('categoryEmpty') : t('menuEmpty')} body={c.products.length ? undefined : t('menuEmptyBody')}
              action={<div className="flex flex-wrap justify-center gap-2"><Button icon={Plus} onClick={() => setOpen({ kind: 'product', id: null })}>{t('product.add')}</Button>{c.products.length ? null : <Button icon={FileUp} onClick={() => setOpen({ kind: 'import' })}>{t('import.title')}</Button>}</div>} />
          )}
        </div>
        {chosen.length ? (
          <div role="toolbar" aria-label={t('selected', { count: chosen.length })} className="no-bar flex shrink-0 items-center gap-2 overflow-x-auto border-t border-line bg-card px-3 py-2.5 sm:px-5">
            <span className="num mr-auto shrink-0 pr-2 font-bold whitespace-nowrap">{t('selected', { count: chosen.length })}</span>
            <Button tone="primary" icon={Percent} onClick={() => setOpen({ kind: 'price' })}>{t('bulk.title')}</Button>
            <Button icon={FolderInput} onClick={() => setOpen({ kind: 'move' })}>{t('move')}</Button>
            {chosen.every((p) => p.showOnQr) ? <Button icon={EyeOff} onClick={() => onQr(false)}>{t('hideOnQr')}</Button> : <Button icon={Eye} onClick={() => onQr(true)}>{t('showOnQr')}</Button>}
            <Button icon={Archive} busy={bulk.isPending} onClick={() => archive(chosen.map((p) => p.id))}>{t('toArchive')}</Button>
            <IconButton icon={X} label={t('unpick')} onClick={clear} />
          </div>
        ) : null}
      </section>
      {open?.kind === 'product' ? <ProductPanel key={open.id ?? 'new'} c={c} id={open.id} categoryId={current?.id ?? c.categories[0]?.id ?? null} onClose={close} onArchive={(id) => { close(); archive([id]); }} /> : null}
      {open?.kind === 'category' ? <CategoryPanel key={open.id ?? 'new'} c={c} id={open.id} onClose={close} onSaved={(id) => { setStored(id); setQ(''); }} /> : null}
      {open?.kind === 'price' ? <BulkPrice products={chosen} onClose={close} onDone={() => { close(); clear(); }} /> : null}
      {open?.kind === 'move' ? <Modal open size="sm" title={t('move')} subtitle={t('selected', { count: chosen.length })} onClose={close}><div className="grid gap-2">{c.categories.map((x) => <button key={x.id} type="button" disabled={bulk.isPending} onClick={() => move(x)} className={optionClass(false)}><span aria-hidden className="size-3 rounded-[4px]" style={{ background: x.color }} />{x.name}</button>)}</div></Modal> : null}
      {open?.kind === 'import' ? <ImportDialog c={c} onClose={close} /> : null}
      {open?.kind === 'print' ? <PriceListDialog c={c} onClose={close} /> : null}
      {open?.kind === 'archive' ? <ArchiveDialog onClose={close} onRestore={(id) => bulk.mutateAsync({ ids: [id], archived: false })} /> : null}
      {open?.kind === 'more' ? <Modal open size="sm" title={t('common:nav.catalog')} onClose={close}><div className="-my-2">{c.categories.length ? <Tool icon={Pencil} label={t('category.edit')} onClick={() => setOpen({ kind: 'categories' })} /> : <Tool icon={Plus} label={t('category.add')} onClick={() => setOpen({ kind: 'category', id: null })} />}{tools}</div></Modal> : null}
      {open?.kind === 'categories' ? <Modal open size="sm" title={t('category.title')} onClose={close} footer={addCategory}><div className="-mx-2">{categories}</div></Modal> : null}
    </div>
  );
}
const Tool = ({ icon: Icon, label, onClick, disabled }: { icon: typeof Plus; label: string; onClick: () => void; disabled?: boolean }) => (
  <button type="button" disabled={disabled} onClick={onClick} className="flex h-11 w-full items-center gap-3 rounded-ctl px-3 text-left text-[15px] font-medium text-muted hover:bg-sunk hover:text-ink disabled:opacity-45"><Icon aria-hidden className="size-5 shrink-0" />{label}</button>
);

function CategoryList({ c, current, onPick, onEdit }: { c: CatalogView; current: string | null; onPick: (id: string) => void; onEdit: (id: string) => void }) {
  const { t } = useTranslation('catalog');
  const { patch, onError } = useCatalogPatch();
  const sort = useCommand((ids: string[]) => api.put('/categories-order', { ids }), { onError });
  const count = useMemo(() => Map.groupBy(c.products, (p) => p.categoryId), [c]);
  const item = (on: boolean) => clsx('flex min-h-11 min-w-0 flex-1 items-center gap-2.5 rounded-ctl px-2 py-1.5 text-left text-[15px] leading-tight', on ? 'bg-sunk font-bold' : 'font-medium hover:bg-sunk');
  return (
    <>
      <button type="button" aria-pressed={!current} onClick={() => onPick('all')} className={clsx(item(!current), 'mb-1 w-full !pl-3')}><span className="flex-1">{t('allProducts')}</span><span className="num text-sm font-normal text-muted">{c.products.length}</span></button>
      <SortableList items={c.categories} nameOf={(x) => x.name} className="space-y-0.5" onSort={(categories) => { patch((x) => ({ ...x, categories })); sort.mutate(categories.map((x) => x.id)); }}>
        {(x, handle) => (
          <div className="flex items-center pl-1.5">
            {handle}
            <button type="button" aria-pressed={x.id === current} onClick={() => onPick(x.id)} className={item(x.id === current)}>
              <span aria-hidden className="size-3 shrink-0 rounded-[4px]" style={{ background: x.color }} /><span className="min-w-0 flex-1 break-words">{x.name}</span>{x.showOnQr ? null : <EyeOff aria-label={t('notOnQr')} className="size-4 shrink-0 text-muted" />}<span className="num text-sm font-normal text-muted">{count.get(x.id)?.length ?? 0}</span>
            </button>
            <IconButton icon={Pencil} label={t('editNamed', { name: x.name })} className="text-muted" onClick={() => onEdit(x.id)} />
          </div>
        )}
      </SortableList>
    </>
  );
}

function ProductRow({ p, handle, pick, onOpen }: { p: ProductView; handle: ReactNode; pick: { on: boolean; set: (on: boolean) => void } | null; onOpen: () => void }) {
  const { t } = useTranslation('catalog');
  const { patch, onError } = useCatalogPatch();
  const soldOut = useCommand((v: boolean) => api.post(`/products/${p.id}/sold-out`, { soldOut: v }), { onError });
  const many = p.portions.length > 1 && !p.openPrice;
  const qr = useCommand((v: boolean) => api.post('/products/bulk', { ids: [p.id], showOnQr: v }), { onError });
  return (
    <div className={clsx('flex min-h-[60px] items-center gap-2 rounded-[inherit] py-1.5 pr-1', many && 'max-sm:flex-wrap', handle ? 'pl-2.5' : 'pl-1.5', pick?.on && 'bg-primary-soft')}>
      {pick ? <span className="w-9 shrink-0 pl-1"><Checkbox checked={pick.on} onChange={pick.set} label={<span className="sr-only">{t('pickNamed', { name: p.name })}</span>} /></span> : null}
      {handle}
      <button type="button" onClick={onOpen} className="flex min-h-11 min-w-0 flex-1 items-center gap-3 rounded-ctl text-left">
        {p.imageId ? <img src={fileUrl(p.imageId, 40)} alt="" loading="lazy" className="size-10 shrink-0 rounded-[8px] object-cover max-sm:hidden" /> : null}
        <span className={clsx('min-w-0', p.soldOut && 'opacity-60')}><span className="line-clamp-2 leading-snug font-semibold break-words">{p.name}</span></span>
        {p.soldOut ? <Badge hue="coral">{t('pos:soldOut')}</Badge> : null}
      </button>
      <div className={clsx('flex shrink-0 flex-col items-end gap-1 sm:flex-row sm:flex-wrap sm:justify-end sm:gap-x-3 lg:max-w-[60%]', many && 'max-sm:order-last max-sm:basis-full max-sm:pr-[72px]')}>
        {p.openPrice ? <span className="w-28 text-right text-[15px] text-muted">{t('pos:openPrice')}</span> : p.portions.map((x) => <PriceCell key={x.id} product={p} portion={x} />)}
      </div>
      <span className="grid w-16 shrink-0 place-items-center [&_label]:gap-0"><Switch checked={!p.soldOut} label={<span className="sr-only">{t('onSaleNamed', { name: p.name })}</span>} onChange={(on) => { patch(patchProducts([p.id], (x) => ({ ...x, soldOut: !on }))); soldOut.mutate(!on); }} /></span>
      <span className="grid w-16 shrink-0 place-items-center max-sm:hidden [&_label]:gap-0"><Switch checked={p.showOnQr} label={<span className="sr-only">{t('onQrNamed', { name: p.name })}</span>} onChange={(on) => { patch(patchProducts([p.id], (x) => ({ ...x, showOnQr: on }))); qr.mutate(on); }} /></span>
      <IconButton icon={Pencil} label={t('editNamed', { name: p.name })} className="text-muted max-sm:hidden" onClick={onOpen} />
    </div>
  );
}
/** Fiyat listede değiştirilir: Enter kaydeder ve sonraki fiyata geçer, Esc vazgeçer. */
function PriceCell({ product, portion }: { product: ProductView; portion: ProductView['portions'][number] }) {
  const { t } = useTranslation('catalog');
  const f = useFormat();
  const prices = usePrices();
  /** undefined: dokunulmadı, null: silinip boş bırakıldı (fiyat değişmez). */
  const [v, setV] = useState<number | null | undefined>(undefined);
  const cancel = useRef(false);
  const many = product.portions.length > 1;
  const name = many ? `${product.name}, ${portion.name}` : product.name;
  const save = () => {
    if (!cancel.current && typeof v === 'number' && v !== portion.price) prices.save([{ id: portion.id, price: v }], t('priceChanged', { name, from: f.plain(portion.price), to: f.plain(v) }), [{ id: portion.id, price: portion.price }]);
    cancel.current = false;
    setV(undefined);
  };
  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== 'Enter' && e.key !== 'Escape') return;
    e.preventDefault();
    cancel.current = e.key === 'Escape';
    const all = [...document.querySelectorAll<HTMLInputElement>('[data-price] input')];
    const next = e.key === 'Enter' ? all[all.indexOf(e.currentTarget) + 1] : undefined;
    if (next) next.focus();
    else e.currentTarget.blur();
  };
  return (
    <span className="flex items-center gap-2" data-price>
      {many ? <span className="max-w-24 truncate text-right max-sm:max-w-36 text-sm text-muted">{portion.name}</span> : null}
      <MoneyInput nullable aria-label={t('priceOf', { name })} value={v === undefined ? portion.price : v} onChange={setV} onBlur={save} onKeyDown={onKeyDown} className="w-28 shrink-0 [&_input]:border-line" enterKeyHint="next" />
    </span>
  );
}

function ArchiveDialog({ onClose, onRestore }: { onClose: () => void; onRestore: (id: string) => Promise<unknown> }) {
  const { t } = useTranslation('catalog');
  const f = useFormat();
  const { data } = useQuery({ queryKey: ['catalog', 'archived'], queryFn: () => api.get<ArchivedProductView[]>('/products/archived') });
  const [q, setQ] = useState('');
  const list = data?.filter((p) => p.name.toLocaleLowerCase(f.locale).includes(q.trim().toLocaleLowerCase(f.locale)));
  return (
    <Modal open size="md" title={t('archive')} subtitle={t('archiveHint')} onClose={onClose}>
      {!list ? <Loading /> : data?.length ? (
        <>
          {data.length > 8 ? <SearchInput value={q} onChange={setQ} placeholder={t('search')} className="mb-3" /> : null}
          <ul className="divide-y divide-line">{list.map((p) => <li key={p.id} className="flex min-h-14 items-center gap-3 py-1.5"><span className="min-w-0 flex-1"><span className="block truncate font-semibold">{p.name}</span><span className="block truncate text-sm text-muted">{p.categoryName}, {f.date(p.archivedAt)}</span></span><span className="num font-semibold">{f.money(p.price)}</span><Button icon={ArchiveRestore} tone="soft" onClick={() => void onRestore(p.id).then(() => toast(t('restored', { name: p.name }))).catch(() => {})}>{t('common:undo')}</Button></li>)}</ul>
          {list.length ? null : <p className="py-6 text-center text-muted">{t('notFound', { q })}</p>}
        </>
      ) : <Empty icon={Search} title={t('archiveEmpty')} />}
    </Modal>
  );
}
