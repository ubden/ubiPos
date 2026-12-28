import { FALLBACK, LANGUAGES, languageOf } from '@ubipos/i18n';
import i18next from 'i18next';
import { initReactI18next } from 'react-i18next';

/** Kurulan uygulamanın adı ve kısayolları ekranın dilindedir; iPhone kurulumunda telefonun kodunu da taşır. */
function setManifest(): void {
  const q = new URLSearchParams({ lang: document.documentElement.lang });
  const pair = location.pathname === '/install' && new URLSearchParams(location.search).get('pair');
  if (pair) q.set('pair', pair);
  document.querySelector('link[rel=manifest]')?.setAttribute('href', `/api/app.webmanifest?${q}`);
}
/** Her dil ayrı parça olarak ve yalnız gerektiğinde yüklenir. */
const files = import.meta.glob<Record<string, unknown>>(['../../../../packages/i18n/locales/*/*.json', '!**/print.json', '!**/seed.json'], { import: 'default' });
const loaded = new Set<string>();

async function load(code: string): Promise<void> {
  if (loaded.has(code)) return;
  await Promise.all(Object.entries(files).filter(([p]) => p.includes(`/locales/${code}/`)).map(async ([p, get]) => {
    i18next.addResourceBundle(code, p.split('/').at(-1)?.replace('.json', '') ?? 'common', await get(), true, true);
  }));
  loaded.add(code);
}
const KEY = 'qa-lang';
/** Son görünen dil: sunucuya ulaşılamadan önceki ekranlar da kullanıcının dilinde açılır. */
const LAST = 'qa-lang-last';
export const storedLanguage = (): string | null => localStorage.getItem(KEY);

export async function setLanguage(code: string, remember = false): Promise<void> {
  const l = languageOf(code);
  await load(l.code);
  if (remember) localStorage.setItem(KEY, l.code);
  localStorage.setItem(LAST, l.code);
  await i18next.changeLanguage(l.code);
  document.documentElement.lang = l.code;
  document.documentElement.dir = l.dir;
  setManifest();
}
export async function initI18n(): Promise<void> {
  await i18next.use(initReactI18next).init({ fallbackLng: FALLBACK, defaultNS: 'common', ns: ['common'], resources: {}, interpolation: { escapeValue: false }, returnNull: false });
  const wanted = storedLanguage() ?? localStorage.getItem(LAST) ?? navigator.languages.map((x) => x.split('-')[0]).find((x) => LANGUAGES.some((l) => l.code === x)) ?? FALLBACK;
  await Promise.all([load(FALLBACK), setLanguage(wanted)]);
}
