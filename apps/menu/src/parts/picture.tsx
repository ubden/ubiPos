import { imageUrl } from '../api.ts';

const WIDTHS = [200, 480, 900];
/** Kutusu CSS'te sabittir: görsel geç gelse de sayfa zıplamaz. */
export function Picture({ id, sizes, className, eager }: { id: string; sizes: string; className?: string; eager?: boolean }) {
  return <img className={className} src={imageUrl(id, 480)} srcSet={WIDTHS.map((w) => `${imageUrl(id, w)} ${w}w`).join(', ')} sizes={sizes} alt="" width="4" height="3" loading={eager ? 'eager' : 'lazy'} decoding="async" />;
}
