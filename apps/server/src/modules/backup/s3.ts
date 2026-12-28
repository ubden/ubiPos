import { createHash, createHmac } from 'node:crypto';
import { createReadStream, createWriteStream, statSync } from 'node:fs';
import { type IncomingMessage, request as httpRequest } from 'node:http';
import { request as httpsRequest } from 'node:https';
import { pipeline } from 'node:stream/promises';

export interface S3Config { endpoint: string; region: string; bucket: string; prefix: string; accessKey: string; pathStyle: boolean }
export interface RemoteFile { key: string; size: number; at: number }

const sha = (v: string | Buffer) => createHash('sha256').update(v).digest('hex');
const mac = (key: string | Buffer, v: string) => createHmac('sha256', key).update(v).digest();
/** S3 imzası için kodlama: eğik çizgi dışında yalnız A-Z a-z 0-9 - _ . ~ olduğu gibi kalır. */
const enc = (v: string, slash = false) => [...Buffer.from(v, 'utf8')].map((b) => {
  const c = String.fromCharCode(b);
  return /[A-Za-z0-9\-_.~]/.test(c) || (slash && c === '/') ? c : `%${b.toString(16).toUpperCase().padStart(2, '0')}`;
}).join('');

export function signV4(p: { method: string; host: string; path: string; query: Record<string, string>; headers: Record<string, string>; payloadHash: string; region: string; accessKey: string; secretKey: string; now: Date }): { authorization: string; query: string; headers: Record<string, string> } {
  const stamp = p.now.toISOString().replace(/[-:]|\.\d{3}/g, '');
  const day = stamp.slice(0, 8);
  const headers: Record<string, string> = { ...Object.fromEntries(Object.entries(p.headers).map(([k, v]) => [k.toLowerCase(), v.trim()])), host: p.host, 'x-amz-content-sha256': p.payloadHash, 'x-amz-date': stamp };
  const names = Object.keys(headers).sort();
  const query = Object.keys(p.query).sort().map((k) => `${enc(k)}=${enc(p.query[k] as string)}`).join('&');
  const canonical = [p.method, enc(p.path, true), query, ...names.map((n) => `${n}:${headers[n]}`), '', names.join(';'), p.payloadHash].join('\n');
  const scope = `${day}/${p.region}/s3/aws4_request`;
  const key = mac(mac(mac(mac(`AWS4${p.secretKey}`, day), p.region), 's3'), 'aws4_request');
  const signature = createHmac('sha256', key).update(['AWS4-HMAC-SHA256', stamp, scope, sha(canonical)].join('\n')).digest('hex');
  return { authorization: `AWS4-HMAC-SHA256 Credential=${p.accessKey}/${scope},SignedHeaders=${names.join(';')},Signature=${signature}`, query, headers };
}

const text = async (res: IncomingMessage) => {
  let out = '';
  for await (const c of res) if (out.length < 5_000_000) out += (c as Buffer).toString('utf8');
  return out;
};
const xml = (s: string) => s.replace(/&(lt|gt|quot|apos|amp);/g, (_, n: string) => ({ lt: '<', gt: '>', quot: '"', apos: "'", amp: '&' })[n] as string);
const tag = (s: string, name: string) => new RegExp(`<${name}>([\\s\\S]*?)</${name}>`).exec(s)?.[1] ?? '';

/** AWS, MinIO, Cloudflare R2, Backblaze B2, Hetzner gibi S3 uyumlu depolar için küçük istemci. */
export class S3 {
  readonly #c: S3Config;
  readonly #secret: string;
  constructor(config: S3Config, secret: string) {
    this.#c = config;
    this.#secret = secret;
  }
  #full(key: string): string {
    const p = this.#c.prefix.replace(/^\/+|\/+$/g, '');
    return p ? `${p}/${key}` : key;
  }
  async #send(method: string, key: string, opts: { query?: Record<string, string>; file?: string; payloadHash?: string } = {}): Promise<IncomingMessage> {
    const c = this.#c;
    const base = new URL(c.endpoint ? (/^https?:\/\//.test(c.endpoint) ? c.endpoint : `https://${c.endpoint}`) : `https://s3.${c.region}.amazonaws.com`);
    const host = c.pathStyle ? base.host : `${c.bucket}.${base.host}`;
    const path = `${base.pathname.replace(/\/$/, '')}${c.pathStyle ? `/${c.bucket}` : ''}/${key}`;
    const size = opts.file ? statSync(opts.file).size : 0;
    const signed = signV4({ method, host, path, query: opts.query ?? {}, headers: {}, payloadHash: opts.payloadHash ?? sha(''), region: c.region, accessKey: c.accessKey, secretKey: this.#secret, now: new Date() });
    const run = base.protocol === 'http:' ? httpRequest : httpsRequest;
    const res = await new Promise<IncomingMessage>((resolve, reject) => {
      const req = run({
        method, hostname: host.replace(/:\d+$/, ''), port: base.port || undefined, path: `${enc(path, true)}${signed.query ? `?${signed.query}` : ''}`,
        headers: { ...signed.headers, authorization: signed.authorization, 'content-length': String(size) }, timeout: 60_000,
      }, resolve);
      req.on('timeout', () => req.destroy(new Error('TIMEOUT'))).on('error', reject);
      if (opts.file) createReadStream(opts.file).on('error', reject).pipe(req);
      else req.end();
    });
    if ((res.statusCode ?? 500) >= 300) {
      const body = await text(res);
      throw new Error(`S3_${tag(body, 'Code') || res.statusCode}`);
    }
    return res;
  }
  async put(key: string, file: string): Promise<void> {
    const h = createHash('sha256');
    for await (const chunk of createReadStream(file)) h.update(chunk as Buffer);
    (await this.#send('PUT', this.#full(key), { file, payloadHash: h.digest('hex') })).resume();
  }
  async get(key: string, dest: string): Promise<void> {
    await pipeline(await this.#send('GET', this.#full(key)), createWriteStream(dest));
  }
  async remove(key: string): Promise<void> {
    (await this.#send('DELETE', this.#full(key))).resume();
  }
  async list(prefix: string): Promise<RemoteFile[]> {
    const out: RemoteFile[] = [];
    const root = this.#full('');
    let token = '';
    do {
      const body = await text(await this.#send('GET', '', { query: { 'list-type': '2', prefix: this.#full(prefix), 'max-keys': '1000', ...(token ? { 'continuation-token': token } : {}) } }));
      for (const m of body.matchAll(/<Contents>([\s\S]*?)<\/Contents>/g)) {
        const item = m[1] as string;
        out.push({ key: xml(tag(item, 'Key')).slice(root.length), size: Number(tag(item, 'Size')), at: Date.parse(tag(item, 'LastModified')) });
      }
      token = tag(body, 'IsTruncated') === 'true' ? xml(tag(body, 'NextContinuationToken')) : '';
    } while (token);
    return out;
  }
}
