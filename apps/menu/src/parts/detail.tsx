import type { GuestGroup, GuestProduct } from '@qr/contracts';
import { useState } from 'react';
import { addToCart, type CartLine, defaultOptions, defaultPortion, groupsOf, linePrice, useModel } from '../model.ts';
import { tagKey, tagLabel } from '../tags.ts';
import { Picture } from './picture.tsx';
import { Sheet, Stepper } from './sheet.tsx';

function Options({ g, chosen, onChange }: { g: GuestGroup; chosen: string[]; onChange: (ids: string[]) => void }) {
  const { t, money } = useModel();
  const mine = g.options.filter((o) => chosen.includes(o.id));
  const single = g.max === 1;
  const rule = g.min > 0 ? (single ? t('pickOne') : t('pickAtLeast', { n: g.min })) : single ? t('optional') : t('pickUpTo', { n: g.max });
  const toggle = (id: string) => {
    const rest = chosen.filter((x) => !g.options.some((o) => o.id === x));
    if (single) return onChange(chosen.includes(id) && g.min === 0 ? rest : [...rest, id]);
    onChange(chosen.includes(id) ? chosen.filter((x) => x !== id) : [...chosen, id]);
  };
  return (
    <fieldset className="group">
      <legend>{g.name} <small>{rule}</small></legend>
      {g.options.map((o) => {
        const on = chosen.includes(o.id);
        return (
          <label key={o.id} className="choice">
            <input type={single && g.min > 0 ? 'radio' : 'checkbox'} name={g.id} checked={on} disabled={!on && !single && mine.length >= g.max} onChange={() => toggle(o.id)} />
            <span>{o.name}</span>{o.price ? <span className="price">+{money(o.price)}</span> : null}
          </label>
        );
      })}
    </fieldset>
  );
}

/** Ürün ayrıntısı; sipariş açıksa seçim ve adet de buradadır. */
export function Detail({ p, line }: { p: GuestProduct; line?: CartLine | undefined }) {
  const { menu, t, money, canOrder, cart, setCart, close, say } = useModel();
  const groups = groupsOf(menu, p);
  const [portionId, setPortion] = useState(line?.portionId ?? defaultPortion(p)?.id ?? '');
  const [modifierIds, setModifiers] = useState(line?.modifierIds ?? defaultOptions(groups));
  const [note, setNote] = useState(line?.note ?? '');
  const [qty, setQty] = useState(line?.qty ?? 1);
  const buy = canOrder && p.orderable && !p.soldOut;
  const missing = groups.find((g) => g.options.filter((o) => modifierIds.includes(o.id)).length < g.min);
  const draft = { productId: p.id, portionId, modifierIds, note: note.trim(), qty };
  const total = linePrice(menu, draft);
  const save = () => {
    setCart(line ? cart.map((x) => (x.key === line.key ? { ...draft, key: x.key } : x)) : addToCart(cart, draft));
    close();
    if (!line) say(t('added', { product: p.name }));
  };
  return (
    <Sheet title={p.name} picture={p.image && menu.config.showImages ? <Picture id={p.image} sizes="(min-width: 640px) 560px, 100vw" className="detail-pic" eager /> : undefined}
      footer={buy ? (
        <>
          <Stepper value={qty} onChange={setQty} label={t('quantity')} />
          <button type="button" className="primary" disabled={!!missing} onClick={save}>{missing ? t('pickFirst', { group: missing.name }) : line ? t('update') : t('addToCart')}{total !== null && !missing ? <b className="price">{money(total)}</b> : null}</button>
        </>
      ) : undefined}>
      {p.soldOut ? <p className="flag">{t('soldOut')}</p> : null}
      {p.description ? <p className="lead">{p.description}</p> : null}
      {p.portions.length > 1 && buy ? (
        <fieldset className="group">
          <legend>{t('portion')}</legend>
          {p.portions.map((x) => <label key={x.id} className="choice"><input type="radio" name="portion" checked={x.id === portionId} onChange={() => setPortion(x.id)} /><span>{x.name}</span>{x.price !== null ? <span className="price">{money(x.price)}</span> : null}</label>)}
        </fieldset>
      ) : <ul className="plain-list">{p.portions.map((x) => <li key={x.id}><span>{x.name}</span>{x.price !== null ? <b className="price">{money(x.price)}</b> : null}</li>)}</ul>}
      {buy ? groups.map((g) => <Options key={g.id} g={g} chosen={modifierIds} onChange={setModifiers} />)
        : groups.map((g) => <section key={g.id} className="group"><h3>{g.name}</h3><ul className="plain-list">{g.options.map((o) => <li key={o.id}><span>{o.name}</span>{o.price ? <span className="price">+{money(o.price)}</span> : null}</li>)}</ul></section>)}
      {buy ? <label className="note"><span>{t('note')} <small>{t('optional')}</small></span><textarea rows={2} maxLength={200} value={note} placeholder={t('notePlaceholder')} onChange={(e) => setNote(e.target.value)} /></label> : null}
      <dl className="facts">
        <div><dt>{t('allergens')}</dt><dd>{p.allergens.length ? p.allergens.map((a) => t(`allergen.${a}`)).join(', ') : t('noAllergens')}</dd></div>
        {p.calories ? <div><dt>{t('energy')}</dt><dd>{p.calories} kcal</dd></div> : null}
        {p.tags.length ? <div><dt>{t('features')}</dt><dd>{p.tags.map((x) => tagLabel(t, tagKey(x))).join(', ')}</dd></div> : null}
      </dl>
    </Sheet>
  );
}
