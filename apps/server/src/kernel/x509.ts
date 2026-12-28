import { createHash, createPublicKey, type KeyObject, randomBytes, sign } from 'node:crypto';

/**
 * Yerel ağ için X.509 sertifikası (RFC 5280). Yalnız gereken kadarı vardır: P-256 anahtar, tek kök ve onun imzaladığı sunucu sertifikası.
 */
const tlv = (tag: number, ...parts: Buffer[]): Buffer => {
  const body = Buffer.concat(parts);
  const n = body.length;
  const size = n < 128 ? [n] : n < 256 ? [0x81, n] : [0x82, n >> 8, n & 255];
  return Buffer.concat([Buffer.from([tag, ...size]), body]);
};
const seq = (...p: Buffer[]) => tlv(0x30, ...p);
const oct = (b: Buffer) => tlv(0x04, b);
const bits = (b: Buffer, unused = 0) => tlv(0x03, Buffer.from([unused]), b);
const yes = Buffer.from([0x01, 0x01, 0xff]);
const int = (b: Buffer) => tlv(0x02, (b[0] ?? 0) & 0x80 ? Buffer.concat([Buffer.from([0]), b]) : b);
const oid = (text: string): Buffer => {
  const [a = 0, b = 0, ...rest] = text.split('.').map(Number);
  const out = [a * 40 + b];
  for (const n of rest) {
    const chunk = [n & 127];
    for (let v = n >> 7; v > 0; v >>= 7) chunk.unshift((v & 127) | 128);
    out.push(...chunk);
  }
  return tlv(0x06, Buffer.from(out));
};
const time = (ms: number) => tlv(0x17, Buffer.from(`${new Date(ms).toISOString().replace(/[-:T]/g, '').slice(2, 14)}Z`));
const name = (cn: string) => seq(tlv(0x31, seq(oid('2.5.4.3'), tlv(0x0c, Buffer.from(cn)))));
const ECDSA_SHA256 = seq(oid('1.2.840.10045.4.3.2'));
const ext = (id: string, critical: boolean, value: Buffer) => seq(oid(id), ...(critical ? [yes] : []), oct(value));
const ip4 = (a: string) => Buffer.from(a.split('.').map(Number));
const spki = (key: KeyObject) => createPublicKey(key).export({ type: 'spki', format: 'der' });
/** Anahtar kimliği: açık anahtar bitlerinin SHA-1 özeti (P-256 SPKI başlığı 26 bayttır). */
const keyId = (key: KeyObject) => createHash('sha1').update(spki(key).subarray(26)).digest();

function build(o: { subject: string; issuer: string; key: KeyObject; signer: KeyObject; from: number; to: number; extensions: Buffer[] }): Buffer {
  const serial = randomBytes(16);
  serial[0] = ((serial[0] ?? 0) & 0x7f) | 0x40;
  const body = seq(tlv(0xa0, int(Buffer.from([2]))), int(serial), ECDSA_SHA256, name(o.issuer), seq(time(o.from), time(o.to)), name(o.subject), spki(o.key), tlv(0xa3, seq(...o.extensions)));
  return seq(body, ECDSA_SHA256, bits(sign('sha256', body, o.signer)));
}

/** Kök yalnız yerel adresleri imzalayabilir; anahtarı ele geçse bile telefondaki başka siteler taklit edilemez. */
const LOCAL_NETS = [['10.0.0.0', '255.0.0.0'], ['172.16.0.0', '255.240.0.0'], ['192.168.0.0', '255.255.0.0'], ['127.0.0.0', '255.0.0.0']] as const;
export const LOCAL_NAMES = ['localhost', 'local'];

export function makeRoot(key: KeyObject, subject: string, from: number, to: number): Buffer {
  const allowed = [...LOCAL_NAMES.map((n) => seq(tlv(0x82, Buffer.from(n)))), ...LOCAL_NETS.map(([a, m]) => seq(tlv(0x87, ip4(a), ip4(m))))];
  return build({
    subject, issuer: subject, key, signer: key, from, to,
    extensions: [
      ext('2.5.29.19', true, seq(yes, int(Buffer.from([0])))), ext('2.5.29.15', true, bits(Buffer.from([0x06]), 1)),
      ext('2.5.29.30', true, seq(tlv(0xa0, ...allowed))), ext('2.5.29.14', false, oct(keyId(key))),
    ],
  });
}
export function makeServerCert(o: { key: KeyObject; rootKey: KeyObject; rootName: string; subject: string; dns: string[]; ips: string[]; from: number; to: number }): Buffer {
  return build({
    subject: o.subject, issuer: o.rootName, key: o.key, signer: o.rootKey, from: o.from, to: o.to,
    extensions: [
      ext('2.5.29.19', true, seq()), ext('2.5.29.15', true, bits(Buffer.from([0x80]), 7)), ext('2.5.29.37', false, seq(oid('1.3.6.1.5.5.7.3.1'))),
      ext('2.5.29.17', false, seq(...o.dns.map((n) => tlv(0x82, Buffer.from(n))), ...o.ips.map((a) => tlv(0x87, ip4(a))))),
      ext('2.5.29.14', false, oct(keyId(o.key))), ext('2.5.29.35', false, seq(tlv(0x80, keyId(o.rootKey)))),
    ],
  });
}
export const pem = (der: Buffer): string => `-----BEGIN CERTIFICATE-----\n${der.toString('base64').replace(/.{64}/g, '$&\n').trimEnd()}\n-----END CERTIFICATE-----\n`;
