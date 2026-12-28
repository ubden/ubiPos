/** Node'un Buffer'ı. Paket, programın kullandığı `base64url` yazımını bilmez. */
import { Buffer } from 'buffer';

type Enc = BufferEncoding | undefined;
const show = Buffer.prototype.toString;
Buffer.prototype.toString = function (this: Buffer, enc?: Enc, start?: number, end?: number): string {
  return enc === 'base64url' ? show.call(this, 'base64', start, end).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '') : show.call(this, enc, start, end);
};
const from = Buffer.from as unknown as (...a: unknown[]) => Buffer;
(Buffer as unknown as { from: unknown }).from = (value: unknown, enc?: unknown, length?: unknown) => from(value, enc === 'base64url' ? 'base64' : enc, length);
export { Buffer };
