import type { GuestThemeId } from '@ubipos/contracts';
import type { ReactNode } from 'react';
import '../../../../menu/src/fonts/fonts.css';
import { FONT_PAIRS, ITALIC, type Palette, paletteOf, THEMES } from '../../../../menu/src/themes.ts';

const W = 120;
type Draw = (p: Palette) => ReactNode;
const R = (x: number, y: number, w: number, h: number, fill: string, rx = 0) => <rect key={`${x}-${y}-${w}-${h}`} x={x} y={y} width={w} height={h} rx={rx} fill={fill} />;
/** Yazı satırı: ad ve açıklama. */
const txt = (x: number, y: number, w: number, p: Palette) => [R(x, y, w * 0.7, 4, p.ink, 1), R(x, y + 7, w, 2.5, p.muted, 1), R(x, y + 14, w * 0.3, 4, p.accentText, 1)];
const each = <T,>(list: T[], fn: (x: T, i: number) => ReactNode) => list.map(fn);

/** Temanın yerleşimini anlatan küçük çizim; ad ve yazı tipi gerçektir. */
const SKETCH: Record<GuestThemeId, { title: [number, number, number, 'start' | 'middle']; draw: Draw }> = {
  plain: { title: [10, 24, 15, 'start'], draw: (p) => [R(10, 40, 24, 2.5, p.accent), R(0, 42.5, W, 0.8, p.line), ...each([54, 86, 118], (y) => [...txt(10, y, 60, p), R(88, y - 2, 22, 22, p.line, 4), R(10, y + 25, 100, 0.8, p.line)])] },
  roast: { title: [14, 24, 17, 'start'], draw: (p) => [<path key="g" d="M8 8h104v26H8zM8 52h104v90H8zM60 52v90M8 97h104" fill="none" stroke={p.ink} strokeWidth="1.2" />, R(8, 34, 36, 7, p.accent), R(8.6, 52.6, 50.8, 19, '#a9b3aa'), R(60.6, 97.6, 50.8, 19, '#a9b3aa'), ...txt(13, 76, 36, p), ...txt(65, 58, 36, p), ...txt(13, 103, 36, p), ...txt(65, 121, 36, p)] },
  meyhane: { title: [60, 26, 18, 'middle'], draw: (p) => [...each([18, 32, 46, 60, 74, 88, 102], (x) => <circle key={x} cx={x} cy="38" r="1.8" fill={p.accent} />), R(59.6, 52, 0.8, 88, p.line), ...each([52, 74, 96, 118], (y) => [...txt(10, y, 40, p), ...txt(70, y, 40, p)])] },
  grill: { title: [9, 28, 24, 'start'], draw: (p) => [R(0, 40, 34, 13, p.ink), R(9, 66, 102, 2, p.accent), ...each([75, 91, 107, 123], (y) => [R(9, y, 44, 5, p.ink), R(9, y + 7, 34, 2.5, p.muted), R(74, y + 1, 14, 5, p.accentText), R(96, y + 1, 15, 5, p.accentText)])] },
  fish: { title: [12, 25, 17, 'start'], draw: (p) => [R(5, 34, 110, 120, p.bg, 5), <rect key="f" x="11" y="50" width="98" height="92" rx="8" fill="none" stroke={p.line} strokeWidth="1.4" />, R(38, 46, 44, 8, p.bg), R(44, 48, 32, 4, p.accentText, 1), ...each([62, 90, 118], (y) => [<circle key={y} cx="27" cy={y + 8} r="9" fill={p.surface} stroke={p.ink} />, ...txt(43, y, 54, p)])] },
  brunch: { title: [60, 24, 17, 'middle'], draw: (p) => [...each([16, 40, 64, 88], (x) => <circle key={x} cx={x} cy="54" r="8.5" fill={p.surface} stroke={x === 16 ? p.accent : p.line} strokeWidth="1.5" />), ...each([[32, 88], [88, 88], [32, 136], [88, 136]], ([x = 0, y = 0]) => [<circle key={`${x}${y}`} cx={x} cy={y} r="17" fill={p.surface} />, <circle key={`b${x}${y}`} cx={x} cy={y} r="10" fill={p.accent} opacity=".55" />, R(x - 16, y + 20, 32, 3.5, p.ink, 1)])] },
  patisserie: { title: [60, 26, 18, 'middle'], draw: (p) => [...each([64, 118], (y) => [...each([10, 48, 86], (x) => <path key={x} d={`M${x} ${y + 22}v-12a14 14 0 0 1 28 0v12z`} fill={p.surface} />), R(0, y + 22, W, 4, p.line), ...each([10, 48, 86], (x) => R(x, y + 30, 22, 3.5, p.ink, 1))])] },
  burger: { title: [8, 26, 20, 'start'], draw: (p) => [...each(Array.from({ length: 15 }, (_, i) => i * 8), (x) => [R(x, 34, 4, 4, p.ink), R(x + 4, 38, 4, 4, p.ink)]), R(0, 42, 28, 118, p.surface), R(0, 42, 28, 24, p.ink), ...each([47, 72, 97, 122], (y) => R(7, y, 14, 14, p.bg, 2)), R(34, 50, 78, 34, p.line, 3), R(34, 89, 44, 6, p.ink), R(98, 89, 14, 6, p.accentText), R(34, 106, 78, 34, p.line, 3)] },
  trattoria: { title: [9, 38, 23, 'start'], draw: (p) => [...each([0, 16, 32, 48, 64, 80, 96, 112], (x) => R(x, 0, 8, 11, p.ink)), ...each([54, 104, 122], (y) => [R(9, y, 102, 1, p.ink), R(9, y + 6, 44, 6, p.ink, 2), R(102, y + 8.5, 9, 1.4, p.accentText)]), ...each([72, 88], (y) => [R(9, y, 12, 12, p.surface), R(26, y + 1, 42, 3.5, p.ink, 1), R(26, y + 7, 52, 2.5, p.muted, 1), R(97, y + 1, 14, 4, p.accentText, 1)])] },
  tasting: { title: [60, 32, 18, 'middle'], draw: (p) => [R(0, 46, W, 0.7, p.line), R(0, 58, W, 0.7, p.line), R(10, 50.5, 24, 3, p.ink, 1), ...each([76, 104, 132], (y) => [R(36, y, 48, 5, p.ink, 1), R(26, y + 9, 68, 2.5, p.muted, 1), R(53, y + 15, 14, 3, p.accentText, 1)])] },
  aperitivo: { title: [9, 36, 27, 'start'], draw: (p) => [R(9, 46, 26, 5, p.ink, 1), R(40, 46, 26, 5, p.muted, 1), R(0, 62, 56, 42, p.surface), ...txt(62, 66, 44, p), R(64, 110, 56, 42, p.surface), ...txt(9, 114, 44, p)] },
  hotel: { title: [60, 32, 18, 'middle'], draw: (p) => [<rect key="f" x="6" y="6" width="108" height="146" fill={p.surface} stroke={p.line} />, R(14, 42, 92, 0.7, p.line), R(14, 44.5, 92, 0.7, p.line), ...each([60, 77, 94, 111, 128], (y, i) => [R(14, y, 26 + ((i * 11) % 22), 4.5, p.ink, 1), <path key={y} d={`M${46 + ((i * 11) % 22)} ${y + 4}H98`} stroke={p.muted} strokeDasharray="1 2.5" />, R(101, y, 5, 4.5, p.ink, 1)])] },
};

export function ThemeThumb({ id, name, color }: { id: GuestThemeId; name: string; color: string | null }) {
  const theme = THEMES[id];
  const p = paletteOf(theme, color);
  const font = FONT_PAIRS[theme.font];
  const s = SKETCH[id];
  const [x, y, size, anchor] = s.title;
  const upper = id === 'grill' || id === 'burger';
  const ink = id === 'burger' || id === 'patisserie' || id === 'aperitivo' ? p.accentText : theme.colors.band ? p.onBand : p.ink;
  const weight = { grill: 900, burger: 900, roast: 800, aperitivo: 300, tasting: 400 }[id as string] ?? 600;
  return (
    <svg viewBox={`0 0 ${W} 150`} aria-hidden="true" className="block w-full" style={{ background: id === 'fish' ? p.band : p.bg }}>
      {id === 'patisserie' ? R(8, 8, 104, 32, p.surface, 5) : null}
      {id === 'brunch' ? <path d="M0 0h120v32q-60 14-120 0z" fill={p.band} /> : theme.colors.band && id !== 'fish' ? R(0, 0, W, 40, p.band) : null}
      {s.draw(p)}
      <text x={x} y={y} textAnchor={anchor} fill={ink} fontSize={size} fontWeight={weight} fontStyle={ITALIC.has(font.display) ? 'italic' : undefined} fontFamily={`'${font.display}', ${font.fallback}`} textLength={name.length * size * 0.62 > 104 ? 100 : undefined} lengthAdjust="spacingAndGlyphs">{upper ? name.toLocaleUpperCase('tr') : name}</text>
    </svg>
  );
}
