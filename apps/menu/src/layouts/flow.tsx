import type { GuestCategory } from '@ubipos/contracts';
import { useEffect, useState } from 'react';
import { useModel } from '../model.ts';
import { Icon } from '../parts/icons.tsx';
import { Category, picsOf, Products } from './category.tsx';

/** Kategori listesi açılır kapanır. Aynı anda birden çoğu açık kalabilir; kapanan bölüm okuyanın yerini kaydırmaz. */
function Accordion({ list }: { list: GuestCategory[] }) {
  const { menu } = useModel();
  const [open, setOpen] = useState<string[]>([list[0]?.id ?? '']);
  return (
    <div className="accordion">
      {list.map((c) => {
        const on = open.includes(c.id);
        return (
          <section key={c.id} className="cat" id={`c-${c.id}`} data-pics={picsOf(c, menu.config.showImages)}>
            <h2 className="cat-name"><button type="button" aria-expanded={on} aria-controls={`p-${c.id}`} onClick={() => setOpen(on ? open.filter((x) => x !== c.id) : [...open, c.id])}><span>{c.name}</span><i aria-hidden="true" /></button></h2>
            <div id={`p-${c.id}`} hidden={!on}>{on ? <Products products={c.products} /> : null}</div>
          </section>
        );
      })}
    </div>
  );
}
/** Önce dizin, sonra sayfa: uzun menüde misafir yalnız baktığı bölümü görür. */
function Chapters({ list }: { list: GuestCategory[] }) {
  const { t } = useModel();
  const [at, setAt] = useState<string | null>(() => decodeURIComponent(location.hash.slice(1)) || null);
  useEffect(() => {
    const on = () => setAt(decodeURIComponent(location.hash.slice(1)) || null);
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  const i = list.findIndex((c) => c.id === at);
  const go = (id: string) => {
    location.hash = id;
    window.scrollTo({ top: 0 });
  };
  const c = list[i];
  if (!c) return <nav className="index" aria-label={t('categories')}>{list.map((x) => <button key={x.id} type="button" onClick={() => go(x.id)}><span>{x.name}</span><span className="dots" aria-hidden="true" /><small>{x.products.length}</small></button>)}</nav>;
  const [prev, next] = [list[i - 1], list[i + 1]];
  return (
    <div className="chapter">
      <button type="button" className="chapter-up" onClick={() => go('')}><Icon name="back" size={20} />{t('allCategories')}</button>
      <Category key={c.id} c={c} />
      <nav className="chapter-nav" aria-label={t('categories')}>{prev ? <button type="button" onClick={() => go(prev.id)}><small>{t('previous')}</small>{prev.name}</button> : <span />}{next ? <button type="button" onClick={() => go(next.id)}><small>{t('next')}</small>{next.name}</button> : null}</nav>
    </div>
  );
}

/** Arama ve süzgeç açıkken bütün akışlar düz listeye döner: sonuç hiçbir yerde saklı kalmaz. */
export function Flow({ list, filtered }: { list: GuestCategory[]; filtered: boolean }) {
  const { theme } = useModel();
  if (!filtered && theme.flow === 'accordion') return <Accordion list={list} />;
  if (!filtered && theme.flow === 'chapters') return <Chapters list={list} />;
  return <>{list.map((c) => <Category key={c.id} c={c} />)}</>;
}
