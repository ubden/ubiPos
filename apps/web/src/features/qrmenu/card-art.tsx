import type { QrCardView } from '@ubipos/contracts';
import type { ReactNode } from 'react';
import { FONT_PAIRS, ITALIC, type Palette } from '../../../../menu/src/themes.ts';
import { fileUrl } from '../../lib/api.ts';

export const CARD_DESIGNS = ['plain', 'band', 'full', 'number'] as const;
export type CardDesign = (typeof CARD_DESIGNS)[number];
/** Ölçüler milimetredir. sheet: A4 sayfada yan yana; card: kâğıdın kendisi kart boyundadır. */
export const CARD_SIZES = {
  small: { w: 60, h: 86, cols: 3, rows: 3 }, medium: { w: 92, h: 132, cols: 2, rows: 2 }, a6: { w: 105, h: 148, cols: 1, rows: 1 },
} as const;
export type CardSize = keyof typeof CARD_SIZES;

type Shape =
  | { k: 'rect'; x: number; y: number; w: number; h: number; fill: string; r?: number }
  | { k: 'text'; x: number; y: number; size: number; max: number; text: string; fill: string; font: 'display' | 'body'; weight: number; align: 'start' | 'middle' }
  | { k: 'qr'; x: number; y: number; w: number }
  | { k: 'image'; x: number; y: number; w: number; h: number; id: string };

export interface CardData { card: Pick<QrCardView, 'name' | 'size' | 'path'>; venue: string; logo: string | null; hint: string; tableLabel: string; palette: Palette; font: keyof typeof FONT_PAIRS }

/** Kart tek yerde çizilir; ekran, baskı ve PNG aynı şekilleri kullanır. Karekod hep beyaz üstüne siyahtır. */
function shapes(design: CardDesign, w: number, h: number, d: CardData): Shape[] {
  const p = d.palette;
  const u = w / 60;
  const text = (x: number, y: number, size: number, max: number, value: string, fill: string, font: 'display' | 'body' = 'display', align: 'start' | 'middle' = 'middle', weight = 700): Shape => ({ k: 'text', x, y, size: size * u, max, text: value, fill, font, weight, align });
  const logo = (cx: number, y: number, s: number): Shape[] => (d.logo ? [{ k: 'image', x: cx - s / 2, y, w: s, h: s, id: d.logo }] : []);
  const mid = w / 2;
  if (design === 'band') {
    const top = h * 0.3;
    const q = w * 0.62;
    return [
      { k: 'rect', x: 0, y: 0, w, h, fill: '#ffffff' }, { k: 'rect', x: 0, y: 0, w, h: top, fill: p.accent }, ...logo(mid, 4 * u, 9 * u),
      text(mid, d.logo ? 18.5 * u : 14 * u, 6, w - 8 * u, d.venue, p.onAccent), { k: 'qr', x: mid - q / 2, y: top + 3 * u, w: q },
      text(mid, h - 10.5 * u, 7.5, w - 8 * u, d.tableLabel, '#141414'), text(mid, h - 4.5 * u, 3, w - 6 * u, d.hint, '#4a4a4a', 'body', 'middle', 500),
    ];
  }
  if (design === 'full') {
    const q = w * 0.66;
    const on = p.onAccent;
    return [
      { k: 'rect', x: 0, y: 0, w, h, fill: p.accent }, ...logo(mid, 4 * u, 8 * u), text(mid, d.logo ? 17.5 * u : 12 * u, 5.6, w - 8 * u, d.venue, on),
      { k: 'rect', x: mid - q / 2, y: 21 * u, w: q, h: q, fill: '#ffffff', r: 2 * u }, { k: 'qr', x: mid - q / 2, y: 21 * u, w: q },
      text(mid, h - 12.5 * u, 8.5, w - 8 * u, d.tableLabel, on), text(mid, h - 5.5 * u, 3, w - 6 * u, d.hint, on, 'body', 'middle', 500),
    ];
  }
  if (design === 'number') {
    const q = w * 0.56;
    return [
      { k: 'rect', x: 0, y: 0, w, h, fill: p.bg }, text(5 * u, 25 * u, 26, w - 10 * u, d.card.name, p.accentText, 'display', 'start', 800),
      text(5 * u, 33 * u, 4.6, w - 10 * u, d.venue, p.ink, 'display', 'start'), text(5 * u, 38.5 * u, 2.9, w - 10 * u, d.hint, p.muted, 'body', 'start', 500),
      { k: 'rect', x: 5 * u, y: h - q - 5 * u, w: q, h: q, fill: '#ffffff' }, { k: 'qr', x: 5 * u, y: h - q - 5 * u, w: q },
      ...(d.logo ? [{ k: 'image', x: w - 17 * u, y: h - 17 * u, w: 12 * u, h: 12 * u, id: d.logo } satisfies Shape] : []),
    ];
  }
  const q = w * 0.7;
  return [
    { k: 'rect', x: 0, y: 0, w, h, fill: '#ffffff' }, ...logo(mid, 4 * u, 9 * u), text(mid, d.logo ? 19 * u : 13 * u, 5.4, w - 8 * u, d.venue, '#141414'),
    { k: 'qr', x: mid - q / 2, y: 20.5 * u, w: q }, text(mid, h - 13 * u, 8.5, w - 8 * u, d.tableLabel, '#141414'), text(mid, h - 6 * u, 3, w - 6 * u, d.hint, '#4a4a4a', 'body', 'middle', 500),
  ];
}
const family = (d: CardData, which: 'display' | 'body') => {
  const f = FONT_PAIRS[d.font];
  return { name: f[which], css: `'${f[which]}', ${f.fallback}`, italic: ITALIC.has(f[which]) };
};
/** Uzun masa veya işletme adı karta sığana kadar küçülür. */
let meter: CanvasRenderingContext2D | null = null;
function fit(s: Extract<Shape, { k: 'text' }>, d: CardData): number {
  meter ??= document.createElement('canvas').getContext('2d');
  if (!meter) return s.size;
  const f = family(d, s.font);
  meter.font = `${f.italic ? 'italic ' : ''}${s.weight} 100px ${f.css}`;
  const wide = (meter.measureText(s.text).width / 100) * s.size;
  return wide > s.max ? (s.size * s.max) / wide : s.size;
}
/** Karekodun çevresinde okunması için 4 karelik boşluk kalır. */
const QUIET = 4;

export function CardArt({ design, w, h, d, className }: { design: CardDesign; w: number; h: number; d: CardData; className?: string }) {
  const draw = (s: Shape, i: number): ReactNode => {
    if (s.k === 'rect') return <rect key={i} x={s.x} y={s.y} width={s.w} height={s.h} rx={s.r} fill={s.fill} />;
    if (s.k === 'image') return <image key={i} href={fileUrl(s.id)} x={s.x} y={s.y} width={s.w} height={s.h} preserveAspectRatio="xMidYMid meet" />;
    if (s.k === 'qr') return <path key={i} d={d.card.path} fill="#000000" shapeRendering="crispEdges" transform={`translate(${s.x} ${s.y}) scale(${s.w / (d.card.size + QUIET * 2)}) translate(${QUIET} ${QUIET})`} />;
    const f = family(d, s.font);
    return <text key={i} x={s.x} y={s.y} textAnchor={s.align} fill={s.fill} fontSize={fit(s, d)} fontWeight={s.weight} fontFamily={f.css} fontStyle={f.italic ? 'italic' : undefined}>{s.text}</text>;
  };
  return <svg viewBox={`0 0 ${w} ${h}`} role="img" aria-label={`${d.venue}, ${d.tableLabel}`} className={className}>{shapes(design, w, h, d).map(draw)}</svg>;
}

const loadImage = (id: string) => new Promise<HTMLImageElement>((done, fail) => {
  const img = new Image();
  img.onload = () => done(img);
  img.onerror = fail;
  img.src = fileUrl(id);
});
export const loadCardFonts = (d: CardData) => Promise.all((['display', 'body'] as const).map((w) => {
  const f = family(d, w);
  return document.fonts.load(`${f.italic ? 'italic ' : ''}700 20px ${f.css}`, d.venue + d.hint);
}));
/** 300 nokta/inç PNG. */
export async function cardPng(design: CardDesign, w: number, h: number, d: CardData): Promise<Blob> {
  await loadCardFonts(d);
  const k = 300 / 25.4;
  const c = document.createElement('canvas');
  [c.width, c.height] = [Math.round(w * k), Math.round(h * k)];
  const g = c.getContext('2d') as CanvasRenderingContext2D;
  for (const s of shapes(design, w, h, d)) {
    g.setTransform(k, 0, 0, k, 0, 0);
    if (s.k === 'rect') {
      g.fillStyle = s.fill;
      g.beginPath();
      g.roundRect(s.x, s.y, s.w, s.h, s.r ?? 0);
      g.fill();
    } else if (s.k === 'image') {
      const img = await loadImage(s.id);
      const r = Math.min(s.w / img.naturalWidth, s.h / img.naturalHeight);
      const [iw, ih] = [img.naturalWidth * r, img.naturalHeight * r];
      g.drawImage(img, s.x + (s.w - iw) / 2, s.y + (s.h - ih) / 2, iw, ih);
    } else if (s.k === 'qr') {
      // Kareler tam piksele oturur; bulanık kenar okumayı zorlaştırır.
      const n = d.card.size + QUIET * 2;
      const px = Math.floor((s.w * k) / n);
      const off = (s.w * k - px * n) / 2;
      g.setTransform(px, 0, 0, px, Math.round(s.x * k + off) + QUIET * px, Math.round(s.y * k + off) + QUIET * px);
      g.fillStyle = '#000000';
      g.fill(new Path2D(d.card.path));
    } else {
      const f = family(d, s.font);
      g.fillStyle = s.fill;
      g.textAlign = s.align === 'middle' ? 'center' : 'left';
      g.font = `${f.italic ? 'italic ' : ''}${s.weight} ${fit(s, d)}px ${f.css}`;
      g.fillText(s.text, s.x, s.y);
    }
  }
  return new Promise((done, fail) => c.toBlob((b) => (b ? done(b) : fail(new Error('png'))), 'image/png'));
}
