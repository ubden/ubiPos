import { createHash } from 'node:crypto';
import { createWriteStream, existsSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { ReleaseView } from '@ubipos/contracts';

const API = 'https://api.github.com/repos/ubden/ubiPos/releases/latest';
const FILES = 'https://github.com/ubden/ubiPos/releases/download/';
const MAX_BYTES = 500_000_000;

export interface Asset { name: string; url: string; size: number; sha256: string }
export interface Release extends ReleaseView { assets: Asset[] }
/** Sürümün sorulduğu yer. Denemeler için program klasörüne konan dosyayla değişir; oraya yalnız bilgisayarın yöneticisi yazabilir. */
export interface Source { api: string; files: string }
export function sourceOf(home: string): Source {
  const file = join(home, 'update-source.json');
  return existsSync(file) ? (JSON.parse(readFileSync(file, 'utf8')) as Source) : { api: API, files: FILES };
}

const parts = (v: string) => /^v?(\d+)\.(\d+)\.(\d+)$/.exec(v.trim())?.slice(1).map(Number);
/** a, b'den yeni mi? Ön sürüm ve tanınmayan yazım yeni sayılmaz. */
export function newer(a: string, b: string): boolean {
  const [x, y] = [parts(a), parts(b.replace(/-.*$/, ''))];
  if (!x || !y) return false;
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return (x[i] as number) > (y[i] as number);
  return false;
}

interface GithubRelease { tag_name: string; body?: string | null; html_url: string; published_at: string; draft?: boolean; prerelease?: boolean; assets: { name: string; browser_download_url: string; size: number; digest?: string | null }[] }
/** En son yayımlanan sürüm. İsteğe işletme veya kurulum bilgisi konmaz. */
export async function latestRelease(source: Source): Promise<Release | null> {
  const res = await fetch(source.api, { headers: { accept: 'application/vnd.github+json', 'user-agent': 'ubiPos' }, signal: AbortSignal.timeout(15_000) });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const r = (await res.json()) as GithubRelease;
  if (r.draft || r.prerelease || !parts(r.tag_name)) return null;
  return {
    version: r.tag_name.replace(/^v/, ''), notes: (r.body ?? '').slice(0, 20_000), url: r.html_url, publishedAt: r.published_at,
    // Özeti bilinmeyen veya başka yerden inen dosya kullanılmaz.
    assets: r.assets.flatMap((a) => (/^sha256:[0-9a-f]{64}$/.test(a.digest ?? '') && a.browser_download_url.startsWith(source.files) ? [{ name: a.name, url: a.browser_download_url, size: a.size, sha256: (a.digest as string).slice(7) }] : [])),
  };
}
export function assetName(version: string, platform: string = process.platform, arch: string = process.arch): string {
  if (platform === 'win32') return `ubiPos-Setup-${version}.exe`;
  return `ubiPos-${version}-${platform === 'darwin' ? 'mac' : platform}-${arch}.tar.gz`;
}
export const assetFor = (r: Release): Asset | undefined => r.assets.find((a) => a.name === assetName(r.version));

/** Dosyayı indirir; boyu veya özeti tutmazsa siler. */
export async function download(a: Asset, file: string): Promise<void> {
  try {
    const res = await fetch(a.url, { headers: { 'user-agent': 'ubiPos' }, signal: AbortSignal.timeout(20 * 60_000) });
    if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`);
    const hash = createHash('sha256');
    let size = 0;
    await pipeline(Readable.fromWeb(res.body as never), async function* (chunks: AsyncIterable<Buffer>) {
      for await (const c of chunks) {
        size += c.length;
        if (size > Math.min(a.size, MAX_BYTES)) throw new Error('dosya beklenenden büyük');
        hash.update(c);
        yield c;
      }
    }, createWriteStream(file, { mode: 0o600 }));
    if (size !== a.size || hash.digest('hex') !== a.sha256) throw new Error('dosyanın özeti tutmuyor');
  } catch (e) {
    rmSync(file, { force: true });
    throw e;
  }
}
