/** `@napi-rs/canvas` yerine tarayıcının kendi tuvali. */
import { refuse } from '../not-here.ts';
import { Buffer } from './buffer.ts';
import { farUrl } from './fs.ts';

export function createCanvas(width: number, height: number) {
  const c = new OffscreenCanvas(width, height);
  return Object.assign(c, {
    encode: async (kind: 'png' | 'webp' | 'jpeg', quality = 90) => Buffer.from(await (await c.convertToBlob({ type: `image/${kind}`, quality: quality / 100 })).arrayBuffer()),
  });
}
export const loadImage = (data: Uint8Array): Promise<ImageBitmap> => createImageBitmap(new Blob([new Uint8Array(data)]));

const wanted: { path: string; family: string }[] = [];
let ready: Promise<unknown> | null = null;
export const GlobalFonts = {
  registerFromPath: (path: string, family: string) => {
    wanted.push({ path, family });
    ready = null;
    return true;
  },
};
/** Fişin yazı tipleri ilk fiş çizilirken iner. */
export function fontsReady(): Promise<unknown> {
  ready ??= Promise.all(wanted.map(async ({ path, family }) => {
    const f = new FontFace(family, `url(${farUrl(path)})`, { weight: '100 900' });
    (globalThis as unknown as { fonts: { add: (f: FontFace) => void } }).fonts.add(f);
    await f.load();
  })).catch((e) => {
    ready = null;
    throw e;
  });
  return ready;
}
export class PDFDocument {
  constructor() {
    refuse();
  }
}
