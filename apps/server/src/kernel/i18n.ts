import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { type Dict, FALLBACK, languageOf, type Params, translate } from '@ubipos/i18n';

export type T = (key: string, params?: Params) => string;
const cache = new Map<string, Dict | undefined>();
let root = '';
export function setLocaleRoot(dir: string): void {
  root = dir;
}
function load(lang: string, ns: string): Dict | undefined {
  const key = `${lang}/${ns}`;
  if (!cache.has(key)) {
    try {
      cache.set(key, JSON.parse(readFileSync(join(root, lang, `${ns}.json`), 'utf8')) as Dict);
    } catch {
      cache.set(key, undefined);
    }
  }
  return cache.get(key);
}
/** Sunucunun ürettiği metinler (fişler, raporlar, bildirimler) için çevirmen. */
export function translator(lang: string, ns: string): T {
  const l = languageOf(lang);
  const dicts = [load(l.code, ns), load(FALLBACK, ns)];
  return (key, params) => translate(dicts, l.locale, key, params);
}
/** Kurulumda oluşturulan kayıtların başlangıç adları. */
export function seedText(lang: string): { t: T; dict: Dict } {
  const code = languageOf(lang).code;
  return { t: translator(lang, 'seed'), dict: load(code, 'seed') ?? load(FALLBACK, 'seed') ?? {} };
}
