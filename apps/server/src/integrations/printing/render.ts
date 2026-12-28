import { join } from 'node:path';
import type { PrintBlock, PrintDocument } from '@ubipos/contracts';
import { type Canvas, createCanvas, GlobalFonts, type Image, loadImage, type SKRSContext2D } from '@napi-rs/canvas';
import QRCode from 'qrcode';

const TEXT = 'QrReceipt';
const WIDE = 'QrReceiptNumbers';
let ready = false;
export function registerFonts(resourceDir: string): void {
  if (ready) return;
  GlobalFonts.registerFromPath(join(resourceDir, 'assets/fonts/Commissioner.ttf'), TEXT);
  GlobalFonts.registerFromPath(join(resourceDir, 'assets/fonts/Archivo.ttf'), WIDE);
  ready = true;
}

/** 80 mm (576 nokta) için ölçüler; 58 mm'de biraz küçülür. */
const SIZES = { sm: 20, md: 25, lg: 34, xl: 46, xxl: 60 } as const;
type Size = keyof typeof SIZES;

interface Pen {
  ctx: SKRSContext2D;
  width: number;
  draw: boolean;
  y: number;
  scale: number;
  /** Son ürün adının başladığı yer; seçenek ve not onun altına hizalanır. */
  indent?: number;
}
const font = (p: Pen, size: Size, bold?: boolean) => {
  const px = Math.round(SIZES[size] * p.scale);
  p.ctx.font = size === 'xxl' ? `800 ${px}px ${WIDE}` : `${bold ? 750 : 500} ${px}px ${TEXT}`;
  return px;
};

function wrap(ctx: SKRSContext2D, text: string, max: number): string[] {
  const out: string[] = [];
  for (const para of text.split('\n')) {
    let line = '';
    for (const word of para.split(/\s+/)) {
      const next = line ? `${line} ${word}` : word;
      if (ctx.measureText(next).width <= max) {
        line = next;
        continue;
      }
      if (line) out.push(line);
      line = word;
      // Kâğıda sığmayan tek kelime harflerinden bölünür.
      while (ctx.measureText(line).width > max && line.length > 1) {
        let n = line.length - 1;
        while (n > 1 && ctx.measureText(line.slice(0, n)).width > max) n--;
        out.push(line.slice(0, n));
        line = line.slice(n);
      }
    }
    out.push(line);
  }
  return out;
}

function lines(p: Pen, rows: string[], px: number, x: number, align: 'left' | 'center' | 'right' = 'left', right = p.width): void {
  const lh = Math.round(px * 1.28);
  for (const row of rows) {
    if (p.draw) {
      p.ctx.textAlign = align;
      p.ctx.fillText(row, align === 'left' ? x : align === 'right' ? right : p.width / 2, p.y + Math.round(px * 1.0));
      p.ctx.textAlign = 'left';
    }
    p.y += lh;
  }
}

function block(p: Pen, b: PrintBlock, assets: Map<PrintBlock, Image | boolean[][]>): void {
  const { ctx, width } = p;
  switch (b.t) {
    case 'text': {
      const px = font(p, b.size ?? 'md', b.bold);
      lines(p, wrap(ctx, b.v, width), px, 0, b.align);
      break;
    }
    case 'row': {
      const px = font(p, b.size ?? 'md', b.bold);
      const rw = ctx.measureText(b.r).width;
      const rows = wrap(ctx, b.l, Math.max(width - rw - 14, width * 0.3));
      const top = p.y;
      lines(p, rows, px, 0);
      if (p.draw) {
        ctx.textAlign = 'right';
        ctx.fillText(b.r, width, top + px);
        ctx.textAlign = 'left';
      }
      break;
    }
    case 'item': {
      const px = font(p, b.size ?? 'md', b.bold);
      const qw = Math.max(ctx.measureText('00').width, ctx.measureText(b.qty).width) + px * 0.5;
      const rw = b.price ? ctx.measureText(b.price).width + 14 : 0;
      const top = p.y;
      p.indent = qw;
      const rows = wrap(ctx, b.name, width - qw - rw);
      if (p.draw) {
        ctx.fillText(b.qty, 0, top + px);
        if (b.price) {
          ctx.textAlign = 'right';
          ctx.fillText(b.price, width, top + px);
          ctx.textAlign = 'left';
        }
        if (b.strike) rows.forEach((r, i) => ctx.fillRect(qw, top + px * 0.68 + i * Math.round(px * 1.28), ctx.measureText(r).width, 3));
      }
      lines(p, rows, px, qw);
      break;
    }
    case 'sub': {
      const px = font(p, b.size ?? 'md', b.bold);
      const indent = p.indent ?? px * 1.6;
      lines(p, wrap(ctx, b.v, width - indent), px, indent);
      break;
    }
    case 'rule': {
      p.y += 7;
      if (p.draw) {
        if (b.style === 'solid') ctx.fillRect(0, p.y, width, 2);
        else if (b.style === 'double') {
          ctx.fillRect(0, p.y - 2, width, 2);
          ctx.fillRect(0, p.y + 3, width, 2);
        } else for (let x = 0; x < width; x += 12) ctx.fillRect(x, p.y, 7, 2);
      }
      p.y += 9;
      break;
    }
    case 'gap':
      p.y += (b.n ?? 1) * 14;
      break;
    case 'banner': {
      const px = font(p, 'lg', true);
      const rows = wrap(ctx, b.v, width - 24);
      const h = rows.length * Math.round(px * 1.28) + 14;
      if (p.draw) {
        ctx.fillRect(0, p.y, width, h);
        ctx.fillStyle = '#fff';
      }
      const end = p.y + h + 8;
      p.y += 6;
      lines(p, rows, px, 0, 'center');
      ctx.fillStyle = '#000';
      p.y = end;
      break;
    }
    case 'qr': {
      const m = assets.get(b) as boolean[][] | undefined;
      if (!m) break;
      const cell = Math.max(2, Math.floor(Math.min(b.size ?? 240, width * 0.72) / m.length));
      const w = cell * m.length;
      const x0 = Math.round((width - w) / 2);
      p.y += 8;
      if (p.draw) m.forEach((row, y) => row.forEach((on, x) => on && ctx.fillRect(x0 + x * cell, p.y + y * cell, cell, cell)));
      p.y += w + 8;
      if (b.caption) lines(p, wrap(ctx, b.caption, width), font(p, 'sm'), 0, 'center');
      break;
    }
    case 'image': {
      const img = assets.get(b) as Image | undefined;
      if (!img) break;
      const w = Math.min(img.width, b.maxWidth ?? Math.round(width * 0.55));
      const h = Math.min(Math.round((img.height * w) / img.width), 260);
      const dw = Math.round((img.width * h) / img.height);
      if (p.draw) ctx.drawImage(img, Math.round((width - dw) / 2), p.y, dw, h);
      p.y += h + 10;
      break;
    }
  }
}

/** Belgeyi siyah-beyaz görüntü olarak çizer: her yazıcıda aynı harfler, kod sayfası sorunu olmadan. */
export async function renderCanvas(doc: PrintDocument, widthDots: number, file: (id: string) => Buffer | null): Promise<Canvas> {
  const assets = new Map<PrintBlock, Image | boolean[][]>();
  for (const b of doc.blocks) {
    if (b.t === 'image') {
      const data = file(b.fileId);
      if (data) assets.set(b, await loadImage(data));
    } else if (b.t === 'qr') {
      const { modules } = QRCode.create(b.v, { errorCorrectionLevel: 'M' });
      assets.set(b, Array.from({ length: modules.size }, (_, y) => Array.from({ length: modules.size }, (_, x) => modules.get(y, x) === 1)));
    }
  }
  const scale = widthDots >= 500 ? 1 : 0.88;
  const probe = createCanvas(widthDots, 8).getContext('2d');
  const measure: Pen = { ctx: probe, width: widthDots, draw: false, y: 0, scale };
  for (const b of doc.blocks) block(measure, b, assets);
  const canvas = createCanvas(widthDots, Math.max(Math.ceil(measure.y) + 4, 16));
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = '#000';
  const pen: Pen = { ctx, width: widthDots, draw: true, y: 0, scale };
  for (const b of doc.blocks) block(pen, b, assets);
  return canvas;
}

/** 1 bit/nokta, en soldaki nokta en yüksek bit, 1 = siyah. */
export function toBitmap(canvas: Canvas): { bytesPerRow: number; rows: number; data: Buffer } {
  const { width, height } = canvas;
  const px = canvas.getContext('2d').getImageData(0, 0, width, height).data;
  const bytesPerRow = Math.ceil(width / 8);
  const data = Buffer.alloc(bytesPerRow * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      const luma = (px[i] as number) * 0.299 + (px[i + 1] as number) * 0.587 + (px[i + 2] as number) * 0.114;
      if (luma < 150) data[y * bytesPerRow + (x >> 3)]! |= 0x80 >> (x & 7);
    }
  }
  return { bytesPerRow, rows: height, data };
}
