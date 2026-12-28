import * as crypto from 'node:crypto';
import { promisify } from 'node:util';

const argon2 = promisify(crypto.argon2) as (alg: 'argon2id', p: crypto.Argon2Parameters) => Promise<Buffer>;
const PARAMS = { parallelism: 1, tagLength: 32, memory: 19_456, passes: 2 };

export const token = (bytes = 32): string => crypto.randomBytes(bytes).toString('base64url');
export const sha256 = (v: string): string => crypto.createHash('sha256').update(v).digest('base64url');

/** Elle yazılacak eşleme kodu; karışan harfler (0/O, 1/I) yoktur. */
export function pairingCode(): string {
  const abc = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  return Array.from({ length: 8 }, () => abc[crypto.randomInt(abc.length)]).join('');
}

export async function hashPin(pin: string): Promise<string> {
  const nonce = crypto.randomBytes(16);
  const tag = await argon2('argon2id', { message: pin, nonce, ...PARAMS });
  return `argon2id$${PARAMS.memory}$${PARAMS.passes}$${nonce.toString('base64url')}$${tag.toString('base64url')}`;
}
export async function verifyPin(pin: string, stored: string): Promise<boolean> {
  const [alg, memory, passes, nonce, tag] = stored.split('$');
  if (alg !== 'argon2id' || !nonce || !tag) return false;
  const expected = Buffer.from(tag, 'base64url');
  const got = await argon2('argon2id', { message: pin, nonce: Buffer.from(nonce, 'base64url'), parallelism: 1, tagLength: expected.length, memory: Number(memory), passes: Number(passes) });
  return crypto.timingSafeEqual(expected, got);
}
