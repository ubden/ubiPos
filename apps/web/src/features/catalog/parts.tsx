import type { CatalogView, ProductView, Translations } from '@ubipos/contracts';
import { COUNTRIES, localDate, TAX_CLASSES, type TaxClass, taxRateBp } from '@ubipos/core';
import { LANGUAGES } from '@ubipos/i18n';
import { useQueryClient } from '@tanstack/react-query';
import clsx from 'clsx';
import { ChevronDown } from 'lucide-react';
import { type ReactNode, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useFormat } from '../../lib/format.ts';
import { useSession } from '../../lib/session.ts';
import { showError } from '../../lib/toast.ts';
import { confirm, Field, Input, Textarea } from '../../ui/index.ts';

export const refresh = [['catalog']];
/** Sunucu yanıtını beklemeden listeyi günceller; hata olursa sunucudaki hâle döner. */
export function useCatalogPatch() {
  const qc = useQueryClient();
  return {
    patch: (fn: (c: CatalogView) => CatalogView) => {
      void qc.cancelQueries({ queryKey: ['catalog'] });
      qc.setQueryData<CatalogView>(['catalog'], (c) => (c ? fn(c) : c));
    },
    onError: (e: unknown) => {
      showError(e);
      void qc.invalidateQueries({ queryKey: ['catalog'] });
    },
  };
}
export const patchProducts = (ids: readonly string[], change: (p: ProductView) => ProductView) => (c: CatalogView): CatalogView => {
  const set = new Set(ids);
  return { ...c, products: c.products.map((p) => (set.has(p.id) ? change(p) : p)) };
};

/** Ülke profilindeki sınıflar, bugünkü oranlarıyla. */
export function useTaxClasses(): { value: TaxClass; label: string; rate: string }[] {
  const { t } = useTranslation('catalog');
  const { venue } = useSession();
  const f = useFormat();
  return useMemo(() => {
    const today = localDate(Date.now(), venue.timeZone);
    return TAX_CLASSES.map((value) => ({ value, label: t(`tax.${value}`), rate: f.percent(taxRateBp(COUNTRIES[venue.country], value, today, venue.venueType)) }));
  }, [t, venue, f]);
}
/** Yeni ürün, kategorisindeki çoğunluğun vergi sınıfını alır. */
export function usualTax(products: ProductView[], categoryId: string): TaxClass {
  const n = Map.groupBy(products.filter((p) => p.categoryId === categoryId), (p) => p.taxClass);
  return [...n].sort((a, b) => b[1].length - a[1].length)[0]?.[0] ?? 'food';
}

/** Kapalıyken özetini gösteren bölüm. */
export function Section({ title, sum, open: initial = false, children }: { title: string; sum?: ReactNode; open?: boolean; children: ReactNode }) {
  const [open, setOpen] = useState(initial);
  return (
    <section className="border-t border-line">
      <h3>
        <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="flex min-h-14 w-full items-center gap-3 text-left">
          <span className="shrink-0 font-semibold">{title}</span>
          <span className="min-w-0 flex-1 truncate text-right text-[15px] text-muted">{open ? null : sum}</span>
          <ChevronDown aria-hidden className={clsx('size-5 shrink-0 text-muted transition-transform', open && 'rotate-180')} />
        </button>
      </h3>
      {open ? <div className="space-y-4 pb-5">{children}</div> : null}
    </section>
  );
}

/** İşletmenin dili dışındaki bütün diller; yeni dil eklenince alanı kendiliğinden gelir. */
export function useOtherLanguages() {
  const { venue } = useSession();
  return LANGUAGES.filter((l) => l.code !== venue.language);
}
export function TranslationFields({ value, onChange, name, description }: { value: Translations; onChange: (v: Translations) => void; name: string; description?: string }) {
  const { t } = useTranslation('catalog');
  const languages = useOtherLanguages();
  const set = (code: string, part: { name?: string; description?: string }) => {
    const { [code]: old, ...rest } = value;
    const next = Object.fromEntries(Object.entries({ ...old, ...part }).filter(([, v]) => v));
    onChange(Object.keys(next).length ? { ...rest, [code]: next } : rest);
  };
  return languages.map((l) => (
    <div key={l.code} lang={l.code} className="space-y-2">
      <Field label={l.name}><Input value={value[l.code]?.name ?? ''} maxLength={200} placeholder={name} onChange={(e) => set(l.code, { name: e.target.value })} /></Field>
      {description === undefined ? null : <Textarea aria-label={t('translation.description', { language: l.name })} rows={2} maxLength={2000} value={value[l.code]?.description ?? ''} placeholder={description || t('field.description')} onChange={(e) => set(l.code, { description: e.target.value })} />}
    </div>
  ));
}
export const translationSum = (v: Translations): string => Object.entries(v).filter(([, x]) => x.name).map(([k]) => k.toUpperCase()).join(', ');

/** Kaydedilmemiş formu kapatırken sorar. */
export function useLeave(dirty: boolean, onClose: () => void): () => void {
  const { t } = useTranslation();
  return () => {
    if (!dirty) onClose();
    else void confirm(t('common:unsaved.title'), { body: t('common:unsaved.body'), yes: t('common:unsaved.leave'), tone: 'plain' }).then((yes) => yes && onClose());
  };
}
export const changed = (a: unknown, b: unknown): boolean => JSON.stringify(a) !== JSON.stringify(b);
/** Her satırı 44 px'lik, sola yaslı seçenek listesi. */
export const optionClass = (on: boolean) => clsx('flex min-h-11 items-center gap-2 rounded-ctl border px-3.5 text-left text-[15px] font-medium', on ? 'border-primary bg-primary-soft text-primary-text' : 'border-line-strong hover:bg-sunk');
