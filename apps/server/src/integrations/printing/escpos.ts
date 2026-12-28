import type { PrintDocument } from '@ubipos/contracts';

const ESC = 0x1b;
const GS = 0x1d;
const bytes = (...b: number[]) => Buffer.from(b);
export const INIT = bytes(ESC, 0x40);
export const DRAWER = bytes(ESC, 0x70, 0x00, 0x32, 0x32);
export const CUT = Buffer.concat([bytes(ESC, 0x64, 0x04), bytes(GS, 0x56, 0x01)]);
export const FEED = bytes(ESC, 0x64, 0x05);
export const BUZZ = bytes(ESC, 0x42, 0x03, 0x02);
/** DLE EOT n: anlık durum sorgusu. */
export const STATUS = (n: 1 | 2 | 3 | 4) => bytes(0x10, 0x04, n);

/** GS v 0, küçük tamponlu yazıcılar için bantlar hâlinde. */
export function rasterBands(bmp: { bytesPerRow: number; rows: number; data: Buffer }, band = 96): Buffer {
  const out: Buffer[] = [];
  for (let y = 0; y < bmp.rows; y += band) {
    const h = Math.min(band, bmp.rows - y);
    out.push(bytes(GS, 0x76, 0x30, 0x00, bmp.bytesPerRow & 0xff, bmp.bytesPerRow >> 8, h & 0xff, h >> 8), bmp.data.subarray(y * bmp.bytesPerRow, (y + h) * bmp.bytesPerRow));
  }
  return Buffer.concat(out);
}

const CP857: Record<string, number> = Object.fromEntries(
  [...'ÇüéâäàåçêëèïîıÄÅÉæÆôöòûùİÖÜø£ØŞşáíóúñÑĞğ'].map((c, i) => [c, 0x80 + i] as const).concat([['½', 0xab], ['¼', 0xac], ['ß', 0xe1], ['×', 0xe8], ['·', 0xfa], ['°', 0xf8]]),
);
const tables = new Map<string, Map<string, number>>();
function table(codePage: string): Map<string, number> {
  let t = tables.get(codePage);
  if (!t) {
    t = new Map();
    if (codePage === 'cp857') for (const [c, b] of Object.entries(CP857)) t.set(c, b);
    else {
      const dec = new TextDecoder(codePage);
      for (let b = 0x80; b < 0x100; b++) t.set(dec.decode(Uint8Array.of(b)), b);
    }
    tables.set(codePage, t);
  }
  return t;
}
export function encodeText(s: string, codePage: string): Buffer {
  const t = table(codePage);
  const fixed = s.replaceAll('₺', 'TL ').replaceAll('−', '-').replaceAll('→', '>').replace(/[\u00a0\u202f]/g, ' ');
  return Buffer.from([...fixed].map((c) => {
    const code = c.codePointAt(0) as number;
    if (code < 0x80) return code;
    return t.get(c) ?? c.normalize('NFD').codePointAt(0)! & 0x7f;
  }));
}

/** Yavaş seri/Bluetooth bağlantıları için metin kipi. */
export function textMode(doc: PrintDocument, widthDots: number, codePage: string, codePageId: number): Buffer {
  const cols = Math.floor(widthDots / 12);
  const out: Buffer[] = [bytes(0x1c, 0x2e), bytes(ESC, 0x74, codePageId)];
  const put = (s: string, o: { big?: boolean; bold?: boolean; align?: number; invert?: boolean } = {}) => {
    out.push(bytes(ESC, 0x61, o.align ?? 0), bytes(ESC, 0x45, o.bold ? 1 : 0), bytes(GS, 0x21, o.big ? 0x11 : 0), bytes(GS, 0x42, o.invert ? 1 : 0), encodeText(s, codePage), bytes(0x0a));
  };
  const fold = (s: string, w: number): string[] => {
    const rows: string[] = [];
    let line = '';
    for (const word of s.split(/\s+/)) {
      if (line && line.length + 1 + word.length > w) {
        rows.push(line);
        line = word;
      } else line = line ? `${line} ${word}` : word;
      while (line.length > w) {
        rows.push(line.slice(0, w));
        line = line.slice(w);
      }
    }
    rows.push(line);
    return rows;
  };
  const pair = (l: string, r: string, bold?: boolean) => {
    const rows = fold(l, cols - r.length - 1);
    rows.forEach((x, i) => put(i === 0 ? x.padEnd(cols - r.length) + r : x, { bold: !!bold }));
  };
  for (const b of doc.blocks) {
    if (b.t === 'text') {
      const big = b.size === 'xl' || b.size === 'lg';
      for (const para of b.v.split('\n')) for (const row of fold(para, big ? cols >> 1 : cols)) put(row, { big, bold: !!b.bold, align: b.align === 'center' ? 1 : b.align === 'right' ? 2 : 0 });
    } else if (b.t === 'row') pair(b.l, b.r, b.bold);
    else if (b.t === 'item') pair(`${b.qty.padEnd(3)} ${b.name}`, b.price ?? '', b.bold ?? b.size === 'lg');
    else if (b.t === 'sub') for (const row of fold(b.v, cols - 4)) put(`    ${row}`, { bold: !!b.bold });
    else if (b.t === 'rule') put((b.style === 'double' ? '=' : '-').repeat(cols));
    else if (b.t === 'gap') put('');
    else if (b.t === 'banner') put(` ${b.v} `, { big: true, bold: true, align: 1, invert: true });
    else if (b.t === 'qr') {
      const d = Buffer.from(b.v, 'utf8');
      const n = d.length + 3;
      out.push(bytes(ESC, 0x61, 1), bytes(GS, 0x28, 0x6b, 3, 0, 0x31, 0x43, 5), bytes(GS, 0x28, 0x6b, 3, 0, 0x31, 0x45, 0x31),
        bytes(GS, 0x28, 0x6b, n & 0xff, n >> 8, 0x31, 0x50, 0x30), d, bytes(GS, 0x28, 0x6b, 3, 0, 0x31, 0x51, 0x30), bytes(0x0a));
      if (b.caption) put(b.caption, { align: 1 });
    }
  }
  return Buffer.concat(out);
}
