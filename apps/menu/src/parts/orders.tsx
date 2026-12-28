import { languageOf } from '../i18n.ts';
import { productOf, useModel } from '../model.ts';
import { Sheet } from './sheet.tsx';

/** Bu telefondan verilen siparişler ve personelin yanıtı. */
export function Orders() {
  const { menu, table, t, money, lang } = useModel();
  const time = new Intl.DateTimeFormat(languageOf(lang).locale, { hour: '2-digit', minute: '2-digit' });
  return (
    <Sheet title={t('orders')}>
      {table?.orders.length ? table.orders.map((o) => (
        <section key={o.id} className="order" data-status={o.status}>
          <p className="order-state" role="status"><b>{t(`status.${o.status}`)}</b><time>{time.format(o.createdAt)}</time></p>
          <p>{o.status === 'rejected' ? o.reason : t(`statusBody.${o.status}`)}</p>
          <ul className="plain-list">{o.lines.map((l, i) => <li key={i} data-off={l.removed || undefined}><span>{l.qty} × {productOf(menu, l.productId)?.name ?? l.name}{l.portionName ? `, ${l.portionName}` : ''}</span>{l.removed ? <small>{t('takenOut')}</small> : null}</li>)}</ul>
          {o.total !== null && o.status !== 'rejected' ? <p className="order-total"><span>{t('total')}</span><b className="price">{money(o.total)}</b></p> : null}
        </section>
      )) : <p className="lead">{t('noOrders')}</p>}
    </Sheet>
  );
}
