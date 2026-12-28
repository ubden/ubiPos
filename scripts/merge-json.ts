/** Git birleştirme sürücüsü: iki dalın çeviri dosyasına eklediği anahtarları birleştirir. Kurulum: bash scripts/git-setup.sh */
import { readFileSync, writeFileSync } from 'node:fs';

type Tree = { [k: string]: string | Tree };
const [base, ours, theirs] = process.argv.slice(2, 5).map((f) => {
  try {
    return JSON.parse(readFileSync(f, 'utf8')) as Tree;
  } catch {
    return {};
  }
}) as [Tree, Tree, Tree];
const isTree = (v: unknown): v is Tree => typeof v === 'object' && v !== null;
let clash = 0;
function merge(b: Tree, o: Tree, t: Tree, path: string): Tree {
  const out: Tree = {};
  for (const k of new Set([...Object.keys(o), ...Object.keys(t)])) {
    const [x, y, z] = [b[k], o[k], t[k]];
    if (isTree(y) && isTree(z)) out[k] = merge(isTree(x) ? x : {}, y, z, `${path}${k}.`);
    else if (y === undefined) {
      if (x === undefined) out[k] = z as string | Tree;
    } else if (z === undefined) {
      if (x === undefined) out[k] = y;
    } else if (y === z || JSON.stringify(z) === JSON.stringify(x)) out[k] = y;
    else if (JSON.stringify(y) === JSON.stringify(x)) out[k] = z;
    else {
      clash += 1;
      console.error(`çakışma: ${path}${k}`);
      out[k] = y;
    }
  }
  return out;
}
writeFileSync(process.argv[3] as string, `${JSON.stringify(merge(base, ours, theirs, ''), null, 2)}\n`);
process.exit(clash ? 1 : 0);
