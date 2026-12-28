import { createCipheriv, createECDH, createPrivateKey, hkdfSync, randomBytes, sign } from 'node:crypto';

const b64 = (b: Buffer) => b.toString('base64url');
export interface Target { endpoint: string; p256dh: string; auth: string }
export interface Keys { publicKey: string; privateKey: string }

export function makeKeys(): Keys {
  const e = createECDH('prime256v1');
  const publicKey = b64(e.generateKeys());
  return { publicKey, privateKey: b64(pad(e.getPrivateKey())) };
}
const pad = (b: Buffer) => (b.length < 32 ? Buffer.concat([Buffer.alloc(32 - b.length), b]) : b);

/** Bildirim gövdesini yalnız alıcı tarayıcının açabileceği biçimde şifreler (RFC 8291, aes128gcm). */
export function encrypt(text: string, to: Pick<Target, 'p256dh' | 'auth'>, fixed?: { salt: Buffer; privateKey: Buffer }): Buffer {
  const receiver = Buffer.from(to.p256dh, 'base64url');
  const e = createECDH('prime256v1');
  if (fixed) e.setPrivateKey(fixed.privateKey);
  else e.generateKeys();
  const sender = e.getPublicKey();
  const salt = fixed?.salt ?? randomBytes(16);
  const derive = (key: Buffer, s: Buffer, info: Buffer | string, n: number) => Buffer.from(hkdfSync('sha256', key, s, info, n));
  const secret = derive(e.computeSecret(receiver), Buffer.from(to.auth, 'base64url'), Buffer.concat([Buffer.from('WebPush: info\0'), receiver, sender]), 32);
  const cipher = createCipheriv('aes-128-gcm', derive(secret, salt, 'Content-Encoding: aes128gcm\0', 16), derive(secret, salt, 'Content-Encoding: nonce\0', 12));
  const size = Buffer.alloc(4);
  size.writeUInt32BE(4096);
  return Buffer.concat([salt, size, Buffer.from([sender.length]), sender, cipher.update(text, 'utf8'), cipher.update(Buffer.from([2])), cipher.final(), cipher.getAuthTag()]);
}

/** Bildirim sunucusuna kim olduğumuzu gösteren imza (RFC 8292). Kişisel bilgi taşımaz. */
export function vapid(endpoint: string, keys: Keys, now = Date.now()): string {
  const pub = Buffer.from(keys.publicKey, 'base64url');
  const key = createPrivateKey({ key: { kty: 'EC', crv: 'P-256', x: b64(pub.subarray(1, 33)), y: b64(pub.subarray(33)), d: keys.privateKey }, format: 'jwk' });
  const part = (o: object) => b64(Buffer.from(JSON.stringify(o)));
  const body = `${part({ typ: 'JWT', alg: 'ES256' })}.${part({ aud: new URL(endpoint).origin, exp: Math.floor(now / 1000) + 12 * 3600, sub: 'mailto:kasa@example.com' })}`;
  return `vapid t=${body}.${b64(sign('sha256', Buffer.from(body), { key, dsaEncoding: 'ieee-p1363' }))}, k=${keys.publicKey}`;
}

export interface SendResult { result: 'ok' | 'gone' | 'retry' | 'refused'; why: string }
export async function send(to: Target, text: string, keys: Keys, ttl = 300): Promise<SendResult> {
  try {
    const res = await fetch(to.endpoint, {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(10_000), body: new Uint8Array(encrypt(text, to)),
      headers: { ttl: String(ttl), urgency: 'high', 'content-type': 'application/octet-stream', 'content-encoding': 'aes128gcm', authorization: vapid(to.endpoint, keys) },
    });
    const why = res.ok ? '' : `${res.status} ${(await res.text()).slice(0, 200)}`;
    return { result: res.ok ? 'ok' : res.status === 404 || res.status === 410 ? 'gone' : res.status === 429 || res.status >= 500 ? 'retry' : 'refused', why };
  } catch (err) {
    return { result: 'retry', why: String((err as Error).cause ?? err) };
  }
}
