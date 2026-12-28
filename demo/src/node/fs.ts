/** Sekmenin bellekteki dosyaları. Büyük olanlar (görsel, yazı tipi) sitede durur, ilk okunduğunda iner. */
import { notHere, refuse } from '../not-here.ts';
import { Buffer } from './buffer.ts';

type Data = Uint8Array | string;
const files = new Map<string, Uint8Array>();
const far = new Map<string, string>();
/** Dosya bir süre içeriksiz görünür: açık veritabanının baytları SQLite'ın kendi belleğindedir. */
const sizes = new Map<string, number>();
let fetchNow = (url: string): Uint8Array => {
  const x = new XMLHttpRequest();
  x.open('GET', url, false);
  x.responseType = 'arraybuffer';
  x.send();
  if (x.status !== 200) throw missing(url);
  return new Uint8Array(x.response as ArrayBuffer);
};
/** Tarayıcı dışındaki denemede siteden okumanın yerini tutar. */
export const setFetcher = (fn: typeof fetchNow): void => {
  fetchNow = fn;
};
const name = (p: unknown): string => String(p).replaceAll('\\', '/').replace(/\/{2,}/g, '/').replace(/(.)\/$/, '$1');
const missing = (n: string): Error => Object.assign(new Error(`ENOENT: ${n}`), { code: 'ENOENT' });
const bytes = (d: Data): Uint8Array => (typeof d === 'string' ? new TextEncoder().encode(d) : new Uint8Array(d));

export const putFile = (p: string, d: Data): void => void files.set(name(p), bytes(d));
export const putFar = (p: string, url: string): void => void far.set(name(p), url);
export const farUrl = (p: string): string | undefined => far.get(name(p));
/** Dosyayı verir ve bellekten bırakır; boyu görünmeye devam eder. */
export function takeFile(p: string): Uint8Array | undefined {
  const n = name(p);
  const d = files.get(n);
  if (!d) return undefined;
  files.delete(n);
  sizes.set(n, d.length);
  return d;
}
function load(p: unknown): Uint8Array {
  const n = name(p);
  const here = files.get(n);
  if (here) return here;
  const url = far.get(n);
  if (!url) throw missing(n);
  const d = fetchNow(url);
  files.set(n, d);
  return d;
}
const has = (n: string) => files.has(n) || far.has(n) || sizes.has(n);

export function readFileSync(p: unknown, enc?: BufferEncoding | { encoding?: BufferEncoding }): any {
  const b = Buffer.from(load(p));
  const e = typeof enc === 'string' ? enc : enc?.encoding;
  return e ? b.toString(e) : b;
}
export const writeFileSync = (p: string, d: Data): void => putFile(p, d);
/** Klasör, içinde dosya olunca kendiliğinden vardır. */
export const mkdirSync = (): undefined => undefined;
export const readdirSync = (p: string): string[] => {
  const dir = `${name(p)}/`;
  return [...new Set([...files.keys(), ...far.keys()].filter((f) => f.startsWith(dir)).map((f) => f.slice(dir.length).split('/')[0] as string))];
};
export const existsSync = (p: unknown): boolean => has(name(p)) || readdirSync(String(p)).length > 0;
export const statSync = (p: string): { size: number; mtimeMs: number; mtime: Date; isFile: () => boolean; isDirectory: () => boolean } => {
  const n = name(p);
  if (!has(n)) throw missing(n);
  return { size: sizes.get(n) ?? load(n).length, mtimeMs: Date.now(), mtime: new Date(), isFile: () => true, isDirectory: () => false };
};
export const rmSync = (p: string): void => {
  const n = name(p);
  for (const m of [files, far, sizes]) for (const k of m.keys()) if (k === n || k.startsWith(`${n}/`)) m.delete(k);
};
export const copyFileSync = (a: string, b: string): void => putFile(b, load(a));
export const renameSync = (a: string, b: string): void => {
  const n = name(a);
  if (sizes.has(n)) sizes.set(name(b), sizes.get(n) as number);
  else copyFileSync(a, b);
  rmSync(a);
};
export const constants = { R_OK: 4, W_OK: 2, F_OK: 0 };
export const createReadStream = refuse;
export const createWriteStream = refuse;
export const openSync = refuse;
export const closeSync = refuse;
export const fsyncSync = refuse;

/** `node:fs/promises` */
export const readFile = async (p: string, enc?: BufferEncoding) => readFileSync(p, enc);
export const writeFile = async (p: string, d: Data) => writeFileSync(p, d);
export const mkdir = async () => undefined;
export const readdir = async (p: string) => readdirSync(p);
export const rm = async (p: string) => rmSync(p);
export const rename = async (a: string, b: string) => renameSync(a, b);
export const copyFile = async (a: string, b: string) => copyFileSync(a, b);
export const stat = async (p: string) => statSync(p);
export const access = async (p: string) => {
  if (!existsSync(p)) throw missing(p);
};
export const open = async () => {
  throw notHere();
};
export default { readFileSync, writeFileSync, mkdirSync, readdirSync, existsSync, statSync, rmSync, copyFileSync, renameSync };
