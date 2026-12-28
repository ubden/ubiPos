import { GUEST_FONTS, GUEST_THEMES } from '@ubipos/contracts';
import { describe, expect, it } from 'vitest';
import { contrast, onColor, readable } from '../src/color.ts';
import { FONT_PAIRS, paletteOf, THEMES } from '../src/themes.ts';

/** İşletmenin seçebileceği uç renkler: çok açık, çok koyu, doygun ve orta ton. */
const COLORS = [null, '#ffffff', '#000000', '#ffff00', '#1746a2', '#c98a1b', '#808080', '#e4572e', '#3f7d20', '#ffb3c7'];

describe('temalar', () => {
  it('her temanın ve yazı tipi çiftinin karşılığı vardır', () => {
    expect(Object.keys(THEMES).sort()).toEqual([...GUEST_THEMES].sort());
    expect(Object.keys(FONT_PAIRS).sort()).toEqual([...GUEST_FONTS].sort());
  });
  it.each(GUEST_THEMES)('%s: seçilen renk ne olursa olsun yazılar okunur', (id) => {
    for (const color of COLORS) {
      const p = paletteOf(THEMES[id], color);
      const pairs: [string, string, string][] = [
        ['ink/bg', p.ink, p.bg], ['ink/surface', p.ink, p.surface], ['muted/bg', p.muted, p.bg], ['muted/surface', p.muted, p.surface],
        ['accentText/bg', p.accentText, p.bg], ['accentText/surface', p.accentText, p.surface], ['onAccent/accent', p.onAccent, p.accent], ['onBand/band', p.onBand, p.band],
      ];
      for (const [name, a, b] of pairs) expect(contrast(a, b), `${id} ${color ?? 'tema rengi'} ${name} ${a} ${b}`).toBeGreaterThanOrEqual(4.5);
    }
  });
  it('okunan renge dokunulmaz, okunmayanın tonu korunur', () => {
    expect(readable('#1746a2', '#ffffff')).toBe('#1746a2');
    const c = readable('#ffb3c7', '#ffffff');
    expect(contrast(c, '#ffffff')).toBeGreaterThanOrEqual(4.5);
    const [r, g, b] = [1, 3, 5].map((i) => Number.parseInt(c.slice(i, i + 2), 16)) as [number, number, number];
    expect(r).toBeGreaterThan(b);
    expect(b).toBeGreaterThan(g);
    expect(onColor('#ffff00')).toBe('#141414');
  });
});
