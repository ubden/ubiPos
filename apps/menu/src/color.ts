/** Renk hesabı: işletmenin seçtiği renk ne olursa olsun yazılar okunur kalır. */
type Rgb = [number, number, number];
const parse = (hex: string): Rgb => [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16)) as Rgb;
const hex = (c: Rgb) => `#${c.map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('')}`;
function luminance(color: string): number {
  const [r, g, b] = parse(color).map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4)) as Rgb;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
export function contrast(a: string, b: string): number {
  const [x, y] = [luminance(a), luminance(b)];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}
export function mix(a: string, b: string, share: number): string {
  const [x, y] = [parse(a), parse(b)];
  return hex(x.map((v, i) => v + ((y[i] as number) - v) * share) as Rgb);
}
/** Zeminde okunana kadar rengi siyaha veya beyaza yaklaştırır; rengin tonu korunur. */
export function readable(color: string, bg: string, min = 4.5): string {
  if (contrast(color, bg) >= min) return color;
  const to = luminance(bg) > 0.18 ? '#000000' : '#ffffff';
  for (let k = 0.04; k < 1; k += 0.04) {
    const c = mix(color, to, k);
    if (contrast(c, bg) >= min) return c;
  }
  return to;
}
/** Dolu rengin üstüne gelecek yazı. */
export const onColor = (bg: string, dark = '#141414'): string => (contrast('#ffffff', bg) >= 4.5 ? '#ffffff' : contrast(dark, bg) >= 4.5 ? dark : contrast('#ffffff', bg) > contrast('#000000', bg) ? '#ffffff' : '#000000');
