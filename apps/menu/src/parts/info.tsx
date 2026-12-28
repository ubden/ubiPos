import { BRAND } from '@ubipos/core';
import { cartTotal, useModel } from '../model.ts';
import { Icon } from './icons.tsx';
import { Sheet } from './sheet.tsx';

export function Wifi() {
  const { table, t } = useModel();
  if (!table?.wifi) return null;
  return <Sheet title={t('wifi')}><dl className="facts big"><div><dt>{t('wifiName')}</dt><dd>{table.wifi.name}</dd></div>{table.wifi.password ? <div><dt>{t('wifiPassword')}</dt><dd className="select">{table.wifi.password}</dd></div> : null}</dl></Sheet>;
}
/** Sayfa sonu: iletişim, KDV ve alerjen bilgisi. */
export function Footer() {
  const { menu, t } = useModel();
  const c = menu.config;
  const rel = 'noreferrer noopener';
  return (
    <footer className="foot">
      <p className="foot-name">{c.name}</p>
      {c.address ? <p>{c.address}</p> : null}
      <p className="foot-links">
        {c.phone ? <a href={`tel:${c.phone.replace(/[^+\d]/g, '')}`}>{c.phone}</a> : null}
        {c.instagram ? <a href={`https://instagram.com/${c.instagram}`} target="_blank" rel={rel}>Instagram: {c.instagram}</a> : null}
        {c.website ? <a href={c.website} target="_blank" rel={rel}>{c.website.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '')}</a> : null}
      </p>
      <p className="small">{c.showPrices ? `${t('taxIncluded')} ` : ''}{t('allergenNotice')}</p>
      <p className="foot-links small">
        <a href={BRAND.url} target="_blank" rel={rel} lang="en">{BRAND.line}</a>
        {import.meta.env.PROD ? <a href="/source.zip">{t('source')}</a> : null}
      </p>
    </footer>
  );
}

/** Masadan yapılabilecekler: başparmağın ulaştığı yerde, tek satır. */
export function ServiceBar({ onCall, busy }: { onCall: (kind: 'waiter' | 'bill') => void; busy: boolean }) {
  const { table, cart, canOrder, menu, t, money, open } = useModel();
  if (!table) return null;
  const count = cart.reduce((a, l) => a + l.qty, 0);
  const waiting = table.orders.filter((o) => o.status === 'pending').length;
  const c = menu.config;
  const total = cartTotal(menu, cart);
  const showCart = canOrder && count > 0;
  const kinds = [...(c.calls ? (['waiter'] as const) : []), ...(c.billRequests ? (['bill'] as const) : [])];
  if (!kinds.length && !showCart && !table.orders.length) return null;
  return (
    <div className="bar" role="region" aria-label={t('service')}>
      {showCart ? <button type="button" className="primary bar-cart" onClick={() => open({ kind: 'cart' })}>{t('cartButton', { count })}{total !== null ? <b className="price">{money(total)}</b> : null}</button> : null}
      <div className="bar-row">
        {kinds.map((kind) => {
          const r = table.requests.find((x) => x.kind === kind);
          return <button key={kind} type="button" className="bar-btn" data-on={r ? (r.answered ? 'done' : 'wait') : undefined} disabled={busy || (!!r && Date.now() - r.at < 30_000)} onClick={() => onCall(kind)}><Icon name={r?.answered ? 'check' : kind === 'waiter' ? 'bell' : 'bill'} /><span>{t(r ? (r.answered ? `call.${kind}Done` : `call.${kind}Sent`) : `call.${kind}`)}</span></button>;
        })}
        {table.orders.length ? <button type="button" className="bar-btn" data-on={waiting ? 'wait' : undefined} onClick={() => open({ kind: 'orders' })}><Icon name="list" /><span>{waiting ? t('ordersWaiting') : t('orders')}</span></button> : null}
      </div>
    </div>
  );
}
