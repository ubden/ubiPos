/**
 * Çeviri ekler. Girdi (stdin) bir JS nesnesidir; her yaprak [tr, en, de] sırasındadır:
 *   { stock: { title: ['Stok', 'Stock', 'Lager'], unit: { g: ['g', 'g', 'g'] } } }
 * 'unit.g' gibi noktalı anahtar da yazılabilir. Var olan dosyayla birleştirir. Çoğul için anahtarı _one ve _other ekleriyle iki kez yazın.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import vm from 'node:vm';

type Tree = { [k: string]: string | Tree };
type Source = { [k: string]: string[] | Source };
const dir = resolve(import.meta.dirname, '../packages/i18n/locales');
const LANGS = ['tr', 'en', 'de'] as const;
const input = vm.runInNewContext(`(${readFileSync(0, 'utf8')})`) as Record<string, Source>;
const pick = (s: Source, i: number, into: Tree): Tree => {
  for (const [key, v] of Object.entries(s)) {
    const dot = key.indexOf('.');
    if (dot > 0) {
      const head = key.slice(0, dot);
      if (typeof into[head] === 'string') throw new Error(`"${head}" hem metin hem grup olamaz`);
      into[head] = pick({ [key.slice(dot + 1)]: v }, i, (into[head] as Tree | undefined) ?? {});
      continue;
    }
    const k = key;
    if (Array.isArray(v)) {
      if (v.length !== LANGS.length) throw new Error(`"${k}" için ${LANGS.length} dil gerekir`);
      into[k] = v[i] as string;
    } else into[k] = pick(v, i, typeof into[k] === 'object' ? (into[k] as Tree) : {});
  }
  return into;
};
for (const [ns, source] of Object.entries(input)) {
  LANGS.forEach((l, i) => {
    const f = join(dir, l, `${ns}.json`);
    const old = existsSync(f) ? (JSON.parse(readFileSync(f, 'utf8')) as Tree) : {};
    writeFileSync(f, `${JSON.stringify(pick(source, i, old), null, 2)}\n`);
  });
  console.log(`${ns} yazıldı`);
}
