import type { CatalogView, ModifierGroupView } from '@ubipos/contracts';
import { newId } from '@ubipos/core';
import { ChevronRight, ListPlus, Plus, Trash2 } from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { api } from '../../lib/api.ts';
import { fold } from '../../lib/catalog.ts';
import { useFormat } from '../../lib/format.ts';
import { useCommand } from '../../lib/hooks.ts';
import { toast } from '../../lib/toast.ts';
import { Button, Checkbox, Empty, Field, IconButton, Input, Modal, MoneyInput, NumberInput, Page, SearchInput, Segmented } from '../../ui/index.ts';
import { SortableList } from '../../ui/sortable.tsx';
import { OptionRecipes } from '../stock/recipe.tsx';
import { changed, refresh, Section, TranslationFields, translationSum, useLeave } from './parts.tsx';

const usedBy = (c: CatalogView, id: string) => c.products.filter((p) => p.modifierGroupIds.includes(id));
function useRule() {
  const { t } = useTranslation('catalog');
  return (g: { min: number; max: number }) => (g.min === 0 ? t('options.ruleFree', { count: g.max }) : g.min === g.max ? t('options.ruleExact', { count: g.min }) : t('options.ruleRange', { min: g.min, max: g.max }));
}
export function OptionsTab({ c }: { c: CatalogView }) {
  const { t } = useTranslation('catalog');
  const f = useFormat();
  const rule = useRule();
  const [open, setOpen] = useState<string | null>(null);
  const add = <Button tone="primary" icon={Plus} onClick={() => setOpen('new')}>{t('options.add')}</Button>;
  return (
    <>
      {c.modifierGroups.length ? (
        <Page className="pt-4">
          <div className="mx-auto max-w-4xl">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3"><p className="min-w-0 flex-1 basis-60 text-pretty text-muted">{t('options.intro')}</p>{add}</div>
            <ul className="divide-y divide-line overflow-hidden rounded-card border border-line bg-card">
              {c.modifierGroups.map((g) => (
                <li key={g.id}>
                  <button type="button" onClick={() => setOpen(g.id)} className="flex min-h-[72px] w-full items-center gap-4 px-4 py-3 text-left hover:bg-sunk">
                    <span className="min-w-0 flex-1"><span className="flex flex-wrap items-baseline gap-x-3"><span className="text-[17px] font-bold">{g.name}</span><span className="text-[15px] text-muted">{rule(g)}</span></span><span className="mt-0.5 line-clamp-2 text-[15px] text-muted">{g.modifiers.map((m) => (m.price ? `${m.name} +${f.short(m.price)}` : m.name)).join(', ')}</span></span>
                    <span className="num shrink-0 text-[15px] text-muted">{t('options.usedIn', { count: usedBy(c, g.id).length })}</span><ChevronRight aria-hidden className="size-5 shrink-0 text-muted rtl:rotate-180" />
                  </button>
                </li>
              ))}
            </ul>
          </div>
        </Page>
      ) : <Empty icon={ListPlus} title={t('options.none')} body={t('options.intro')} action={add} />}
      {open ? <GroupPanel key={open} c={c} id={open === 'new' ? null : open} onClose={() => setOpen(null)} /> : null}
    </>
  );
}

type Kind = 'one' | 'free' | 'own';
function GroupPanel({ c, id, onClose }: { c: CatalogView; id: string | null; onClose: () => void }) {
  const { t } = useTranslation('catalog');
  const [start] = useState<ModifierGroupView>(() => c.modifierGroups.find((g) => g.id === id) ?? { id: newId(), name: '', translations: {}, min: 1, max: 1, sort: Math.max(-1, ...c.modifierGroups.map((g) => g.sort)) + 1, modifiers: [{ id: newId(), name: '', translations: {}, price: 0, isDefault: false }] });
  const [before] = useState(() => usedBy(c, start.id).map((p) => p.id));
  const [v, setV] = useState(start);
  const [products, setProducts] = useState<ReadonlySet<string>>(new Set(before));
  const [tried, setTried] = useState(false);
  const list = useRef<HTMLDivElement>(null);
  const set = (part: Partial<ModifierGroupView>) => setV((x) => ({ ...x, ...part }));
  const filled = v.modifiers.filter((m) => m.name.trim());
  const kind: Kind = v.min === 1 && v.max === 1 ? 'one' : v.min === 0 ? 'free' : 'own';
  const [own, setOwn] = useState(kind === 'own');
  const setKind = (k: Kind) => {
    setOwn(k === 'own');
    const max = k === 'one' ? 1 : k === 'free' ? Math.max(1, Math.min(20, filled.length)) : Math.max(2, v.max);
    set({ min: k === 'free' ? 0 : 1, max, modifiers: capDefaults(v.modifiers, max) });
  };
  const defaults = v.modifiers.filter((m) => m.isDefault).length;
  const close = useLeave(changed(start, v) || changed([...before].sort(), [...products].sort()), onClose);
  const tooFew = filled.length < v.min;
  const put = async (g: ModifierGroupView, ids: string[]) => {
    const { id: key, ...body } = g;
    await api.put(`/modifier-groups/${key}`, body);
    await api.put(`/modifier-groups/${key}/products`, { productIds: ids });
  };
  const save = useCommand(() => put({ ...v, name: v.name.trim(), modifiers: filled.map((m) => ({ ...m, name: m.name.trim() })) }, [...products]), { refresh, onDone: () => { toast(t('savedNamed', { name: v.name.trim() })); onClose(); } });
  const restore = useCommand(() => put(start, before), { refresh });
  const remove = useCommand(() => api.del(`/modifier-groups/${start.id}`), { refresh, onDone: () => { onClose(); toast(t('deletedNamed', { name: start.name }), { action: { label: t('common:undo'), run: () => restore.mutate() } }); } });
  const addOption = () => {
    if (v.modifiers.length >= 60) return;
    set({ modifiers: [...v.modifiers, { id: newId(), name: '', translations: {}, price: 0, isDefault: false }] });
    setTimeout(() => [...(list.current?.querySelectorAll<HTMLInputElement>('[data-option]') ?? [])].at(-1)?.focus());
  };
  const change = (mid: string, part: Partial<ModifierGroupView['modifiers'][number]>) => set({ modifiers: v.modifiers.map((m) => (m.id === mid ? { ...m, ...part } : m)) });
  const toggleDefault = (mid: string, on: boolean) => set({ modifiers: v.modifiers.map((m) => (m.id === mid ? { ...m, isDefault: on } : v.max === 1 && on ? { ...m, isDefault: false } : m)) });
  return (
    <Modal open side title={id ? start.name : t('options.add')} onClose={close}
      footer={<>{id ? <Button icon={Trash2} className="mr-auto" busy={remove.isPending} onClick={() => remove.mutate()}>{t('common:delete')}</Button> : null}<Button tone="primary" busy={save.isPending} className={id ? 'min-w-32' : 'flex-1'} onClick={() => (v.name.trim() && filled.length && !tooFew ? save.mutate() : setTried(true))}>{t('common:save')}</Button></>}>
      <div className="space-y-5">
        <Field label={t('options.name')} error={tried && !v.name.trim() ? t('options.nameNeeded') : undefined}><Input autoFocus={!id} value={v.name} maxLength={120} placeholder={t('options.example')} onChange={(e) => set({ name: e.target.value })} className="font-semibold" /></Field>
        <div>
          <p className="mb-1.5 text-sm font-semibold">{t('options.rule')}</p>
          <Segmented<Kind> label={t('options.rule')} value={own ? 'own' : kind} onChange={setKind} options={[{ value: 'one', label: t('options.one') }, { value: 'free', label: t('options.free') }, { value: 'own', label: t('options.own') }]} />
          {own || kind !== 'one' ? (
            <div className="mt-3 grid grid-cols-2 gap-3">
              {own ? <Field label={t('options.min')}><NumberInput value={v.min} min={0} max={20} onChange={(min) => set({ min, max: Math.max(min, v.max) })} /></Field> : null}
              <Field label={t('options.max')}><NumberInput value={v.max} min={1} max={20} onChange={(max) => set({ max, min: Math.min(v.min, max), modifiers: capDefaults(v.modifiers, max) })} /></Field>
            </div>
          ) : null}
        </div>
        <div ref={list}>
          <div className="mb-1.5 flex items-center gap-2 text-sm font-semibold"><span className="flex-1">{t('options.list')}</span><span className="w-28 text-right max-sm:hidden">{t('options.diff')}</span><span className="w-20 text-center max-sm:hidden">{t('options.default')}</span><span className="w-9 max-sm:hidden" /></div>
          <SortableList items={v.modifiers} nameOf={(m) => m.name || t('options.option')} onSort={(modifiers) => set({ modifiers })} className="space-y-2">
            {(m, handle) => (
              <div className="flex items-center gap-2 bg-card pl-1.5 max-sm:flex-wrap max-sm:pb-2">
                {handle}
                <Input data-option aria-label={t('options.option')} value={m.name} maxLength={120} onChange={(e) => change(m.id, { name: e.target.value })} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addOption(); } }} className="min-w-0 flex-1 max-sm:basis-3/5" />
                <span aria-hidden className="order-2 ml-8 text-sm text-muted sm:hidden">{t('options.diff')}</span>
                <MoneyInput aria-label={t('options.diffOf', { name: m.name })} value={m.price} onChange={(price) => change(m.id, { price: price ?? 0 })} className="w-28 shrink-0 max-sm:order-2" />
                <span className="shrink-0 max-sm:order-2 sm:grid sm:w-20 sm:place-items-center sm:[&_label]:gap-0"><Checkbox checked={m.isDefault} disabled={!m.isDefault && v.max > 1 && defaults >= v.max} onChange={(on) => toggleDefault(m.id, on)} label={<><span className="sr-only">{t('options.defaultOf', { name: m.name })}</span><span aria-hidden className="text-sm text-muted sm:hidden">{t('options.default')}</span></>} /></span>
                <IconButton icon={Trash2} label={t('deleteNamed', { name: m.name || t('options.option') })} className="!w-9 max-sm:order-1" disabled={v.modifiers.length < 2} onClick={() => set({ modifiers: v.modifiers.filter((x) => x.id !== m.id) })} />
              </div>
            )}
          </SortableList>
          {tried && tooFew ? <p role="alert" className="mt-2 text-sm font-medium text-coral-text">{t('options.tooFew', { count: v.min })}</p> : null}
          <Button icon={Plus} tone="soft" className="mt-3" onClick={addOption}>{t('options.addOption')}</Button>
        </div>
      </div>
      <div className="mt-5">
        <Section title={t('options.products')} sum={t('productCount', { count: products.size })} open={!id}><ProductPicker c={c} value={products} onChange={setProducts} /></Section>
        {id ? <Section title={t('stock:recipe.title')}><OptionRecipes options={start.modifiers} /></Section> : null}
        <Section title={t('translation.title')} sum={translationSum(v.translations) || t('common:none')}>
          <TranslationFields value={v.translations} onChange={(translations) => set({ translations })} name={v.name} />
          {filled.map((m) => <fieldset key={m.id} className="border-t border-line pt-3"><legend className="sr-only">{m.name}</legend><p className="mb-2 font-semibold">{m.name}</p><div className="space-y-3"><TranslationFields value={m.translations} onChange={(translations) => change(m.id, { translations })} name={m.name} /></div></fieldset>)}
        </Section>
      </div>
    </Modal>
  );
}
/** En çok seçim azalınca fazla varsayılanlar kalkar; yoksa satışta kural çiğnenmiş başlar. */
function capDefaults(list: ModifierGroupView['modifiers'], max: number): ModifierGroupView['modifiers'] {
  let left = max;
  return list.map((m) => (m.isDefault && left-- <= 0 ? { ...m, isDefault: false } : m));
}

export function ProductPicker({ c, value, onChange }: { c: CatalogView; value: ReadonlySet<string>; onChange: (v: Set<string>) => void }) {
  const { t } = useTranslation('catalog');
  const [q, setQ] = useState('');
  const groups = useMemo(() => {
    const words = fold(q).split(/\s+/).filter(Boolean);
    return c.categories.map((category) => ({ category, products: c.products.filter((p) => p.categoryId === category.id && words.every((w) => fold(p.name).includes(w))) })).filter((g) => g.products.length);
  }, [c, q]);
  const toggle = (ids: string[], on: boolean) => { const n = new Set(value); for (const id of ids) if (on) n.add(id); else n.delete(id); onChange(n); };
  return (
    <div>
      <SearchInput value={q} onChange={setQ} placeholder={t('search')} className="mb-2" />
      {groups.map(({ category, products }) => {
        const ids = products.map((p) => p.id);
        return (
          <fieldset key={category.id} className="mb-2">
            <legend className="sr-only">{category.name}</legend>
            <div className="font-bold"><Checkbox checked={ids.every((x) => value.has(x))} onChange={(on) => toggle(ids, on)} label={category.name} /></div>
            <div className="grid pl-9 sm:grid-cols-2 sm:gap-x-4">{products.map((p) => <Checkbox key={p.id} checked={value.has(p.id)} onChange={(on) => toggle([p.id], on)} label={p.name} />)}</div>
          </fieldset>
        );
      })}
      {groups.length ? null : <p className="py-4 text-center text-muted">{q ? t('notFound', { q }) : t('menuEmpty')}</p>}
    </div>
  );
}
