/** Programın kullandığı şifreleme işleri. Sertifika, imza ve bildirim anahtarı tarayıcı demosunda yoktur. */
import { gcm } from '@noble/ciphers/aes.js';
import { argon2idAsync } from '@noble/hashes/argon2.js';
import { hmac } from '@noble/hashes/hmac.js';
import { md5, sha1 } from '@noble/hashes/legacy.js';
import { sha256, sha384, sha512 } from '@noble/hashes/sha2.js';
import { refuse } from '../not-here.ts';
import { Buffer } from './buffer.ts';

const HASHES = { md5, sha1, sha256, sha384, sha512 } as const;
const pick = (name: string) => HASHES[name.toLowerCase().replace('-', '') as keyof typeof HASHES] ?? refuse();
const bytes = (d: string | Uint8Array, enc?: BufferEncoding): Uint8Array => new Uint8Array(typeof d === 'string' ? Buffer.from(d, enc) : d);
interface Digest { update: (d: string | Uint8Array, enc?: BufferEncoding) => Digest; digest: (enc?: BufferEncoding) => any }
const digest = (h: { update: (d: Uint8Array) => unknown; digest: () => Uint8Array }): Digest => {
  const self: Digest = {
    update: (d, enc) => {
      h.update(bytes(d, enc));
      return self;
    },
    digest: (enc) => (enc ? Buffer.from(h.digest()).toString(enc) : Buffer.from(h.digest())),
  };
  return self;
};
export const createHash = (name: string): Digest => digest(pick(name).create());
export const createHmac = (name: string, key: string | Uint8Array): Digest => digest(hmac.create(pick(name), bytes(key)));
export const randomBytes = (n: number): Buffer => Buffer.from(globalThis.crypto.getRandomValues(new Uint8Array(n)));
export const randomUUID = (): string => globalThis.crypto.randomUUID();
export function randomInt(a: number, b?: number): number {
  const [from, to] = b === undefined ? [0, a] : [a, b];
  const [x] = globalThis.crypto.getRandomValues(new Uint32Array(1)) as unknown as [number];
  return from + Math.floor((x / 2 ** 32) * (to - from));
}
export const timingSafeEqual = (a: Uint8Array, b: Uint8Array): boolean => a.length === b.length && a.reduce((n, x, i) => n | (x ^ (b[i] as number)), 0) === 0;

interface Argon { message: string; nonce: Uint8Array; parallelism: number; tagLength: number; memory: number; passes: number }
export function argon2(_name: string, p: Argon, done: (e: Error | null, tag?: Buffer) => void): void {
  argon2idAsync(bytes(p.message), new Uint8Array(p.nonce), { t: p.passes, m: p.memory, p: p.parallelism, dkLen: p.tagLength }).then((t) => done(null, Buffer.from(t)), done);
}
/** Kısa metinler tek parçada şifrelenir; `final` sonucu verir. */
export function createCipheriv(name: string, key: Uint8Array, iv: Uint8Array) {
  if (name !== 'aes-256-gcm') refuse();
  const parts: Uint8Array[] = [];
  let tag = Buffer.alloc(0);
  return {
    update: (d: string | Uint8Array, enc?: BufferEncoding) => {
      parts.push(bytes(d, enc));
      return Buffer.alloc(0);
    },
    final: () => {
      const out = Buffer.from(gcm(new Uint8Array(key), new Uint8Array(iv)).encrypt(new Uint8Array(Buffer.concat(parts))));
      tag = out.subarray(-16) as Buffer<ArrayBuffer>;
      return out.subarray(0, -16);
    },
    getAuthTag: () => tag,
  };
}
export function createDecipheriv(name: string, key: Uint8Array, iv: Uint8Array) {
  if (name !== 'aes-256-gcm') refuse();
  const parts: Uint8Array[] = [];
  let tag: Uint8Array = new Uint8Array();
  return {
    setAuthTag: (t: Uint8Array) => {
      tag = t;
    },
    update: (d: Uint8Array) => {
      parts.push(d);
      return Buffer.alloc(0);
    },
    final: () => Buffer.from(gcm(new Uint8Array(key), new Uint8Array(iv)).decrypt(new Uint8Array(Buffer.concat([...parts, tag])))),
  };
}
export const createECDH = refuse;
export const createPrivateKey = refuse;
export const createPublicKey = refuse;
export const generateKeyPairSync = refuse;
export const hkdfSync = refuse;
export const sign = refuse;
export class X509Certificate {
  constructor() {
    refuse();
  }
}
export default { createHash, createHmac, randomBytes, randomUUID, randomInt, timingSafeEqual };
