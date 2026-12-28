import { deflateSync, gzipSync as gzip } from 'fflate';
import { refuse } from '../not-here.ts';
import { Buffer } from './buffer.ts';

const bytes = (d: string | Uint8Array) => new Uint8Array(typeof d === 'string' ? Buffer.from(d) : d);
export const gzipSync = (d: string | Uint8Array): Buffer => Buffer.from(gzip(bytes(d)));
export const deflateRawSync = (d: string | Uint8Array): Buffer => Buffer.from(deflateSync(bytes(d)));
/** Sekme sıkıştırılmış yanıt istemez; hazır önbellek boş kalır. */
export const brotliCompressSync = (): Buffer => Buffer.alloc(0);
const TABLE = Uint32Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
export function crc32(d: string | Uint8Array, start = 0): number {
  let c = ~start >>> 0;
  for (const x of bytes(d)) c = (TABLE[(c ^ x) & 255] as number) ^ (c >>> 8);
  return ~c >>> 0;
}
export const constants = new Proxy({}, { get: () => 0 }) as Record<string, number>;
export const createGunzip = refuse;
export const createGzip = refuse;
