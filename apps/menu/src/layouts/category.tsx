import type { GuestCategory, GuestProduct } from '@qr/contracts';
import { useModel } from '../model.ts';
import { Item } from './item.tsx';

/** Listedeki görselin ekranda kapladığı yaklaşık genişlik; telefon gereğinden büyüğünü indirmesin. */
const SIZES: Partial<Record<string, string>> = { plain: '96px', meyhane: '56px', grill: '72px', fish: '92px', trattoria: '84px', hotel: '72px', roast: '50vw', brunch: '45vw', patisserie: '180px', aperitivo: '50vw' };

/** "½ porsiyon", "1 porsiyon" → ["½", "1"] ve ortak "porsiyon". */
function columnsOf(products: GuestProduct[]): { labels: string[]; heads: string[]; shared: string } | null {
  const rank = new Map<string, number[]>();
  for (const p of products) {
    const base = (p.portions.find((x) => x.isDefault) ?? p.portions[0])?.price || 1;
    for (const x of p.portions) rank.set(x.name, [...(rank.get(x.name) ?? []), (x.price ?? 0) / base]);
  }
  const mean = (l: number[]) => l.reduce((a, b) => a + b, 0) / l.length;
  const labels = [...rank].sort((a, b) => mean(a[1]) - mean(b[1])).map(([name]) => name);
  if (labels.length < 2 || labels.length > 3) return null;
  const last = labels.map((l) => l.split(' ').at(-1));
  const shared = labels.every((l) => l.includes(' ')) && new Set(last).size === 1 ? (last[0] ?? '') : '';
  return { labels, heads: labels.map((l) => (shared ? l.slice(0, -shared.length - 1) : l)), shared };
}
function Columns({ products, sizes }: { products: GuestProduct[]; sizes: string }) {
  const { money, menu } = useModel();
  const cols = menu.config.showPrices ? columnsOf(products) : null;
  if (!cols) return <ul className="items">{products.map((p) => <Item key={p.id} p={p} sizes={sizes} />)}</ul>;
  return (
    <>
      <p className="col-head" data-cols={cols.labels.length} aria-hidden="true"><span>{cols.shared}</span>{cols.heads.map((h) => <b key={h}>{h}</b>)}</p>
      <ul className="items" data-cols={cols.labels.length}>
        {products.map((p) => (
          <Item key={p.id} p={p} sizes={sizes}>
            <ul className="cols">{cols.labels.map((l) => {
              const x = p.portions.find((y) => y.name === l);
              return <li key={l}>{x?.price ? <><span className="sr">{l}: </span><span className="price">{money(x.price)}</span></> : null}</li>;
            })}</ul>
          </Item>
        ))}
      </ul>
    </>
  );
}

/** Ürünleri bir arada görünen biçimde dizer: kutular, porsiyon sütunları veya yana kayan raf. */
export function Products({ products }: { products: GuestProduct[] }) {
  const { theme, menu } = useModel();
  const sizes = SIZES[menu.config.theme] ?? '100vw';
  if (theme.items === 'columns') return <Columns products={products} sizes={sizes} />;
  return <ul className={theme.items === 'shelf' ? 'items shelf' : 'items'} data-many={products.length > 5 ? '' : undefined} {...(theme.items === 'shelf' ? { tabIndex: 0 } : {})}>{products.map((p) => <Item key={p.id} p={p} sizes={sizes} />)}</ul>;
}
export function picsOf(c: GuestCategory, show: boolean): 'none' | 'some' | 'all' {
  const n = show ? c.products.filter((p) => p.image).length : 0;
  return n === 0 ? 'none' : n === c.products.length ? 'all' : 'some';
}
export function Category({ c }: { c: GuestCategory }) {
  const { menu } = useModel();
  return (
    <section className="cat" id={`c-${c.id}`} data-pics={picsOf(c, menu.config.showImages)} aria-labelledby={`h-${c.id}`}>
      <h2 className="cat-name" id={`h-${c.id}`}><span>{c.name}</span></h2>
      <Products products={c.products} />
    </section>
  );
}
