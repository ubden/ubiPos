import { createHash, createPrivateKey, generateKeyPairSync, type KeyObject, X509Certificate } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer, type Server as HttpsServer } from 'node:https';
import { hostname } from 'node:os';
import { join } from 'node:path';
import { createSecureContext, type SecureContextOptions } from 'node:tls';
import type { NetworkView } from '@ubipos/contracts';
import type { FastifyInstance } from 'fastify';
import type { App } from '../../kernel/app.ts';
import { lanAddresses } from '../../kernel/net.ts';
import { makeRoot, makeServerCert, pem } from '../../kernel/x509.ts';

const DAY = 86_400_000;
/** Telefonlar bir yıldan uzun sunucu sertifikasını kabul etmeyebilir; kök on yıl kalır. */
const LEAF_DAYS = 390;
const RENEW_DAYS = 30;
const ROOT_DAYS = 3650;

interface Root { cert: X509Certificate; key: KeyObject; name: string }

/** Yerel ağda güvenli bağlantı: bu kuruluma özel kök, adres değişince kendiliğinden yenilenen sunucu sertifikası. */
export class NetworkService {
  readonly app: App;
  #doors: { source: FastifyInstance; port: number }[] = [];
  #open: HttpsServer[] = [];
  #root: Root | null = null;
  #names = '';
  #renewAt = 0;
  #timer: NodeJS.Timeout | undefined;
  #queue: Promise<unknown> = Promise.resolve();
  state: NetworkView['state'] = 'off';

  constructor(app: App) {
    this.app = app;
  }
  attach(staff: FastifyInstance, guest: FastifyInstance | null): void {
    this.#doors = [{ source: staff, port: this.app.config.httpsPort }, ...(guest ? [{ source: guest, port: this.app.config.guestHttpsPort }] : [])].filter((d) => d.port);
  }
  async start(): Promise<void> {
    await this.apply();
    this.#timer = setInterval(() => this.#refresh(), 60_000);
    this.#timer.unref();
  }
  async stop(): Promise<void> {
    clearInterval(this.#timer);
    await this.#run(() => this.#close());
  }
  /** Ayara göre kapıyı açar ya da kapatır. */
  apply(): Promise<void> {
    return this.#run(async () => {
      const want = this.app.settings.get('network').secure;
      if (want && this.#open.length) return;
      await this.#close();
      if (want) await this.#listen();
    });
  }
  /** Personelin güvenli kapısı; kapalıysa null. */
  get securePort(): number | null {
    const at = this.state === 'on' ? this.#open[0]?.address() : null;
    return at && typeof at === 'object' ? at.port : null;
  }
  get fingerprint(): string | null {
    return this.#root?.cert.fingerprint256.split(':').slice(0, 8).join(' ') ?? null;
  }
  /** Telefona kurulacak kök sertifika. */
  rootDer(): Buffer {
    return this.root().cert.raw;
  }

  #run<T>(fn: () => Promise<T>): Promise<T> {
    const next = this.#queue.then(fn, fn);
    this.#queue = next.catch(() => {});
    return next;
  }
  root(): Root {
    if (this.#root) return this.#root;
    const dir = join(this.app.config.dataDir, 'tls');
    const [certFile, keyFile] = [join(dir, 'root.pem'), join(dir, 'root.key')];
    if (existsSync(certFile) && existsSync(keyFile)) {
      const cert = new X509Certificate(readFileSync(certFile));
      const key = createPrivateKey(readFileSync(keyFile));
      if (cert.checkPrivateKey(key) && cert.validToDate.getTime() > Date.now() + LEAF_DAYS * DAY) return (this.#root = { cert, key, name: cert.subject.replace(/^CN=/, '') });
      this.app.log.warn({ certFile }, 'kök sertifika kullanılamıyor, yenisi üretiliyor');
    }
    const { privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
    const id = createHash('sha256').update(this.app.settings.get('serverId')).digest('hex').slice(0, 6).toUpperCase();
    const name = `ubiPos ${id}`;
    const der = makeRoot(privateKey, name, Date.now() - DAY, Date.now() + ROOT_DAYS * DAY);
    mkdirSync(dir, { recursive: true });
    writeFileSync(keyFile, privateKey.export({ type: 'pkcs8', format: 'pem' }), { mode: 0o600 });
    writeFileSync(certFile, pem(der));
    return (this.#root = { cert: new X509Certificate(der), key: privateKey, name });
  }

  #context(): SecureContextOptions {
    const root = this.root();
    const host = hostname().toLowerCase();
    const ips = ['127.0.0.1', ...lanAddresses()];
    const dns = ['localhost', ...(/^[a-z0-9-]{1,63}$/.test(host) ? [`${host}.local`] : [])];
    const { privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
    const to = Math.min(Date.now() + LEAF_DAYS * DAY, root.cert.validToDate.getTime());
    const der = makeServerCert({ key: privateKey, rootKey: root.key, rootName: root.name, subject: dns.at(-1) as string, dns, ips, from: Date.now() - DAY, to });
    this.#names = ips.join();
    this.#renewAt = to - RENEW_DAYS * DAY;
    return { key: privateKey.export({ type: 'pkcs8', format: 'pem' }), cert: pem(der) + pem(root.cert.raw), minVersion: 'TLSv1.2' };
  }
  /** Bilgisayar başka adres aldığında açık bağlantılar kopmadan yeni sertifikaya geçilir. */
  #refresh(): void {
    if (this.state !== 'on' && this.state !== 'port_busy') return;
    if (this.state === 'port_busy') return void this.apply();
    if (['127.0.0.1', ...lanAddresses()].join() === this.#names && Date.now() < this.#renewAt) return;
    try {
      const next = this.#context();
      createSecureContext(next);
      for (const s of this.#open) s.setSecureContext(next);
    } catch (err) {
      this.app.log.error(err, 'sertifika yenilenemedi');
    }
  }
  async #listen(): Promise<void> {
    try {
      const tls = this.#context();
      for (const { source, port } of this.#doors) {
        const s = createServer(tls, (req, res) => source.routing(req, res));
        // WebSocket eklentisi yalnız asıl sunucuyu dinler; güvenli kapıya gelen istek ona aktarılır.
        s.on('upgrade', (req, socket, head) => source.server.emit('upgrade', req, socket, head));
        s.on('tlsClientError', () => {});
        await new Promise<void>((ok, fail) => {
          s.once('error', fail);
          s.listen({ host: this.app.config.host, port: port === -1 ? 0 : port }, () => {
            s.off('error', fail);
            s.on('error', (err) => this.app.log.error(err));
            ok();
          });
        });
        this.#open.push(s);
      }
      this.state = this.#open.length ? 'on' : 'off';
    } catch (err) {
      this.app.log.error(err, 'güvenli bağlantı açılamadı');
      await this.#close();
      this.state = (err as { code?: string }).code === 'EADDRINUSE' ? 'port_busy' : 'failed';
    }
  }
  async #close(): Promise<void> {
    const list = this.#open;
    this.#open = [];
    this.state = 'off';
    await Promise.all(list.map((s) => new Promise<void>((done) => {
      s.close(() => done());
      s.closeAllConnections();
    })));
  }
}
