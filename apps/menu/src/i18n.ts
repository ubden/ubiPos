import { type Dict, LANGUAGES, languageOf, type Params, translate } from '@ubipos/i18n';

const files = import.meta.glob<Dict>('../../../packages/i18n/locales/*/menu.json', { import: 'default' });
const loaded = new Map<string, Dict>();
const KEY = 'qr-lang';

/** Tarayıcı dili desteklenmiyorsa boş döner; sunucu işletmenin diliyle yanıtlar. */
export function preferredLanguage(): string | null {
  const known = (c: string | undefined | null) => LANGUAGES.find((l) => l.code === c)?.code ?? null;
  return known(read(KEY)) ?? navigator.languages.map((x) => known(x.split('-')[0])).find((x) => x) ?? null;
}
export const rememberLanguage = (code: string) => write(KEY, code);

export async function loadLanguage(code: string): Promise<void> {
  if (loaded.has(code)) return;
  const get = Object.entries(files).find(([p]) => p.includes(`/${code}/`))?.[1];
  if (get) loaded.set(code, await get());
}
export type T = (key: string, params?: Params) => string;
export const translator = (code: string): T => {
  const l = languageOf(code);
  return (key, params) => translate([loaded.get(l.code)], l.locale, key, params);
};

/** Gizli sekmede depolama kapalı olabilir; menü yine çalışır. */
export function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
export function write(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch { /* yalnız bu oturumda geçerli olur */ }
}
export { LANGUAGES, languageOf };
