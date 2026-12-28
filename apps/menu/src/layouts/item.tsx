import type { GuestPortion, GuestProduct } from '@ubipos/contracts';
import { addToCart, defaultOptions, defaultPortion, groupsOf, needsChoice, useModel } from '../model.ts';
import { Icon } from '../parts/icons.tsx';
import { Picture } from '../parts/picture.tsx';
import { tagKey, tagLabel } from '../tags.ts';

/** Fiyat; saatli indirim sürüyorsa eski fiyat üstü çizili olarak yanındadır. */
export function Price({ x }: { x: GuestPortion | undefined }) {
  const { money, t } = useModel();
  if (!x || x.price === null) return null;
  return <span className="price">{x.listPrice !== null ? <s><span className="sr">{t('listPrice')}: </span>{money(x.listPrice)}</s> : null}{money(x.price)}</span>;
}
/** Porsiyonlar: tekse yalnız fiyat, birden çoksa her birinin adı ve fiyatı. */
export function Prices({ p }: { p: GuestProduct }) {
  if (p.portions.every((x) => x.price === null)) return null;
  if (p.portions.length === 1) return <p className="prices"><Price x={p.portions[0]} /></p>;
  return <ul className="prices many">{p.portions.map((x) => <li key={x.id}><span className="por">{x.name}</span><span className="dots" aria-hidden="true" /><Price x={x} /></li>)}</ul>;
}

export function AddButton({ p }: { p: GuestProduct }) {
  const { menu, t, canOrder, cart, setCart, inCart, open, say } = useModel();
  if (!canOrder || !p.orderable || p.soldOut) return null;
  const n = inCart(p.id);
  const add = () => {
    if (needsChoice(menu, p)) return open({ kind: 'product', id: p.id });
    setCart(addToCart(cart, { productId: p.id, portionId: defaultPortion(p)?.id ?? '', modifierIds: defaultOptions(groupsOf(menu, p)), note: '', qty: 1 }));
    say(t('added', { product: p.name }));
  };
  return <button type="button" className="add" data-n={n || undefined} aria-label={t('addProduct', { product: p.name })} onClick={add}>{n || <Icon name="plus" size={20} />}</button>;
}

export function Meta({ p }: { p: GuestProduct }) {
  const { t } = useModel();
  if (!p.soldOut && !p.tags.length && !p.calories) return null;
  return <p className="meta">{p.soldOut ? <b className="sold">{t('soldOut')}</b> : null}{p.tags.map((x) => <span key={x}>{tagLabel(t, tagKey(x))}</span>)}{p.calories ? <span>{p.calories} kcal</span> : null}</p>;
}

/** Tek işaretleme, birçok görünüm: kutunun içindeki yerleşimi temanın CSS'i belirler. */
export function Item({ p, sizes, children }: { p: GuestProduct; sizes: string; children?: React.ReactNode }) {
  const { menu, theme, open } = useModel();
  const picture = p.image && menu.config.showImages && (!theme.featuredPicturesOnly || p.featured) ? p.image : null;
  return (
    <li className="item" data-pic={picture ? '' : undefined} data-sold={p.soldOut ? '' : undefined} data-feat={p.featured ? '' : undefined}>
      {picture ? <span className="pic"><Picture id={picture} sizes={sizes} /></span> : null}
      <div className="txt">
        <h3 className="name"><button type="button" className="hit" onClick={() => open({ kind: 'product', id: p.id })}>{p.name}</button></h3>
        {p.description ? <p className="desc">{p.description}</p> : null}
        <Meta p={p} />
      </div>
      <span className="dots" aria-hidden="true" />
      {children ?? <Prices p={p} />}
      <AddButton p={p} />
    </li>
  );
}
