import type { Allergen, CatalogView, PortionView, ProductView } from '@ubipos/contracts';
import { newId, sum, type TaxClass } from '@ubipos/core';
import clsx from 'clsx';
import { Archive, Plus, Trash2, X } from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { api } from '../../lib/api.ts';
import { defaultPortion } from '../../lib/catalog.ts';
import { useFormat } from '../../lib/format.ts';
import { useCommand } from '../../lib/hooks.ts';
import { toast } from '../../lib/toast.ts';
import { Button, Checkbox, Chip, ColorPicker, Field, IconButton, ImagePicker, Input, Modal, MoneyInput, NumberInput, Select, Switch, Textarea } from '../../ui/index.ts';
import { SortableList } from '../../ui/sortable.tsx';
import { RecipePart, RecipeSum } from '../stock/recipe.tsx';
import { changed, optionClass, refresh, Section, TranslationFields, translationSum, useLeave, useTaxClasses, usualTax } from './parts.tsx';

/** `contracts` paketinden değer almak zod'u da sayfaya indirir; liste burada tutulur, eksik kalırsa tip denetimi uyarır. */
const ALLERGENS = Object.keys({ gluten: 1, crustaceans: 1, eggs: 1, fish: 1, peanuts: 1, soy: 1, milk: 1, nuts: 1, celery: 1, mustard: 1, sesame: 1, sulphites: 1, lupin: 1, molluscs: 1 } satisfies Record<Allergen, 1>) as Allergen[];

type Draft = Omit<ProductView, 'id' | 'soldOut'>;
const portion = (name: string, price = 0, isDefault = false): PortionView => ({ id: newId(), name, price, takeawayPrice: null, deliveryPrice: null, factor: 1000, isDefault });
const blank = (c: CatalogView, categoryId: string): Draft => ({
  categoryId, name: '', shortName: null, description: '', translations: {}, imageId: null, color: null, barcode: null, taxClass: usualTax(c.products, categoryId), taxSplit: null, stationId: null, allergens: [], tags: [],
  calories: null, prepMinutes: null, defaultCourse: null, showOnQr: true, featured: false, openPrice: false, sort: Math.max(-1, ...c.products.filter((p) => p.categoryId === categoryId).map((p) => p.sort)) + 1, portions: [portion('1', 0, true)], modifierGroupIds: [],
});
function draftOf(p: ProductView): Draft {
  const { id: _i, soldOut: _s, ...rest } = p;
  return rest;
}
/** Seçilmiş ama artık olmayan kategoriye dayanmamak için yeni kategori adı da burada yazılabilir. */
const NEW = '+';

export function ProductPanel({ c, id, categoryId, onClose, onArchive }: { c: CatalogView; id: string | null; categoryId: string | null; onClose: () => void; onArchive: (id: string) => void }) {
  const { t } = useTranslation('catalog');
  const [start, setStart] = useState<Draft>(() => { const p = c.products.find((x) => x.id === id); return p ? draftOf(p) : blank(c, categoryId ?? NEW); });
  const [v, setV] = useState(start);
  const [productId, setProductId] = useState(() => id ?? newId());
  const [taxTouched, setTaxTouched] = useState(false);
  const [newCategory, setNewCategory] = useState('');
  const [tried, setTried] = useState(false);
  const nameInput = useRef<HTMLInputElement>(null);
  const set = (part: Partial<Draft>) => setV((x) => ({ ...x, ...part }));
  const many = v.portions.length > 1;
  const setPortion = (pid: string, part: Partial<PortionView>) => setV((x) => ({ ...x, portions: x.portions.map((p) => (p.id === pid ? { ...p, ...part } : p)) }));
  const close = useLeave(changed(start, v) || !!newCategory, onClose);
  const names = v.portions.map((p) => p.name.trim().toLocaleLowerCase());
  const badPortion = many && names.some((n, i) => !n || names.indexOf(n) !== i);
  const ready = !!v.name.trim() && !badPortion && (v.categoryId !== NEW || !!newCategory.trim());

  const save = useCommand(async (again: boolean) => {
    let category = v.categoryId;
    if (category === NEW) {
      category = newId();
      await api.put(`/categories/${category}`, { name: newCategory.trim(), color: '#0f8b8d', stationId: c.stations[0]?.id ?? null, sort: Math.max(-1, ...c.categories.map((x) => x.sort)) + 1 });
      setV((x) => ({ ...x, categoryId: category }));
      setNewCategory('');
    }
    await api.put(`/products/${productId}`, { ...v, categoryId: category, name: v.name.trim(), shortName: v.shortName?.trim() || null, barcode: v.barcode?.trim() || null, portions: v.portions.map((p) => ({ ...p, name: p.name.trim() || '1' })) });
    return { again, category };
  }, { refresh, onDone: ({ again, category }) => {
    toast(t(id ? 'savedNamed' : 'addedNamed', { name: v.name.trim() }));
    if (!again) return onClose();
    // Sıradaki ürün aynı kategoride, aynı vergi ve istasyonla başlar.
    const next = { ...blank(c, category), taxClass: v.taxClass, stationId: v.stationId, modifierGroupIds: v.modifierGroupIds, sort: v.sort + 1 };
    setStart(next);
    setV(next);
    setProductId(newId());
    setTried(false);
    nameInput.current?.focus();
  } });
  const submit = (again: boolean) => {
    if (ready && !save.isPending) save.mutate(again);
    else setTried(true);
  };

  return (
    <Modal open side title={id ? start.name : t('product.add')} onClose={close}
      footer={id
        ? <><Button icon={Archive} className="mr-auto" onClick={() => onArchive(productId)}>{t('toArchive')}</Button><Button type="submit" form="product" tone="primary" busy={save.isPending} className="min-w-32">{t('common:save')}</Button></>
        : <><Button busy={save.isPending} onClick={() => submit(false)}>{t('common:save')}</Button><Button type="submit" form="product" tone="primary" busy={save.isPending} className="flex-1">{t('product.saveNext')}</Button></>}>
      <form id="product" noValidate className="space-y-4" onSubmit={(e) => { e.preventDefault(); submit(!id); }}>
        <Field label={t('common:name')} error={tried && !v.name.trim() ? t('product.nameNeeded') : undefined}><Input ref={nameInput} autoFocus={!id} value={v.name} maxLength={120} aria-invalid={tried && !v.name.trim()} onChange={(e) => set({ name: e.target.value })} className="!text-lg font-semibold" /></Field>
        <div className="grid grid-cols-2 gap-3">
          {many ? null : <Field label={t('field.price')}><MoneyInput value={v.portions[0]?.price ?? 0} disabled={v.openPrice} onChange={(price) => setPortion(v.portions[0]?.id ?? '', { price: price ?? 0 })} /></Field>}
          <Field label={t('field.category')} className={many ? 'col-span-2' : ''}>
            <Select value={v.categoryId} onChange={(x) => set({ categoryId: x, ...(taxTouched || id ? {} : { taxClass: usualTax(c.products, x) }) })} options={[...c.categories.map((x) => ({ value: x.id, label: x.name })), { value: NEW, label: t('category.new') }]} />
          </Field>
        </div>
        {v.categoryId === NEW ? <Field label={t('category.name')} error={tried && !newCategory.trim() ? t('category.nameNeeded') : undefined}><Input value={newCategory} maxLength={120} onChange={(e) => setNewCategory(e.target.value)} /></Field> : null}
        <button type="submit" className="sr-only" tabIndex={-1}>{t('common:save')}</button>
      </form>
      <div className="mt-5">
        <Portions v={v} set={set} setPortion={setPortion} error={tried && badPortion} />
        <Options c={c} v={v} set={set} />
        <Section title={t('stock:recipe.title')} sum={id ? <RecipeSum id={id} product={v} /> : t('stock:recipe.no')}>{id ? <RecipePart id={id} product={v} /> : <p className="text-[15px] text-pretty text-muted">{t('stock:recipe.saveFirst')}</p>}</Section>
        <Tax v={v} set={(part) => { setTaxTouched(true); set(part); }} />
        <Section title={t('section.kitchen')} sum={[c.stations.find((s) => s.id === v.stationId)?.name, v.defaultCourse ? t('pos:courseN', { n: v.defaultCourse }) : ''].filter(Boolean).join(', ') || t('fromCategory')}>
          <Field label={t('field.station')}><Select value={v.stationId ?? ''} onChange={(x) => set({ stationId: x || null })} options={[{ value: '', label: stationOf(c, v.categoryId) ? t('fromCategoryNamed', { name: stationOf(c, v.categoryId) }) : t('fromCategory') }, ...c.stations.map((s) => ({ value: s.id, label: s.name }))]} /></Field>
          <Field label={t('pos:course')} hint={t('courseHint')}><Select value={String(v.defaultCourse ?? '')} onChange={(x) => set({ defaultCourse: x ? Number(x) : null })} options={[{ value: '', label: t('courseNone') }, ...[1, 2, 3, 4].map((n) => ({ value: String(n), label: t('pos:courseN', { n }) }))]} /></Field>
        </Section>
        <Section title={t('section.look')} sum={[v.imageId ? t('field.image') : '', v.description].filter(Boolean).join(', ') || t('common:none')}>
          <ImagePicker label={t('field.image')} value={v.imageId} onChange={(imageId) => set({ imageId })} />
          <Field label={t('field.description')}><Textarea value={v.description} maxLength={2000} onChange={(e) => set({ description: e.target.value })} /></Field>
          <Field label={t('field.shortName')} hint={t('shortNameHint')}><Input value={v.shortName ?? ''} maxLength={40} onChange={(e) => set({ shortName: e.target.value || null })} /></Field>
          <Switch checked={v.color !== null} label={t('ownColor')} onChange={(on) => set({ color: on ? (c.categories.find((x) => x.id === v.categoryId)?.color ?? '#1746a2') : null })} />
          {v.color ? <ColorPicker label={t('common:color')} value={v.color} onChange={(color) => set({ color })} /> : null}
        </Section>
        <Labels c={c} v={v} set={set} />
        <Section title={t('section.sale')} sum={[v.barcode, v.openPrice ? t('pos:openPrice') : '', v.showOnQr ? '' : t('notOnQr')].filter(Boolean).join(', ')}>
          <Field label={t('field.barcode')}><Input value={v.barcode ?? ''} maxLength={60} inputMode="numeric" className="num" onKeyDown={(e) => e.key === 'Enter' && e.preventDefault()} onChange={(e) => set({ barcode: e.target.value || null })} /></Field>
          <div className="divide-y divide-line">
            <Switch checked={v.openPrice} label={t('pos:openPrice')} hint={t('openPriceHint')} onChange={(openPrice) => set({ openPrice })} />
            <Switch checked={v.showOnQr} label={t('showOnQr')} onChange={(showOnQr) => set({ showOnQr })} />
            <Switch checked={v.featured} label={t('featured')} onChange={(featured) => set({ featured })} />
          </div>
        </Section>
        <Section title={t('translation.title')} sum={translationSum(v.translations) || t('common:none')}><TranslationFields value={v.translations} onChange={(translations) => set({ translations })} name={v.name} description={v.description} /></Section>
      </div>
    </Modal>
  );
}
function stationOf(c: CatalogView, categoryId: string): string {
  const id = c.categories.find((x) => x.id === categoryId)?.stationId;
  return c.stations.find((s) => s.id === id)?.name ?? '';
}

type Part = { v: Draft; set: (part: Partial<Draft>) => void };
const FACTORS = [250, 500, 750, 1000, 1250, 1500, 2000, 2500, 3000, 4000, 5000];
function Portions({ v, set, setPortion, error }: Part & { setPortion: (id: string, part: Partial<PortionView>) => void; error: boolean }) {
  const { t } = useTranslation('catalog');
  const f = useFormat();
  const many = v.portions.length > 1;
  const first = defaultPortion(v as unknown as ProductView);
  const add = () => set({ portions: [...v.portions.map((p) => (many || p.name !== '1' ? p : { ...p, name: t('portion.full') })), portion('', first.price)] });
  const body = (
    <>
      <SortableList items={v.portions} nameOf={(p) => p.name || t('portion.name')} disabled={!many} onSort={(portions) => set({ portions })} className="space-y-3">
        {(p, handle) => (
          <div className={clsx(many && 'rounded-card border border-line bg-card p-3')}>
            {many ? (
              <div className="mb-3 flex items-end gap-2">
                {handle}
                <Field label={t('portion.name')} className="min-w-0 flex-1"><Input autoFocus={!p.name} value={p.name} maxLength={60} placeholder={t('portion.example')} aria-invalid={error && !p.name.trim()} onChange={(e) => setPortion(p.id, { name: e.target.value })} /></Field>
                <Field label={t('field.price')} className="w-32"><MoneyInput value={p.price} onChange={(price) => setPortion(p.id, { price: price ?? 0 })} /></Field>
              </div>
            ) : null}
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              <Field label={t('common:type.takeaway')}><MoneyInput nullable value={p.takeawayPrice} placeholder={f.plain(p.price)} onChange={(takeawayPrice) => setPortion(p.id, { takeawayPrice })} /></Field>
              <Field label={t('common:type.delivery')}><MoneyInput nullable value={p.deliveryPrice} placeholder={f.plain(p.price)} onChange={(deliveryPrice) => setPortion(p.id, { deliveryPrice })} /></Field>
              {many ? <Field label={t('portion.factor')}><Select value={String(p.factor)} onChange={(x) => setPortion(p.id, { factor: Number(x) })} options={[...new Set([...FACTORS, p.factor])].sort((a, b) => a - b).map((x) => ({ value: String(x), label: `× ${f.qty(x)}` }))} /></Field> : null}
            </div>
            {many ? (
              <div className="mt-2 flex items-center justify-between gap-3">
                <label className="flex min-h-11 items-center gap-2.5 text-[15px]"><input type="radio" name="default-portion" checked={p.id === first.id} onChange={() => set({ portions: v.portions.map((x) => ({ ...x, isDefault: x.id === p.id })) })} className="size-5 accent-primary" />{t('portion.default')}</label>
                <IconButton icon={Trash2} label={t('deleteNamed', { name: p.name || t('portion.name') })} onClick={() => { const left = v.portions.filter((x) => x.id !== p.id); set({ portions: left.map((x, i) => ({ ...x, isDefault: left.some((y) => y.isDefault) ? x.isDefault : i === 0 })) }); }} />
              </div>
            ) : null}
          </div>
        )}
      </SortableList>
      {error ? <p role="alert" className="text-sm font-medium text-coral-text">{t('portion.nameNeeded')}</p> : null}
      <p className="text-sm text-pretty text-muted">{t(many ? 'portion.hintMany' : 'portion.hint')}</p>
      {v.portions.length < 12 ? <Button icon={Plus} tone="soft" onClick={add}>{t('portion.add')}</Button> : null}
    </>
  );
  return <Section key={many ? 'many' : 'one'} open={many} title={t('portion.title')} sum={many ? v.portions.map((p) => p.name).join(', ') : first.takeawayPrice !== null || first.deliveryPrice !== null ? t('portion.other') : t('portion.single')}>{body}</Section>;
}

function Options({ c, v, set }: { c: CatalogView } & Part) {
  const { t } = useTranslation('catalog');
  const groups = v.modifierGroupIds.flatMap((id) => c.modifierGroups.find((g) => g.id === id) ?? []);
  const rest = c.modifierGroups.filter((g) => !v.modifierGroupIds.includes(g.id));
  return (
    <Section title={t('tab.options')} sum={groups.map((g) => g.name).join(', ') || t('common:none')}>
      {groups.length ? <SortableList items={groups} nameOf={(g) => g.name} className="space-y-2" onSort={(list) => set({ modifierGroupIds: list.map((g) => g.id) })}>
        {(g, handle) => <div className="flex min-h-12 items-center gap-1 rounded-ctl border border-line bg-card pl-3">{handle}<span className="min-w-0 flex-1 py-1.5"><span className="block font-medium">{g.name}</span><span className="block truncate text-sm text-muted">{g.modifiers.map((m) => m.name).join(', ')}</span></span><IconButton icon={X} label={t('deleteNamed', { name: g.name })} onClick={() => set({ modifierGroupIds: v.modifierGroupIds.filter((x) => x !== g.id) })} /></div>}
      </SortableList> : null}
      {rest.length ? <div className="flex flex-wrap gap-2">{rest.map((g) => <Chip key={g.id} onClick={() => set({ modifierGroupIds: [...v.modifierGroupIds, g.id] })}><Plus aria-hidden className="size-4" />{g.name}</Chip>)}</div> : null}
      {c.modifierGroups.length ? null : <p className="text-[15px] text-pretty text-muted">{t('options.noneYet')}</p>}
    </Section>
  );
}

function Tax({ v, set }: Part) {
  const { t } = useTranslation('catalog');
  const classes = useTaxClasses();
  const label = (x: TaxClass) => classes.find((c) => c.value === x)?.label ?? x;
  const split = v.taxSplit;
  // Son satır kalanı alır; toplam her zaman %100 olur.
  const write = (rows: { taxClass: TaxClass; shareBp: number }[]) => {
    const head = rows.slice(0, -1);
    const last = rows.at(-1);
    if (last) set({ taxSplit: [...head, { ...last, shareBp: 10_000 - sum(head.map((x) => x.shareBp)) }] });
  };
  return (
    <Section title={t('field.tax')} sum={split ? split.map((s) => `${label(s.taxClass)} ${s.shareBp / 100}%`).join(', ') : `${label(v.taxClass)}, ${classes.find((x) => x.value === v.taxClass)?.rate}`}>
      {split ? (
        <div className="space-y-2">
          {split.map((s, i) => {
            const last = i === split.length - 1;
            const room = 10_000 - sum(split.filter((_, j) => j !== i && j !== split.length - 1).map((x) => x.shareBp)) - 100;
            return (
              <div key={i} className="flex items-center gap-2">
                <Select label={t('field.tax')} value={s.taxClass} onChange={(taxClass) => write(split.map((x, j) => (j === i ? { ...x, taxClass } : x)))} options={classes.map((x) => ({ value: x.value, label: `${x.label}, ${x.rate}` }))} className="flex-1" />
                <span className="relative w-24"><NumberInput aria-label={t('taxShare', { name: label(s.taxClass) })} disabled={last} value={Math.round(s.shareBp / 100)} min={1} max={Math.floor(room / 100)} onChange={(n) => write(split.map((x, j) => (j === i ? { ...x, shareBp: n * 100 } : x)))} className="pr-8 text-right" /><span aria-hidden className="absolute inset-y-0 right-3 grid place-items-center text-muted">%</span></span>
              </div>
            );
          })}
        </div>
      ) : (
        <div role="radiogroup" aria-label={t('field.tax')} className="grid gap-2 sm:grid-cols-2">
          {classes.map((x) => <button key={x.value} type="button" role="radio" aria-checked={v.taxClass === x.value} onClick={() => set({ taxClass: x.value })} className={optionClass(v.taxClass === x.value)}><span className="flex-1">{x.label}</span><span className="num">{x.rate}</span></button>)}
        </div>
      )}
      <Switch checked={!!split} label={t('taxSplit')} hint={t('taxSplitHint')} onChange={(on) => set({ taxSplit: on ? [{ taxClass: 'food', shareBp: 7000 }, { taxClass: 'soft_drink', shareBp: 3000 }] : null })} />
    </Section>
  );
}

function Labels({ c, v, set }: { c: CatalogView } & Part) {
  const { t } = useTranslation('catalog');
  const [text, setText] = useState('');
  const known = useMemo(() => [...new Set(c.products.flatMap((p) => p.tags))], [c]);
  const add = (tag: string) => {
    const s = tag.trim().slice(0, 30);
    if (s && !v.tags.includes(s) && v.tags.length < 12) set({ tags: [...v.tags, s] });
    setText('');
  };
  return (
    <Section title={t('section.labels')} sum={[...v.allergens.map((a) => t(`allergen.${a}`)), ...v.tags].join(', ') || t('common:none')}>
      <fieldset><legend className="mb-1 text-sm font-semibold">{t('field.allergens')}</legend><div className="grid grid-cols-2 gap-x-4 sm:grid-cols-3">{ALLERGENS.map((a) => <Checkbox key={a} checked={v.allergens.includes(a)} label={t(`allergen.${a}`)} onChange={(on) => set({ allergens: ALLERGENS.filter((x) => (x === a ? on : v.allergens.includes(x))) })} />)}</div></fieldset>
      <div>
        <Field label={t('field.tags')}><Input value={text} maxLength={30} placeholder={t('tagExample')} onChange={(e) => setText(e.target.value)} onBlur={() => add(text)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); add(text); } }} /></Field>
        <div className="mt-2 flex flex-wrap gap-2">
          {v.tags.map((x) => <Chip key={x} on onClick={() => set({ tags: v.tags.filter((y) => y !== x) })}>{x}<X aria-hidden className="size-4" /></Chip>)}
          {known.filter((x) => !v.tags.includes(x)).slice(0, 12).map((x) => <Chip key={x} onClick={() => add(x)}><Plus aria-hidden className="size-4" />{x}</Chip>)}
        </div>
      </div>
      <Field label={t('field.calories')} className="w-40"><Input inputMode="numeric" className="num" value={v.calories ?? ''} onChange={(e) => { const n = Number.parseInt(e.target.value.replace(/\D/g, ''), 10); set({ calories: Number.isNaN(n) ? null : Math.min(20_000, n) }); }} /></Field>
    </Section>
  );
}
