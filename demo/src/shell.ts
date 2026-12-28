/** Program sunucuyu `/api` ve `/ws` adreslerinde arar; burada bu istekler tarayıcı içindeki sunucuya verilir. */
import type { Link } from './link.ts';
import type { Door } from './wire.ts';

const base = import.meta.env.BASE_URL;
const REPO = 'https://github.com/ubden/ubiPos';

export function rewire(link: Link, menu: boolean): void {
  const ours = (v: unknown): URL | null => {
    if (typeof v !== 'string' && !(v instanceof URL)) return null;
    const u = new URL(v, location.href);
    return u.origin === location.origin && u.pathname.startsWith('/api/') ? u : null;
  };
  const doorOf = (u: URL): Door => (menu && !u.pathname.startsWith('/api/files/') ? 'guest' : 'staff');
  const ask = async (u: URL, init?: RequestInit): Promise<Response> => {
    const r = await link.ask(doorOf(u), u.pathname + u.search, init);
    // Sunucunun kendi günlüğü sekmenin konsolunda görünmez.
    if (r.status >= 500) console.error(`${init?.method ?? 'GET'} ${u.pathname} ${r.status}`);
    return r;
  };

  const outside = globalThis.fetch.bind(globalThis);
  globalThis.fetch = (input, init) => {
    const u = ours(input);
    return u ? ask(u, init) : outside(input, init);
  };

  const RealSocket = globalThis.WebSocket;
  class LocalSocket {
    static readonly CONNECTING = 0;
    static readonly OPEN = 1;
    static readonly CLOSING = 2;
    static readonly CLOSED = 3;
    readyState = 0;
    onopen: (() => void) | null = null;
    onmessage: ((m: { data: string }) => void) | null = null;
    onclose: ((e: { code: number }) => void) | null = null;
    readonly #line: ReturnType<Link['live']>;
    constructor() {
      this.#line = link.live((data) => {
        this.readyState = 1;
        this.onmessage?.({ data });
      }, (code) => {
        this.readyState = 3;
        this.onclose?.({ code });
      });
    }
    send(data: string): void {
      this.#line.say(data);
    }
    close(): void {
      this.#line.hang();
    }
  }
  globalThis.WebSocket = new Proxy(RealSocket, {
    construct: (t, a: [string]) => (new URL(a[0]).pathname === '/ws' ? new LocalSocket() : Reflect.construct(t, a)) as object,
    get: (t, k) => Reflect.get(t, k),
  });

  // Görseller: adres yerine sunucudan alınan verinin kendisi konur.
  const pictures = new Map<string, Promise<string>>();
  const picture = (u: URL) => {
    const key = u.pathname + u.search;
    let p = pictures.get(key);
    if (!p) {
      p = ask(u).then(async (r) => (r.ok ? URL.createObjectURL(await r.blob()) : EMPTY));
      // Yazdırma görüntüsü değişebilir; yalnız kimliğiyle saklanan dosyalar tekrar kullanılır.
      if (/^\/api\/(files|image)\//.test(u.pathname)) pictures.set(key, p);
    }
    return p;
  };
  const shown = new WeakMap<Element, string>();
  /** Görsel inene kadar tarayıcı kırık resim simgesi göstermesin. */
  const EMPTY = 'data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==';
  const set = Element.prototype.setAttribute;
  Element.prototype.setAttribute = function (name, value) {
    if (this instanceof HTMLImageElement || this instanceof SVGImageElement) {
      const n = name.toLowerCase();
      const u = n === 'src' || n === 'href' ? ours(String(value)) : null;
      if (n === 'srcset' && String(value).includes('/api/')) return;
      // Hazır görsel siteden iner: hepsi aynı anda gelir, tarayıcı içindeki sunucu sırayla okuyup küçültmez.
      const ready = u && link.pictures[/^\/api\/(?:files|image)\/([^/]+)$/.exec(u.pathname)?.[1] ?? ''];
      if (u && !ready) {
        if (!shown.has(this)) set.call(this, name, EMPTY);
        shown.set(this, u.href);
        void picture(u).then((blob) => shown.get(this) === u.href && set.call(this, name, blob));
        return;
      }
      shown.delete(this);
      if (ready) return set.call(this, name, ready);
      if (n === 'src' && value === '/icon.svg') return set.call(this, name, `${base}icon.svg`);
    }
    return set.call(this, name, value);
  };
  const src = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'src') as PropertyDescriptor;
  Object.defineProperty(HTMLImageElement.prototype, 'src', { ...src, set(this: HTMLImageElement, v: string) { this.setAttribute('src', v); } });

  // Dosya bağlantıları.
  addEventListener('click', (e) => {
    const a = e.target instanceof Element ? e.target.closest<HTMLAnchorElement>('a[href]') : null;
    if (!a) return;
    const u = new URL(a.href, location.href);
    if (u.origin !== location.origin) return;
    if (/^\/licenses?\.txt$/.test(u.pathname)) a.href = base + u.pathname.slice(1);
    else if (u.pathname === '/source.zip') a.href = `${REPO}/archive/refs/heads/main.zip`;
    else if (ours(a.href)) {
      e.preventDefault();
      void download(u, a.target === '_blank');
    }
  }, true);
  async function download(u: URL, show: boolean): Promise<void> {
    const r = await ask(u);
    if (!r.ok) {
      const { showError } = await import('../../apps/web/src/lib/toast.ts');
      const { ApiError } = await import('../../apps/web/src/lib/api.ts');
      return showError(new ApiError(r.status, await r.json()));
    }
    const file = URL.createObjectURL(await r.blob());
    if (!(show && r.headers.get('content-type')?.startsWith('text/html') && window.open(file))) {
      const a = document.createElement('a');
      a.href = file;
      a.download = /filename="([^"]+)"/.exec(r.headers.get('content-disposition') ?? '')?.[1] ?? 'ubiPos';
      a.click();
    }
    setTimeout(() => URL.revokeObjectURL(file), 60_000);
  }
}
