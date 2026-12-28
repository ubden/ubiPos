import languages from '../locales/languages.json' with { type: 'json' };

export interface Language {
  code: string;
  name: string;
  locale: string;
  dir: 'ltr' | 'rtl';
}
/** Yeni dil eklemek: languages.json'a bir satır ve locales/<kod>/ klasörü. Kod değişmez. */
export const LANGUAGES = languages as Language[];
export const FALLBACK = 'en';
export const languageOf = (code: string): Language =>
  LANGUAGES.find((l) => l.code === code) ?? LANGUAGES.find((l) => l.code === code.split('-')[0]) ?? (LANGUAGES[0] as Language);

export type Dict = { [key: string]: string | Dict };
export type Params = Record<string, string | number>;

export function lookup(dict: Dict | undefined, path: string): string | undefined {
  let cur: string | Dict | undefined = dict;
  for (const part of path.split('.')) {
    if (cur === undefined || typeof cur === 'string') return undefined;
    cur = cur[part];
  }
  return typeof cur === 'string' ? cur : undefined;
}

/** i18next ile aynı dosya biçimi: {{ad}} yer tutucuları ve _one/_other çoğul ekleri. */
export function translate(dicts: (Dict | undefined)[], locale: string, key: string, params?: Params): string {
  for (const dict of dicts) {
    let text: string | undefined;
    if (params && typeof params.count === 'number') text = lookup(dict, `${key}_${new Intl.PluralRules(locale).select(params.count)}`) ?? lookup(dict, `${key}_other`);
    text ??= lookup(dict, key);
    if (text !== undefined) return params ? text.replace(/\{\{\s*(\w+)\s*\}\}/g, (_, k: string) => String(params[k] ?? '')) : text;
  }
  return key;
}
