/** Eksik, fazla ve kullanılmayan çeviri anahtarları derlemeyi durdurur. */
import { existsSync, globSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { type Dict, LANGUAGES } from './index.ts';

const root = resolve(import.meta.dirname, '../../..');
const dir = join(root, 'packages/i18n/locales');
const PLURAL = /_(zero|one|two|few|many|other)$/;
const problems: string[] = [];

const flat = (d: Dict, prefix = ''): [string, string][] => Object.entries(d).flatMap(([k, v]) => (typeof v === 'object' ? flat(v, `${prefix}${k}.`) : [[`${prefix}${k}`, String(v)] as [string, string]]));
const read = (code: string, ns: string): Map<string, string> => {
  const f = join(dir, code, `${ns}.json`);
  if (!existsSync(f)) {
    problems.push(`${code}/${ns}.json yok`);
    return new Map();
  }
  return new Map(flat(JSON.parse(readFileSync(f, 'utf8')) as Dict));
};
const params = (s: string) => [...s.matchAll(/\{\{\s*(\w+)\s*\}\}/g)].map((m) => m[1]).filter((p) => p !== 'count').sort().join();

const base = LANGUAGES[0]?.code ?? 'tr';
const spaces = [...new Set(LANGUAGES.flatMap((l) => (existsSync(join(dir, l.code)) ? readdirSync(join(dir, l.code)) : [])))].filter((f) => f.endsWith('.json')).map((f) => f.slice(0, -5));
const keys = new Set<string>();
for (const ns of spaces) {
  const ref = read(base, ns);
  const stems = new Set([...ref.keys()].map((k) => k.replace(PLURAL, '')));
  for (const k of stems) keys.add(`${ns}:${k}`);
  for (const l of LANGUAGES) {
    if (l.code === base) continue;
    const mine = read(l.code, ns);
    const have = new Set([...mine.keys()].map((k) => k.replace(PLURAL, '')));
    for (const k of stems) if (!have.has(k)) problems.push(`${l.code}/${ns}: "${k}" eksik`);
    for (const k of have) if (!stems.has(k)) problems.push(`${l.code}/${ns}: "${k}" fazla`);
    for (const [k, v] of mine) {
      const r = ref.get(k) ?? ref.get(`${k.replace(PLURAL, '')}_other`);
      if (r !== undefined && params(r) !== params(v)) problems.push(`${l.code}/${ns}: "${k}" yer tutucuları farklı`);
      if (v.trim() === '') problems.push(`${l.code}/${ns}: "${k}" boş`);
    }
  }
}

/** Kaynakta geçen anahtarlar: t('ns:a.b'), t('a.b') ve t(`a.${x}`) kalıpları. */
const sources = globSync('{apps,packages}/*/src/**/*.{ts,tsx}', { cwd: root }).map((f) => ({ f, s: readFileSync(join(root, f), 'utf8') }));
const all = sources.map((x) => x.s).join('\n');
for (const { f, s } of sources.filter((x) => /apps[\\/](web|menu)/.test(x.f))) {
  // Misafir menüsünün tek çeviri alanı vardır.
  const menu = /apps[\\/]menu/.test(f);
  const hooks = [...s.matchAll(/useTranslation\((?:\s*'(\w+)')?/g)].map((m) => ({ at: m.index, ns: m[1] ?? 'common' }));
  for (const m of s.matchAll(/(?<![\w.])t\(\s*'([\w:.-]+)'/g)) {
    const raw = m[1] as string;
    // Aynı dosyada birden çok bileşen olabilir; en yakın useTranslation geçerlidir.
    const ns = menu ? 'menu' : (hooks.findLast((h) => h.at < m.index) ?? hooks[0])?.ns ?? 'common';
    const key = raw.includes(':') ? raw : `${ns}:${raw}`;
    if (!keys.has(key)) problems.push(`${f}: "${key}" çevirilerde yok`);
  }
}
const whole = new Set([...all.matchAll(/`(\w+):\$\{/g)].map((m) => m[1] as string));
/** Dinamik anahtarlar: `a.${x}` kalıbındaki sabit önek kullanılmış sayılır. */
const prefixes = [...all.matchAll(/`((?:\w+:)?[\w.]+\.)\$\{/g)].map((m) => (m[1] as string).replace(/^\w+:/, ''));
/** `${adım}.title` kalıbı: yalnız o dosyanın çeviri alanındaki aynı biten anahtarlar kullanılmış sayılır. */
const suffixes = sources.flatMap(({ s }) => {
  const ns = /useTranslation\(\s*'(\w+)'/.exec(s)?.[1];
  return ns ? [...s.matchAll(/t\(`\$\{\w+\}(\.[\w.]+)`/g)].map((m) => ({ ns, end: m[1] as string })) : [];
});
for (const k of keys) {
  const [ns, path] = k.split(/:(.*)/s) as [string, string];
  if (ns === 'seed' || ns === 'errors' || whole.has(ns)) continue;
  if (all.includes(`'${path}'`) || all.includes(`'${ns}:${path}'`) || all.includes(`"${path}"`) || prefixes.some((p) => path.startsWith(p)) || suffixes.some((x) => x.ns === ns && path.split('.').length === 2 && path.endsWith(x.end))) continue;
  problems.push(`${ns}: "${path}" kullanılmıyor`);
}
/** Sunucunun döndürdüğü her hata kodunun çevirisi olmalı. */
const codes = new Set(sources.filter((x) => /apps[\\/]server/.test(x.f)).flatMap((x) => [...x.s.matchAll(/(?:AppError|conflict)\(\s*'([A-Z][A-Z0-9_]+)'/g)].map((m) => m[1] as string)));
for (const c of codes) if (!keys.has(`errors:${c}`)) problems.push(`errors: "${c}" çevrilmemiş`);

if (problems.length) {
  console.error(problems.join('\n'));
  console.error(`\n${problems.length} çeviri sorunu`);
  process.exit(1);
}
console.log(`Çeviriler tamam: ${LANGUAGES.length} dil, ${keys.size} anahtar`);
