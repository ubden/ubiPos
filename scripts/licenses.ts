/** Dağıtıma giren paketlerin lisans metinleri. Tek başına çalışınca yalnız özet yazar: node scripts/licenses.ts */
import { existsSync, readdirSync, readFileSync, realpathSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { BRAND } from '../packages/core/src/brand.ts';

interface Package { name: string; version: string; license: string; url: string; text: string }
interface Manifest { name: string; version: string; license?: string | { type: string }; repository?: string | { url?: string }; homepage?: string; dependencies?: Record<string, string>; optionalDependencies?: Record<string, string> }
const root = resolve(import.meta.dirname, '..');

/** Node'un aradığı gibi: paketin kendi node_modules'ünden yukarı doğru. */
export function find(name: string, from: string): string | null {
  for (let dir = from; ; dir = dirname(dir)) {
    const p = join(dir, 'node_modules', name);
    if (existsSync(join(p, 'package.json'))) return realpathSync(p);
    if (dirname(dir) === dir) return null;
  }
}
/** `more`: depo kökündeki başka klasörler (tarayıcı demosu). */
export function collect(more: string[] = []): Package[] {
  const seen = new Map<string, Package>();
  const visit = (dir: string, own: boolean) => {
    const m = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')) as Manifest;
    if (!own) {
      const key = `${m.name}@${m.version}`;
      if (seen.has(key)) return;
      const file = readdirSync(dir).find((f) => /^(licen[cs]e|copying)/i.test(f));
      const repo = typeof m.repository === 'string' ? m.repository : m.repository?.url;
      seen.set(key, { name: m.name, version: m.version, license: typeof m.license === 'object' ? m.license.type : (m.license ?? '?'), url: (repo ?? m.homepage ?? '').replace(/^git\+/, '').replace(/\.git$/, ''), text: file ? readFileSync(join(dir, file), 'utf8').trim() : '' });
    }
    // Başka işletim sistemlerinin ikili paketleri kurulu değildir; bulunamayan atlanır.
    for (const name of Object.keys({ ...m.dependencies, ...m.optionalDependencies })) {
      const p = find(name, dir);
      if (p) visit(p, name.startsWith('@qr/'));
    }
  };
  for (const dir of ['apps/server', 'apps/web', 'apps/menu', ...more]) visit(join(root, dir), true);
  return [...seen.values()].sort((a, b) => a.name.localeCompare(b.name));
}
/** AGPL-3.0 ile birlikte dağıtılabilen lisanslar. Listede olmayan bir lisans derlemeyi durdurur. */
const FINE = /^(MIT|MIT-0|0BSD|ISC|BSD|BSD-2-Clause|BSD-3-Clause|Apache-2\.0|BlueOak-1\.0\.0|Unlicense|WTFPL|CC0-1\.0|CC-BY-4\.0|Zlib|Python-2\.0|OFL-1\.1|MPL-2\.0)$/;
export const unfit = (list: Package[]): Package[] => list.filter((p) => !p.license.replace(/[()]/g, '').split(/ OR /).some((x) => x.split(/ AND /).every((y) => FINE.test(y.trim()))));
export const notices = (list: Package[]): string => [
  `QrAdisyon ${BRAND.copyright}, ${BRAND.url}, ${BRAND.email}`,
  'QrAdisyon, GNU Affero Genel Kamu Lisansı 3.0 ile dağıtılır. Aşağıdaki açık kaynak bileşenleri kullanır.',
  'QrAdisyon is distributed under the GNU Affero General Public License 3.0. It uses the open source components below.',
  '', ...list.map((p) => `${'='.repeat(78)}\n${p.name} ${p.version} (${p.license})\n${p.url}\n\n${p.text || `Lisans metni pakette yok: ${p.license}`}\n`),
].join('\n');

if (import.meta.main) {
  const list = collect();
  const groups = Map.groupBy(list, (p) => p.license);
  for (const [license, items] of [...groups].sort((a, b) => b[1].length - a[1].length)) console.log(`${license}: ${items.length}${items.length < 8 ? ` (${items.map((p) => p.name).join(', ')})` : ''}`);
  console.log(`Metni olmayan: ${list.filter((p) => !p.text).map((p) => p.name).join(', ')}`);
  const bad = unfit(list);
  if (bad.length) {
    console.error(`Uygun olmayan lisans: ${bad.map((p) => `${p.name} (${p.license})`).join(', ')}`);
    process.exit(1);
  }
}
