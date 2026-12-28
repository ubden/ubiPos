import type { GuestFontId, GuestThemeId } from '@ubipos/contracts';
import { onColor, readable } from './color.ts';

/**
 * Tema = bu dosyada bir kayıt + styles/themes/<kimlik>.css.
 * Yeni tema: kimliği contracts/guest.ts içindeki GUEST_THEMES'e, adını qrmenu çevirisine ekleyin.
 */
export interface GuestTheme {
  /** scroll: hepsi alt alta. accordion: kategoriler açılıp kapanır. chapters: önce kategori dizini, sonra sayfası. */
  flow: 'scroll' | 'accordion' | 'chapters';
  /** list: her ürün bir kutu (biçimi CSS verir). columns: porsiyon fiyatları sütun sütun. shelf: yana kayan raf. */
  items: 'list' | 'columns' | 'shelf';
  /** bar: üstte kayan kategoriler. rail: solda sabit. menu: açılır liste. none: akış kendisi gezdirir. */
  nav: 'bar' | 'rail' | 'menu' | 'none';
  /** Kategori düğmesinde görsel veya baş harf. */
  navPictures?: boolean;
  /** Listede yalnız öne çıkanların görseli görünür; kalanı ayrıntıdadır. */
  featuredPicturesOnly?: boolean;
  font: GuestFontId;
  dark?: boolean;
  /** band 'accent' ise başlık işletme rengini alır. */
  colors: { bg: string; surface: string; ink: string; muted: string; line: string; accent: string; band?: string };
}

export const THEMES: Record<GuestThemeId, GuestTheme> = {
  plain: { flow: 'scroll', items: 'list', nav: 'bar', font: 'figtree', colors: { bg: '#ffffff', surface: '#f4f5f6', ink: '#16181d', muted: '#5a616d', line: '#e4e6ea', accent: '#0b6e4f' } },
  roast: { flow: 'scroll', items: 'list', nav: 'bar', font: 'schibsted', colors: { bg: '#dde2dc', surface: '#e9ede8', ink: '#1a211e', muted: '#48524d', line: '#1a211e', accent: '#e4572e' } },
  meyhane: { flow: 'scroll', items: 'list', nav: 'bar', font: 'brygada', dark: true, colors: { bg: '#13213a', surface: '#1b2c4b', ink: '#f2efe4', muted: '#b4bfd0', line: '#3a4d70', accent: '#f2c14e' } },
  grill: { flow: 'scroll', items: 'columns', nav: 'bar', font: 'sofia', dark: true, colors: { bg: '#211c1a', surface: '#2e2724', ink: '#f7ede5', muted: '#c4b3a8', line: '#4d413b', accent: '#dd8449', band: 'accent' } },
  fish: { flow: 'scroll', items: 'list', nav: 'bar', font: 'playpen', dark: true, colors: { bg: '#23393b', surface: '#2c4547', ink: '#f2f6f0', muted: '#c3d2cd', line: '#8fa8a5', accent: '#ffe08a', band: '#2f8f94' } },
  brunch: { flow: 'scroll', items: 'list', nav: 'bar', navPictures: true, font: 'baloo', colors: { bg: '#ffffff', surface: '#fff3c9', ink: '#2a2822', muted: '#625d50', line: '#ecdfae', accent: '#d2331f', band: '#ffc933' } },
  patisserie: { flow: 'scroll', items: 'shelf', nav: 'bar', font: 'sansita', colors: { bg: '#d9efe1', surface: '#ffffff', ink: '#3a0f1e', muted: '#6a4a55', line: '#9ccab0', accent: '#b3133f' } },
  burger: { flow: 'scroll', items: 'list', nav: 'rail', navPictures: true, font: 'phudu', colors: { bg: '#ffffff', surface: '#ffd02e', ink: '#141414', muted: '#565656', line: '#e3e3e3', accent: '#d61f13' } },
  trattoria: { flow: 'accordion', items: 'list', nav: 'none', font: 'bodoni', colors: { bg: '#f7d6d0', surface: '#fbe6e2', ink: '#11392a', muted: '#40574b', line: '#11392a', accent: '#bf2418' } },
  tasting: { flow: 'scroll', items: 'list', nav: 'menu', featuredPicturesOnly: true, font: 'cormorant', colors: { bg: '#efefec', surface: '#e4e4e0', ink: '#232021', muted: '#5f5b5b', line: '#c9c8c3', accent: '#6d2a4b' } },
  aperitivo: { flow: 'scroll', items: 'list', nav: 'bar', font: 'jost', dark: true, colors: { bg: '#3c0b19', surface: '#521424', ink: '#ffe2dc', muted: '#dcb0ad', line: '#75303f', accent: '#ff7440' } },
  hotel: { flow: 'chapters', items: 'list', nav: 'none', font: 'garamond', colors: { bg: '#dfe5ea', surface: '#ffffff', ink: '#1c2632', muted: '#515d69', line: '#a68a4a', accent: '#1f3d63' } },
};

/** Yazı tipleri fonts/fonts.css içinde tanımlıdır; tarayıcı yalnız kullanılanı indirir. */
export const FONT_PAIRS: Record<GuestFontId, { display: string; body: string; price?: string; fallback: 'sans-serif' | 'serif' | 'cursive' }> = {
  figtree: { display: 'Figtree', body: 'Figtree', fallback: 'sans-serif' },
  schibsted: { display: 'Schibsted Grotesk', body: 'Schibsted Grotesk', price: 'Martian Mono', fallback: 'sans-serif' },
  brygada: { display: 'Brygada 1918', body: 'Rosario', fallback: 'serif' },
  sofia: { display: 'Sofia Sans Extra Condensed', body: 'Sofia Sans', price: 'Sofia Sans Extra Condensed', fallback: 'sans-serif' },
  playpen: { display: 'Playpen Sans', body: 'Playpen Sans', fallback: 'cursive' },
  baloo: { display: 'Baloo 2', body: 'Nunito Sans', price: 'Baloo 2', fallback: 'sans-serif' },
  sansita: { display: 'Sansita Swashed', body: 'Mulish', fallback: 'cursive' },
  phudu: { display: 'Phudu', body: 'Onest', price: 'Phudu', fallback: 'sans-serif' },
  bodoni: { display: 'Bodoni Moda', body: 'Instrument Sans', fallback: 'serif' },
  cormorant: { display: 'Cormorant', body: 'Hanken Grotesk', fallback: 'serif' },
  jost: { display: 'Jost', body: 'Jost', fallback: 'sans-serif' },
  garamond: { display: 'EB Garamond', body: 'EB Garamond', fallback: 'serif' },
};
/** Bodoni Moda yalnız eğik kesimiyle kullanılır. */
export const ITALIC = new Set(['Bodoni Moda']);

export interface Palette { bg: string; surface: string; ink: string; muted: string; line: string; accent: string; onAccent: string; accentText: string; band: string; onBand: string }
export function paletteOf(theme: GuestTheme, color: string | null): Palette {
  const c = theme.colors;
  const accent = color ?? c.accent;
  const band = c.band === 'accent' ? accent : (c.band ?? c.bg);
  return { bg: c.bg, surface: c.surface, ink: c.ink, muted: c.muted, line: c.line, accent, onAccent: onColor(accent), accentText: readable(readable(accent, c.bg), c.surface), band, onBand: readable(c.ink, band) === c.ink ? c.ink : onColor(band) };
}
