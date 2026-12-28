import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer as http, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { UpdateView } from '@ubipos/contracts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { assetFor, assetName, download, latestRelease, newer } from '../src/modules/updates/release.ts';
import { UpdateService } from '../src/modules/updates/service.ts';
import { harness } from './helpers.ts';

const bytes = Buffer.from('kurulum dosyası');
const sha = createHash('sha256').update(bytes).digest('hex');
let web: Server;
let base = '';
let answer: { status: number; body: unknown } = { status: 200, body: {} };
const release = (tag: string, more: Record<string, unknown> = {}) => ({
  tag_name: tag, body: '## Yenilikler\n- Hızlandı', html_url: `${base}/sayfa`, published_at: '2026-12-29T10:00:00Z', draft: false, prerelease: false,
  assets: [{ name: assetName(tag.slice(1)), browser_download_url: `${base}/dosya`, size: bytes.length, digest: `sha256:${sha}` }], ...more,
});
beforeAll(async () => {
  web = http((req, res) => {
    if (req.url === '/dosya') return void res.end(bytes);
    res.statusCode = answer.status;
    res.end(JSON.stringify(answer.body));
  });
  await new Promise<void>((r) => web.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${(web.address() as AddressInfo).port}`;
});
afterAll(() => void web.close());
const source = () => ({ api: `${base}/son`, files: `${base}/` });

describe('sürüm karşılaştırma', () => {
  it('yalnız daha yenisini yeni sayar', () => {
    expect(newer('0.10.0', '0.9.9')).toBe(true);
    expect(newer('v1.0.0', '0.9.9')).toBe(true);
    expect(newer('0.2.0', '0.2.0')).toBe(false);
    expect(newer('0.1.9', '0.2.0')).toBe(false);
    expect(newer('0.3.0-beta', '0.2.0')).toBe(false);
    expect(newer('bozuk', '0.2.0')).toBe(false);
  });
  it('her sistemin dosya adı ayrıdır', () => {
    expect(assetName('1.2.3', 'win32', 'x64')).toBe('ubiPos-Setup-1.2.3.exe');
    expect(assetName('1.2.3', 'linux', 'arm64')).toBe('ubiPos-1.2.3-linux-arm64.tar.gz');
    expect(assetName('1.2.3', 'darwin', 'arm64')).toBe('ubiPos-1.2.3-mac-arm64.tar.gz');
  });
});

describe('sürüm bilgisi ve indirme', () => {
  it('özeti olmayan veya başka yerden inen dosyayı saymaz', async () => {
    answer = { status: 200, body: release('v9.0.0') };
    expect(assetFor((await latestRelease(source()))!)?.sha256).toBe(sha);
    answer.body = release('v9.0.0', { assets: [{ name: assetName('9.0.0'), browser_download_url: `${base}/dosya`, size: 1, digest: null }] });
    expect(assetFor((await latestRelease(source()))!)).toBeUndefined();
    answer.body = release('v9.0.0');
    expect(assetFor((await latestRelease({ ...source(), files: 'https://github.com/ubden/ubiPos/releases/download/' }))!)).toBeUndefined();
    answer.body = release('v9.0.0', { prerelease: true });
    expect(await latestRelease(source())).toBeNull();
  });
  it('dosyanın özeti tutmazsa bırakmaz', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'ubi-gunc-'));
    const file = join(dir, 'a');
    const asset = { name: 'a', url: `${base}/dosya`, size: bytes.length, sha256: sha };
    await download(asset, file);
    expect(readFileSync(file)).toEqual(bytes);
    await expect(download({ ...asset, sha256: '0'.repeat(64) }, file)).rejects.toThrow('özeti');
    await expect(download({ ...asset, size: 3 }, file)).rejects.toThrow('büyük');
    expect(() => readFileSync(file)).toThrow();
    rmSync(dir, { recursive: true });
  });
});

describe('güncelleme ekranı', () => {
  it('yeni sürümü haber verir, internet yoksa hata çıkarmaz, elle kurulanı kurmaya kalkmaz', async () => {
    const h = await harness();
    writeFileSync(join(h.dir, 'update-source.json'), JSON.stringify(source()));
    try {
      const app = h.server.app;
      app.updates = new UpdateService({ ...app, config: { ...app.config, resourceDir: h.dir } });
      app.updates.start();
      answer = { status: 200, body: release('v99.0.0') };
      const found = (await h.owner.post('/updates/check', {})) as UpdateView;
      expect(found).toMatchObject({ way: 'source', release: { version: '99.0.0' }, error: null, check: true, auto: true });
      expect((await h.owner.req('POST', '/updates/install', {})).status).toBe(409);
      answer = { status: 500, body: {} };
      const again = (await h.owner.post('/updates/check', {})) as UpdateView;
      expect(again).toMatchObject({ error: 'offline', release: { version: '99.0.0' } });
      await h.owner.put('/updates/settings', { check: false, auto: false });
      expect(await h.owner.get('/updates')).toMatchObject({ check: false, auto: false });
      // Yeni sürümle açılınca denetim kaydına geçer.
      app.settings.set('updateState', { ...app.settings.get('updateState'), version: '0.0.1' });
      app.updates.stop();
      app.updates.start();
      app.updates.stop();
      const log = (await h.owner.get('/audit?action=system.update')) as { action: string; details: unknown }[];
      expect(log[0]).toMatchObject({ action: 'system.update', details: { from: '0.0.1', to: app.config.version } });
    } finally {
      await h.close();
    }
  });
});
