import { newId } from '@ubipos/core';
import { useState } from 'react';
import { ApiError, preview, sendOrder } from '../api.ts';
import { cartTotal, lineDetails, lineProblem, linePrice, productOf, useModel } from '../model.ts';
import { Icon } from './icons.tsx';
import { Sheet, Stepper } from './sheet.tsx';

/** Sepet, ardından tek bakışlık onay. Sipariş kimliği bir kez üretilir: bağlantı kopup yeniden denense de iki sipariş oluşmaz. */
export function Cart({ onSent, onStale }: { onSent: () => Promise<void>; onStale: () => Promise<unknown> }) {
  const { menu, t, money, table, cart, setCart, open, say } = useModel();
  const [step, setStep] = useState<'edit' | 'confirm'>('edit');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [id] = useState(() => newId());
  const total = cartTotal(menu, cart.filter((l) => !lineProblem(menu, l)));
  const blocked = cart.some((l) => lineProblem(menu, l));

  const send = async () => {
    if (preview) return say(t('previewOnly'));
    setBusy(true);
    setError('');
    try {
      await sendOrder({ id, note: note.trim(), total, lines: cart.map(({ productId, portionId, modifierIds, note: n, qty }) => ({ productId, portionId, modifierIds, note: n, qty })) });
      setCart([]);
      await onSent();
      open({ kind: 'orders' });
    } catch (e) {
      const code = e instanceof ApiError ? e.code : 'OFFLINE';
      // Menü bu sırada değişmişse yenisi alınır; hangi ürünün sorunlu olduğu sepette görünür.
      if (['SOLD_OUT', 'GUEST_PRODUCT_GONE', 'GUEST_PRICE_CHANGED', 'MODIFIER_REQUIRED', 'MODIFIER_TOO_MANY', 'NOT_FOUND'].includes(code)) {
        await onStale();
        setStep('edit');
      }
      setError(t(`error.${code}`) === `error.${code}` ? t('error.OTHER') : t(`error.${code}`));
    } finally {
      setBusy(false);
    }
  };

  if (!cart.length) return <Sheet title={t('cart')}><p className="lead">{t('cartEmpty')}</p></Sheet>;
  if (step === 'confirm') {
    return (
      <Sheet title={t('confirmTitle', { table: table?.name ?? '' })} footer={<><button type="button" className="plain-btn" onClick={() => setStep('edit')}>{t('back')}</button><button type="button" className="primary" disabled={busy} aria-busy={busy} onClick={() => void send()}>{busy ? t('sending') : t('send')}{total !== null ? <b className="price">{money(total)}</b> : null}</button></>}>
        <ul className="plain-list">{cart.map((l) => <li key={l.key}><span>{l.qty} × {productOf(menu, l.productId)?.name}{lineDetails(menu, l) ? <small className="sub">{lineDetails(menu, l)}</small> : null}</span></li>)}</ul>
        <p className="lead">{t('confirmBody')}</p>
        {error ? <p className="flag" role="alert">{error}</p> : null}
      </Sheet>
    );
  }
  return (
    <Sheet title={t('cart')} footer={<button type="button" className="primary" disabled={blocked} onClick={() => setStep('confirm')}>{t('continue')}{total !== null ? <b className="price">{money(total)}</b> : null}</button>}>
      {error ? <p className="flag" role="alert">{error}</p> : null}
      <ul className="cart">
        {cart.map((l) => {
          const p = productOf(menu, l.productId);
          const bad = lineProblem(menu, l);
          const price = linePrice(menu, l);
          const extras = lineDetails(menu, l);
          return (
            <li key={l.key}>
              <button type="button" className="cart-name" disabled={bad} onClick={() => open({ kind: 'product', id: l.productId, line: l })}><b>{p?.name ?? t('removedItem')}</b>{extras ? <small>{extras}</small> : null}{bad ? <small className="bad">{p?.soldOut ? t('soldOut') : t('removedItem')}</small> : null}</button>
              {price !== null && !bad ? <span className="price">{money(price)}</span> : null}
              {bad ? <button type="button" className="round" aria-label={t('remove')} onClick={() => setCart(cart.filter((x) => x !== l))}><Icon name="trash" /></button>
                : <Stepper min={0} value={l.qty} label={p?.name ?? ''} onChange={(qty) => setCart(qty ? cart.map((x) => (x === l ? { ...x, qty } : x)) : cart.filter((x) => x !== l))} />}
            </li>
          );
        })}
      </ul>
      <label className="note"><span>{t('orderNote')} <small>{t('optional')}</small></span><textarea rows={2} maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} /></label>
    </Sheet>
  );
}
