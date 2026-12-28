import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { newId } from '@qr/core';
import { createCanvas, loadImage } from '@napi-rs/canvas';
import { eq } from 'drizzle-orm';
import type { App, Ctx } from '../../kernel/app.ts';
import { AppError } from '../../kernel/errors.ts';
import { files } from './schema.ts';

const dirOf = (app: App) => join(app.config.dataDir, 'files');
export function readStoredFile(app: App, id: string): Buffer | null {
  if (!/^[\w-]{1,64}$/.test(id)) return null;
  try {
    return readFileSync(join(dirOf(app), id));
  } catch {
    return null;
  }
}
export const fileInfo = (app: App, id: string) => app.db.select().from(files).where(eq(files.id, id)).get();

/** Yüklenen görsel yeniden çizilir: boyut küçülür, içine gömülü veri (konum, betik) temizlenir. */
export async function storeImage(ctx: Ctx, name: string, data: Buffer, maxSide = 1200): Promise<string> {
  const img = await loadImage(data).catch(() => null);
  if (!img || !img.width || !img.height) throw new AppError('BAD_IMAGE', 400);
  if (img.width * img.height > 60_000_000) throw new AppError('IMAGE_TOO_LARGE', 400);
  const k = Math.min(1, maxSide / Math.max(img.width, img.height));
  const c = createCanvas(Math.max(1, Math.round(img.width * k)), Math.max(1, Math.round(img.height * k)));
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  const out = await c.encode('webp', 82);
  return storeRaw(ctx, name, 'image/webp', out);
}
export function storeRaw(ctx: Ctx, name: string, mime: string, data: Buffer): string {
  const id = newId();
  mkdirSync(dirOf(ctx.app), { recursive: true });
  writeFileSync(join(dirOf(ctx.app), id), data);
  ctx.db.insert(files).values({ id, mime, size: data.length, name: name.slice(0, 120), createdAt: ctx.now }).run();
  return id;
}
