import { join } from 'node:path';
import { type CellEnv, cellText, columnTitle, isNumber, type ReportColumn, type ReportTable, type ReportView, rowName } from '@ubipos/contracts';
import { GlobalFonts, PDFDocument } from '@napi-rs/canvas';

type Pen = ReturnType<PDFDocument['beginPage']> & { fontVariantLigatures?: string };
const FONT = 'Rapor';
let ready = false;
const PAGE = { portrait: [595, 842], landscape: [842, 595] } as const;
const M = 36;
const GAP = 10;
const INK = '#1c2430';
const MUTED = '#5b6472';
const LINE = '#d5dae2';
/** Bir tablodan PDF'e giren en çok satır; tamamı Excel dosyasındadır. */
const MAX_ROWS = 3000;

export interface PdfHead { venue: string; title: string; period: string; notes: string[]; tableTitle: (key: string) => string; tileTitle: (key: string) => string }

/** Raporu A4'e döker. Sığmayan sütunlar yatay sayfaya, o da yetmezse ilk sütunu yinelenen ek bölümlere geçer; sayı hiç kısaltılmaz. */
export function pdf(v: ReportView, e: CellEnv, head: PdfHead, resourceDir: string): Buffer {
  if (!ready) GlobalFonts.registerFromPath(join(resourceDir, 'assets/fonts/Commissioner.ttf'), FONT);
  ready = true;
  const doc = new PDFDocument({ title: `${head.title} – ${head.venue}`, creator: 'ubiPos' });
  const pages: ((c: Pen) => void)[][] = [];
  // Sayfa sayısı baştan bilinsin diye önce ölçülüp dizilir, sonra çizilir.
  const ruler = new PDFDocument().beginPage(10, 10);
  const font = (c: Pen, size: number, weight = 400) => {
    // Türkçe "i" ve bitişik harfler yazı tipinde ayrı biçimlere döner; o biçimlerin PDF'te metin karşılığı olmaz ve belge içinde aranamaz.
    c.lang = 'en';
    c.fontVariantLigatures = 'none';
    c.font = `${weight} ${size}px ${FONT}`;
  };
  const measure = (s: string, size: number, weight = 400) => {
    font(ruler, size, weight);
    return ruler.measureText(s).width;
  };
  const fit = (s: string, width: number, size: number, weight = 400): string => {
    if (measure(s, size, weight) <= width) return s;
    let [lo, hi] = [0, s.length];
    while (lo < hi) {
      const mid = Math.ceil((lo + hi) / 2);
      if (measure(`${s.slice(0, mid).trimEnd()}…`, size, weight) <= width) lo = mid;
      else hi = mid - 1;
    }
    return `${s.slice(0, lo).trimEnd()}…`;
  };

  interface Laid { table: ReportTable; columns: ReportColumn[]; index: number[]; cells: string[][]; total: string[] | null; heads: string[]; widths: number[]; more: number; again: boolean }
  const lay = (table: ReportTable, width: number, size: number): Laid[] | null => {
    const rows = table.rows.slice(0, MAX_ROWS);
    const cells = rows.map((r) => table.columns.map((c, i) => (i ? cellText(c.kind, r[i] ?? null, e) : rowName(c, r[0] ?? null, e))));
    const total = table.total ? table.total.map((x, i) => (i === 0 ? e.t('reports:total') : x === null ? '' : cellText((table.columns[i] as ReportColumn).kind, x, e))) : null;
    const heads = table.columns.map((c) => columnTitle(c, e));
    const natural = table.columns.map((c, i) => {
      const w = Math.max(...heads[i]!.split(' ').map((p) => measure(p, size, 600)), ...cells.map((r) => measure(r[i] as string, size)), total ? measure(total[i] as string, size, 600) : 0);
      return isNumber(c.kind) ? w : Math.min(w, i ? 130 : 200);
    });
    const need = (list: number[]) => list.reduce((a, i) => a + (natural[i] as number) + GAP, -GAP);
    const part = (index: number[], again: boolean): Laid => {
      // Artan yer ilk sütuna kalır; tablo sayfaya yaslanır.
      const widths = index.map((i) => natural[i] as number);
      const spare = width - need(index);
      return { table, columns: index.map((i) => table.columns[i] as ReportColumn), index, cells, total, heads, widths: widths.map((w, i) => (i ? w + (spare > 0 ? (spare * 0.6) / Math.max(1, widths.length - 1) : 0) : w + (spare > 0 ? (widths.length > 1 ? spare * 0.4 : spare) : 0))), more: table.rows.length - rows.length + (table.more ?? 0), again };
    };
    const all = table.columns.map((_, i) => i);
    if (need(all) <= width) return [part(all, false)];
    if (size > 7) return null;
    const parts: number[][] = [];
    for (const i of all.slice(1)) {
      const last = parts.at(-1);
      if (last && need([...last, i]) <= width) last.push(i);
      else parts.push([0, i]);
    }
    return parts.map((p, i) => part(p, i > 0));
  };

  const shown = v.tables.filter((t) => t.rows.length);
  const portrait = shown.map((t) => lay(t, PAGE.portrait[0] - 2 * M, 8.5));
  const flat = portrait.every((x) => x);
  const [W, H] = flat ? PAGE.portrait : PAGE.landscape;
  const inner = W - 2 * M;
  let size = 8.5;
  const blocks = flat ? (portrait as Laid[][]).flat() : shown.flatMap((t) => {
    for (const s of [8.5, 7.5, 7]) {
      const x = lay(t, inner, s);
      if (x) {
        size = Math.min(size, s);
        return x;
      }
    }
    return [];
  });
  // Bütün tablolar aynı punto ile yazılır; en geniş tablo puntoyu belirler.
  const laid = !flat && size < 8.5 ? shown.flatMap((t) => lay(t, inner, size) ?? []) : blocks;
  const rowH = size + 7;

  let page: ((c: Pen) => void)[] = [];
  let y = 0;
  const open = () => {
    page = [];
    pages.push(page);
    y = M;
  };
  const put = (s: string, x: number, at: number, o: { size?: number; weight?: number; color?: string; right?: boolean } = {}) => {
    page.push((c) => {
      font(c, o.size ?? size, o.weight ?? 400);
      c.fillStyle = o.color ?? INK;
      c.textAlign = o.right ? 'right' : 'left';
      c.fillText(s, x, at);
    });
  };
  const rule = (at: number, color = LINE) => {
    page.push((c) => {
      c.fillStyle = color;
      c.fillRect(M, at, inner, 0.6);
    });
  };
  open();
  put(fit(head.venue, inner, 10, 600), M, y + 9, { size: 10, weight: 600, color: MUTED });
  put(head.title, M, y + 31, { size: 19, weight: 700 });
  put(head.period, M, y + 47, { size: 10, color: MUTED });
  y += 60;
  for (const n of head.notes) {
    put(fit(n, inner, 8.5), M, y + 4, { size: 8.5, color: MUTED });
    y += 13;
  }
  if (v.tiles.length) {
    const w = inner / v.tiles.length;
    v.tiles.forEach((t, i) => {
      put(fit(head.tileTitle(t.key), w - 8, 8.5), M + i * w, y + 12, { size: 8.5, color: MUTED });
      put(fit(cellText(t.kind, t.value, e), w - 8, 13, 700), M + i * w, y + 29, { size: 13, weight: 700 });
    });
    y += 42;
  }
  const header = (b: Laid) => {
    const lines = b.columns.map((c, i) => {
      // Başlık en çok iki satıra bölünür.
      const out: string[] = [''];
      for (const word of (b.heads[b.index[i] as number] as string).split(' ')) {
        const next = `${out.at(-1)} ${word}`.trim();
        if (measure(next, size, 600) <= (b.widths[i] as number) || !out.at(-1)) out[out.length - 1] = next;
        else out.push(word);
      }
      return { out, right: isNumber(c.kind) && i > 0 };
    });
    const rows = Math.max(...lines.map((l) => l.out.length));
    const h = rows * (size + 2) + 6;
    const y0 = y;
    page.push((c) => {
      c.fillStyle = '#eef1f5';
      c.fillRect(M, y0, inner, h);
    });
    let x = M;
    lines.forEach((l, i) => {
      const w = b.widths[i] as number;
      l.out.forEach((s, k) => put(s, l.right ? x + w : x + (i ? 0 : 3), y0 + h - 5 - (l.out.length - 1 - k) * (size + 2), { weight: 600, ...(l.right ? { right: true } : {}) }));
      x += w + GAP;
    });
    y += h;
  };
  const line = (b: Laid, row: string[], weight: number) => {
    let x = M;
    b.columns.forEach((c, i) => {
      const w = b.widths[i] as number;
      const s = row[b.index[i] as number] as string;
      const right = isNumber(c.kind) && i > 0;
      if (s) put(right ? s : fit(s, w - (i ? 0 : 3), size, weight), right ? x + w : x + (i ? 0 : 3), y + rowH - 5, { weight, ...(right ? { right } : {}) });
      x += w + GAP;
    });
    y += rowH;
  };
  const bottom = H - M - 14;
  for (const b of laid) {
    // Başlık, tablo başı ve ilk iki satır aynı sayfada kalır.
    if (y + 34 + rowH * 4 > bottom) open();
    else y += 14;
    put(head.tableTitle(b.table.key), M, y + 10, { size: 11.5, weight: 700 });
    y += 18;
    header(b);
    for (const r of b.cells) {
      if (y + rowH > bottom) {
        open();
        header(b);
      }
      line(b, r, 400);
      rule(y - 0.3);
    }
    if (b.total) {
      if (y + rowH > bottom) {
        open();
        header(b);
      }
      rule(y - 0.3, '#8a94a3');
      line(b, b.total, 600);
    }
    if (b.more && !b.again) {
      if (y + rowH > bottom) open();
      put(e.t('reports:file.more', { count: b.more }), M + 3, y + rowH - 4, { color: MUTED });
      y += rowH;
    }
  }
  if (!laid.length) put(e.t('reports:empty.title'), M, y + 16, { size: 10, color: MUTED });
  pages.forEach((ops, i) => {
    const c = doc.beginPage(W, H);
    c.textBaseline = 'alphabetic';
    for (const op of ops) op(c);
    font(c, 8);
    c.fillStyle = MUTED;
    c.textAlign = 'right';
    c.fillText(e.t('reports:file.page', { n: i + 1, total: pages.length }), W - M, H - M + 6);
    c.textAlign = 'left';
    c.fillText(`${head.title} · ${head.period}`, M, H - M + 6);
    doc.endPage();
  });
  return doc.close();
}
