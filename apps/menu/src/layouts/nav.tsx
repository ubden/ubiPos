import type { GuestCategory } from '@ubipos/contracts';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { imageUrl } from '../api.ts';
import { useModel } from '../model.ts';
import { Icon } from '../parts/icons.tsx';
import { Sheet } from '../parts/sheet.tsx';

const section = (id: string) => document.getElementById(`c-${id}`);
/** Yapışkan çubuğun altında kalan ilk bölüm etkin sayılır. */
function useActive(list: GuestCategory[]): [string, (id: string) => void] {
  const [active, setActive] = useState(list[0]?.id ?? '');
  const lock = useRef(0);
  useEffect(() => {
    let frame = 0;
    const read = () => {
      frame = 0;
      if (Date.now() < lock.current) return;
      const line = window.innerHeight * 0.28;
      const end = window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4;
      let hit = list[0]?.id ?? '';
      for (const c of list) if ((section(c.id)?.getBoundingClientRect().top ?? Number.POSITIVE_INFINITY) <= line) hit = c.id;
      setActive(end ? (list.at(-1)?.id ?? hit) : hit);
    };
    const on = () => {
      frame ||= requestAnimationFrame(read);
    };
    read();
    window.addEventListener('scroll', on, { passive: true });
    return () => {
      window.removeEventListener('scroll', on);
      cancelAnimationFrame(frame);
    };
  }, [list]);
  const go = (id: string) => {
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    setActive(id);
    // Kayma sürerken aradan geçilen bölümler düğmeleri oynatmasın.
    lock.current = Date.now() + (still ? 0 : 700);
    section(id)?.scrollIntoView({ behavior: still ? 'auto' : 'smooth', block: 'start' });
  };
  return [active, go];
}

export function CategoryBar({ list, tools }: { list: GuestCategory[]; tools: React.ReactNode }) {
  const { theme, menu, t, open } = useModel();
  const [active, go] = useActive(list);
  const row = useRef<HTMLElement>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: etkin kategori değişince çubuk ona kayar
  useLayoutEffect(() => {
    const box = row.current;
    const el = box?.querySelector<HTMLElement>('[aria-current]');
    if (!box || !el) return;
    // scrollIntoView sayfayı da kaydırır; yalnız çubuk kaydırılır.
    if (theme.nav === 'rail') box.scrollTo({ top: el.offsetTop - box.clientHeight / 2 + el.clientHeight / 2 });
    else box.scrollTo({ left: el.offsetLeft - box.clientWidth / 2 + el.clientWidth / 2, behavior: 'smooth' });
  }, [active, theme.nav]);
  if (theme.nav === 'none') return <div className="nav">{tools}</div>;
  if (theme.nav === 'menu') return <div className="nav"><button type="button" className="nav-menu" aria-haspopup="dialog" onClick={() => open({ kind: 'categories' })}><span>{list.find((c) => c.id === active)?.name ?? t('categories')}</span><Icon name="down" size={18} /></button>{tools}</div>;
  return (
    <div className="nav">
      <nav ref={row} className="nav-row" aria-label={t('categories')}>
        {list.map((c) => (
          <button key={c.id} type="button" aria-current={c.id === active ? 'true' : undefined} onClick={() => go(c.id)}>
            {theme.navPictures ? <Bubble c={c} show={menu.config.showImages} /> : null}<span>{c.name}</span>
          </button>
        ))}
      </nav>
      {tools}
    </div>
  );
}
/** Kategori görseli yoksa ilk ürün görseli, o da yoksa baş harf. */
function Bubble({ c, show }: { c: GuestCategory; show: boolean }) {
  const id = show ? (c.image ?? c.products.find((p) => p.image)?.image) : null;
  return <i className="bubble" aria-hidden="true">{id ? <img src={imageUrl(id, 200)} alt="" loading="lazy" decoding="async" /> : c.name.slice(0, 1)}</i>;
}
export function CategorySheet({ list }: { list: GuestCategory[] }) {
  const { t, close } = useModel();
  const go = (id: string) => {
    close();
    // Pencere kapanırken geri alınan kaydırma konumundan sonra gidilir.
    setTimeout(() => section(id)?.scrollIntoView({ block: 'start' }), 60);
  };
  return <Sheet title={t('categories')}><ul className="cat-list">{list.map((c) => <li key={c.id}><button type="button" onClick={() => go(c.id)}>{c.name}</button></li>)}</ul></Sheet>;
}
