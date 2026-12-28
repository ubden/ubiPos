/** Demo sayfası: tarayıcı içindeki sunucuya bağlanır, ziyaretçiyi içeri alır ve programı açar. */
import './demo.css';
import type { Bootstrap } from '@ubipos/contracts';
import { bar, type Lang, TEXT } from './bar.ts';
import { moveClock, setShift } from './clock.ts';
import { connect, emptyJar, type Link } from './link.ts';
import { rewire } from './shell.ts';

const base = import.meta.env.BASE_URL;
const query = new URLSearchParams(location.search);
const menu = location.pathname.startsWith(`${base}qr/`);
const framed = window.parent !== window;

const LANGS = ['tr', 'en', 'de'] as const;
const known = (x: string | null | undefined) => LANGS.find((l) => l === x);
const lang: Lang = known(query.get('lang')) ?? known(localStorage.getItem('qa-demo')) ?? navigator.languages.map((x) => known(x.slice(0, 2))).find((x) => x) ?? 'en';
const setup = query.has('setup') || sessionStorage.getItem('qa-demo-setup') === '1';
const as = query.get('as');
if (query.has('lang')) {
  // Bağlantı dili seçtiyse programın hatırladığı dil onun yerine geçmez.
  localStorage.removeItem('qa-lang');
  localStorage.setItem('qa-lang-last', lang);
  localStorage.setItem('qr-lang', lang);
}
localStorage.setItem('qa-demo', lang);
if (setup) sessionStorage.setItem('qa-demo-setup', '1');
if (!framed && [...query.keys()].some((k) => ['lang', 'as', 'setup'].includes(k))) history.replaceState(null, '', location.pathname);
document.documentElement.lang = lang;
// Misafir menüsü bütün sayfayı kaydırır; program ise şeridin altında kalan yere sığar.
if (!menu) document.documentElement.classList.add('fits');
const note = document.getElementById('demo-note');
if (note) note.textContent = TEXT[lang].starting;

async function enter(link: Link, role: string | null): Promise<void> {
  if (role) emptyJar();
  const json = async <T>(method: string, url: string, body?: unknown): Promise<T> => {
    const r = await link.ask('staff', `/api${url}`, { method, ...(body ? { body: JSON.stringify(body), headers: { 'content-type': 'application/json' } } : {}) });
    if (!r.ok) throw new Error(`${url} ${r.status} ${await r.text()}`);
    return (await r.json().catch(() => null)) as T;
  };
  let boot = await json<Bootstrap>('GET', '/bootstrap');
  if (!boot.setupDone || (boot.user && !role)) return;
  if (!boot.device) {
    await json('POST', '/auth/self-pair', { name: TEXT[lang].device[role as 'waiter'] ?? TEXT[lang].device.owner });
    boot = await json<Bootstrap>('GET', '/bootstrap');
  }
  const user = boot.users.find((u) => u.roleKey === (role ?? 'owner') && u.demoPin);
  if (user) await json('POST', '/auth/login', { userId: user.id, pin: user.demoPin });
}

try {
  const link = await connect(setup ? 'setup' : lang);
  window.demoLink = link;
  moveClock();
  setShift(link.shift);
  rewire(link, menu);
  // Uygulama olarak kurma ve kilitli ekran bildirimi demoda yoktur.
  delete (Navigator.prototype as { serviceWorker?: unknown }).serviceWorker;
  if (!menu) await enter(link, as);
  if (!framed) bar({ lang, setup, link, menu });
  if (menu) await import('../../apps/menu/src/main.tsx');
  else {
    const { default: i18next } = await import('i18next');
    i18next.on('initialized', () => {
      for (const l of LANGS) i18next.addResourceBundle(l, 'errors', { BROWSER_DEMO: TEXT[l].notHere }, true, true);
    });
    await import('../../apps/web/src/main.tsx');
  }
} catch (e) {
  console.error(e);
  const p = document.createElement('p');
  p.className = 'demo-start';
  p.setAttribute('role', 'alert');
  const again = Object.assign(document.createElement('a'), { href: base, textContent: TEXT[lang].again });
  p.append(TEXT[lang].failed, again);
  document.getElementById('root')?.replaceChildren(p);
}
