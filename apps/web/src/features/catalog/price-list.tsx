import type { CatalogView } from '@ubipos/contracts';
import { formatMoney, localDate } from '@ubipos/core';
import { type Dict, LANGUAGES, languageOf, translate } from '@ubipos/i18n';
import { useQuery } from '@tanstack/react-query';
import { Printer } from 'lucide-react';
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { useSession } from '../../lib/session.ts';
import { Button, Checkbox, Field, Input, Modal, Segmented, Switch } from '../../ui/index.ts';

const texts = import.meta.glob<Dict>('../../../../../packages/i18n/locales/*/print.json', { import: 'default' });
const load = async (code: string): Promise<Dict> => (await Object.entries(texts).find(([p]) => p.includes(`/locales/${code}/`))?.[1]()) ?? {};
/** Yazdırırken uygulamanın geri kalanı gizlenir; pencerenin kaydırma kilidi de kalkar. */
const PRINTING = ['print:[&>*:not([data-price-list])]:hidden', 'print:!overflow-visible', 'print:!h-auto'];

interface Shown { language: string; date: string; categories: string[]; descriptions: boolean }
export function PriceListDialog({ c, onClose }: { c: CatalogView; onClose: () => void }) {
  const { t } = useTranslation('catalog');
  const { venue } = useSession();
  const filled = c.categories.filter((x) => c.products.some((p) => p.categoryId === x.id && !p.openPrice));
  const [language, setLanguage] = useState(languageOf(venue.language).code);
  const [date, setDate] = useState(() => localDate(Date.now(), venue.timeZone));
  const [off, setOff] = useState<ReadonlySet<string>>(new Set());
  const [descriptions, setDescriptions] = useState(false);
  const { data: dict } = useQuery({ queryKey: ['print-text', language], queryFn: () => load(language), staleTime: Number.POSITIVE_INFINITY });
  const shown: Shown = { language, date, categories: filled.filter((x) => !off.has(x.id)).map((x) => x.id), descriptions };
  useEffect(() => {
    document.body.classList.add(...PRINTING);
    document.documentElement.classList.add('print:!overflow-visible', 'print:!h-auto');
    return () => {
      document.body.classList.remove(...PRINTING);
      document.documentElement.classList.remove('print:!overflow-visible', 'print:!h-auto');
    };
  }, []);
  return (
    <Modal open size="xl" bare title={t('priceList.title')} onClose={onClose} footer={<Button tone="primary" size="lg" icon={Printer} disabled={!dict || !date || !shown.categories.length} onClick={() => window.print()}>{t('common:print')}</Button>}>
      <div className="grid md:grid-cols-[280px_minmax(0,1fr)]">
        <div className="space-y-5 p-5">
          <div><p className="mb-1.5 text-sm font-semibold">{t('common:language')}</p><Segmented label={t('common:language')} value={language} onChange={setLanguage} options={LANGUAGES.map((l) => ({ value: l.code, label: l.name }))} /></div>
          <Field label={t('priceList.valid')}><Input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></Field>
          <Switch checked={descriptions} onChange={setDescriptions} label={t('priceList.descriptions')} />
          <fieldset><legend className="mb-1 text-sm font-semibold">{t('category.title')}</legend>{filled.map((x) => <Checkbox key={x.id} checked={!off.has(x.id)} label={x.name} onChange={(on) => { const n = new Set(off); if (on) n.delete(x.id); else n.add(x.id); setOff(n); }} />)}</fieldset>
        </div>
        <div className="border-t border-line bg-sunk p-3 md:border-t-0 md:border-l md:p-5">{dict && date ? <div className="mx-auto max-w-[640px] bg-white p-6 text-black shadow-tile md:p-8"><Sheet c={c} dict={dict} shown={shown} /></div> : null}</div>
      </div>
      {dict && date ? createPortal(<div data-price-list className="hidden bg-white text-black print:block"><Sheet c={c} dict={dict} shown={shown} /></div>, document.body) : null}
    </Modal>
  );
}
/** Kâğıt her temada beyazdır; renkler sabittir. */
function Sheet({ c, dict, shown }: { c: CatalogView; dict: Dict; shown: Shown }) {
  const { venue } = useSession();
  const { locale, code } = languageOf(shown.language);
  const say = (key: string, params?: Record<string, string>) => translate([dict], locale, key, params);
  const money = (v: number) => formatMoney(v, venue.currency, locale);
  const day = (iso: string) => new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${iso}T12:00:00Z`));
  return (
    <article lang={code} className="text-[11pt] leading-snug">
      <header className="mb-5 flex items-end justify-between gap-6 border-b-2 border-black pb-3">
        <div><p className="text-[20pt] leading-tight font-extrabold">{venue.name}</p><h1 className="mt-1 text-[12pt] font-bold">{say('priceList.title')}</h1></div>
        <p className="shrink-0 text-right">{say('priceList.valid', { date: day(shown.date) })}</p>
      </header>
      {c.categories.filter((x) => shown.categories.includes(x.id)).map((x) => (
        <section key={x.id} className="mb-5">
          <h2 className="mb-1 text-[14pt] font-bold break-after-avoid">{x.translations[code]?.name || x.name}</h2>
          {c.products.filter((p) => p.categoryId === x.id && !p.openPrice).map((p) => {
            const description = p.translations[code]?.description || (code === venue.language ? p.description : '');
            return (
              <div key={p.id} className="break-inside-avoid border-b border-black/20 py-1.5">
                <div className="flex items-baseline justify-between gap-4"><span className="font-semibold">{p.translations[code]?.name || p.name}</span>{p.portions.length > 1 ? null : <span className="num shrink-0 font-semibold">{money(p.portions[0]?.price ?? 0)}</span>}</div>
                {shown.descriptions && description ? <p className="text-[9.5pt] text-black/70">{description}</p> : null}
                {p.portions.length > 1 ? p.portions.map((y) => <div key={y.id} className="flex items-baseline justify-between gap-4 pl-4"><span>{y.name}</span><span className="num shrink-0 font-semibold">{money(y.price)}</span></div>) : null}
              </div>
            );
          })}
        </section>
      ))}
      <footer className="flex justify-between gap-6 pt-1 text-[9.5pt]"><span>{say('receipt.taxIncluded')}</span><span>{say('priceList.updated', { date: day(localDate(Date.now(), venue.timeZone)) })}</span></footer>
    </article>
  );
}
