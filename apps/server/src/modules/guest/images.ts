import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createCanvas, loadImage } from '@napi-rs/canvas';
import type { App } from '../../kernel/app.ts';
import { fileInfo, readStoredFile } from '../system/files.ts';

/** Listede küçük, ayrıntıda büyük görsel iner; ara boyut istenemez ki disk doldurulmasın. */
export const IMAGE_WIDTHS = [200, 480, 900] as const;
const running = new Map<string, Promise<Buffer | null>>();

export async function scaledImage(app: App, id: string, width: number): Promise<{ data: Buffer; mime: string } | null> {
  const w = IMAGE_WIDTHS.find((x) => x >= width) ?? IMAGE_WIDTHS[IMAGE_WIDTHS.length - 1] as number;
  const info = fileInfo(app, id);
  if (!info) return null;
  const dir = join(app.config.dataDir, 'cache', 'menu');
  const file = join(dir, `${id}-${w}`);
  if (existsSync(file)) return { data: await readFile(file), mime: 'image/webp' };
  let job = running.get(file);
  if (!job) {
    job = shrink(app, id, w, dir, file).finally(() => running.delete(file));
    running.set(file, job);
  }
  const data = await job;
  return data ? { data, mime: 'image/webp' } : null;
}
async function shrink(app: App, id: string, width: number, dir: string, file: string): Promise<Buffer | null> {
  const raw = readStoredFile(app, id);
  if (!raw) return null;
  const img = await loadImage(raw);
  const k = Math.min(1, width / img.width);
  const c = createCanvas(Math.max(1, Math.round(img.width * k)), Math.max(1, Math.round(img.height * k)));
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  const out = await c.encode('webp', 78);
  await mkdir(dir, { recursive: true });
  await writeFile(file, out);
  return out;
}
