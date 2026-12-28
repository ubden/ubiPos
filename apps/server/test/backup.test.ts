import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { createServer as tcp } from 'node:net';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { BackupView, MailView } from '@ubipos/contracts';
import { newId } from '@ubipos/core';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { mails } from '../src/integrations/mail/schema.ts';
import { Ctx } from '../src/kernel/app.ts';
import { Secrets } from '../src/kernel/secrets.ts';
import { S3, signV4 } from '../src/modules/backup/s3.ts';
import { backupTargets } from '../src/modules/backup/schema.ts';
import { expired } from '../src/modules/backup/service.ts';
import { uncPath } from '../src/modules/backup/smb.ts';
import { type Harness, harness } from './helpers.ts';

let h: Harness;
let tmp: string;
beforeAll(async () => {
  h = await harness();
  tmp = mkdtempSync(join(tmpdir(), 'qr-hedef-'));
});
afterAll(async () => {
  await h.close();
  rmSync(tmp, { recursive: true, force: true });
});

/** Yalnız testte çalışan küçük S3: yol biçimi, sayfalı liste. */
function fakeS3(): Promise<{ url: string; files: Map<string, Buffer>; server: Server; auth: string[] }> {
  const files = new Map<string, Buffer>();
  const auth: string[] = [];
  const server = createServer((req, res) => {
    const u = new URL(req.url ?? '/', 'http://x');
    const [, bucket, ...rest] = u.pathname.split('/');
    const key = decodeURIComponent(rest.join('/'));
    auth.push(req.headers.authorization ?? '');
    const parts: Buffer[] = [];
    req.on('data', (c) => parts.push(c)).on('end', () => {
      const body = Buffer.concat(parts);
      if (bucket !== 'kafe') return res.writeHead(404).end('<Error><Code>NoSuchBucket</Code></Error>');
      if (req.method === 'PUT') {
        if (createHash('sha256').update(body).digest('hex') !== req.headers['x-amz-content-sha256']) return res.writeHead(400).end('<Error><Code>XAmzContentSHA256Mismatch</Code></Error>');
        files.set(key, body);
        return res.end();
      }
      if (req.method === 'DELETE') return res.writeHead(files.delete(key) ? 204 : 404).end();
      if (key) return files.has(key) ? res.end(files.get(key)) : res.writeHead(404).end('<Error><Code>NoSuchKey</Code></Error>');
      const all = [...files.keys()].filter((k) => k.startsWith(u.searchParams.get('prefix') ?? '')).sort();
      const from = Number(u.searchParams.get('continuation-token') ?? 0);
      const page = all.slice(from, from + 2);
      res.end(`<ListBucketResult>${page.map((k) => `<Contents><Key>${k.replace(/&/g, '&amp;')}</Key><Size>${files.get(k)?.length}</Size><LastModified>2026-01-01T00:00:00.000Z</LastModified></Contents>`).join('')}<IsTruncated>${from + 2 < all.length}</IsTruncated><NextContinuationToken>${from + 2}</NextContinuationToken></ListBucketResult>`);
    });
  });
  return new Promise((r) => server.listen(0, '127.0.0.1', () => r({ url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, files, server, auth })));
}

test('S3 imzası yayımlanmış örnekle aynı', () => {
  const s = signV4({
    method: 'GET', host: 'examplebucket.s3.amazonaws.com', path: '/test.txt', query: {}, headers: { Range: 'bytes=0-9' }, payloadHash: createHash('sha256').update('').digest('hex'), region: 'us-east-1',
    accessKey: 'AKIAIOSFODNN7EXAMPLE', secretKey: 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY', now: new Date('2013-05-24T00:00:00Z'),
  });
  expect(s.authorization).toContain('Signature=f0e8bdb87c964420e857bd35b5d6ed310bd44f0170aba48dd91039c6036bdb41');
});
test('S3 istemcisi yazar, sayfa sayfa listeler, okur, siler', async () => {
  const s3 = await fakeS3();
  try {
    const c = new S3({ endpoint: s3.url, region: 'eu-central-1', bucket: 'kafe', prefix: '/çınar altı/', accessKey: 'a', pathStyle: true }, 'b');
    writeFileSync(join(tmp, 'x.bin'), 'içerik');
    for (const k of ['a&1', 'a2', 'a3', 'b1']) await c.put(k, join(tmp, 'x.bin'));
    expect([...s3.files.keys()][0]).toBe('çınar altı/a&1');
    expect((await c.list('a')).map((f) => f.key)).toEqual(['a&1', 'a2', 'a3']);
    await c.get('a2', join(tmp, 'y.bin'));
    expect(readFileSync(join(tmp, 'y.bin'), 'utf8')).toBe('içerik');
    await c.remove('a2');
    expect((await c.list('a')).length).toBe(2);
    await expect(new S3({ endpoint: s3.url, region: 'x', bucket: 'yok', prefix: '', accessKey: 'a', pathStyle: true }, 'b').list('')).rejects.toThrow('S3_NoSuchBucket');
  } finally {
    s3.server.close();
  }
});
test('ağ yolu her yazımda aynı paylaşıma gider', () => {
  for (const p of ['\\\\nas\\yedek\\kasa', 'smb://nas/yedek/kasa', '//nas/yedek/kasa/', 'nas/yedek/kasa']) expect(uncPath(p)).toEqual({ share: '\\\\nas\\yedek', path: '\\\\nas\\yedek\\kasa' });
  for (const p of ['nas', '\\\\nas', 'nas/yedek/../gizli', 'nas/ye|dek']) expect(uncPath(p)).toBeNull();
});
test('eski yedeklerden son N ve her ayın en yenisi kalır', () => {
  const names = ['20260101', '20260115', '20260131', '20260203', '20260210', '20260301', '20260302'].map((d) => `ubipos-${d}-040000-daily.db`);
  expect(expired(names, 2).map((n) => n.split('-')[1]).sort()).toEqual(['20260101', '20260115', '20260203']);
});
test('parola başka anahtarla açılmaz', () => {
  const [a, b] = ['a', 'b'].map((d) => {
    mkdirSync(join(tmp, d), { recursive: true });
    return new Secrets(join(tmp, d));
  }) as [Secrets, Secrets];
  const sealed = a.seal('parola');
  expect(sealed).not.toContain('parola');
  expect([a.open(sealed), new Secrets(join(tmp, 'a')).open(sealed), b.open(sealed), a.open('bozuk')]).toEqual(['parola', 'parola', null, null]);
});

test('yedek klasöre ve buluta gider; parola yanıtta görünmez; uzaktan geri yüklenir', async () => {
  const s3 = await fakeS3();
  try {
    const folder = { name: 'USB', kind: 'folder', config: { path: join(tmp, 'usb') } };
    const cloud = { name: 'Bulut', kind: 's3', secret: 'cok-gizli', config: { endpoint: s3.url, region: 'eu', bucket: 'kafe', prefix: 'd1', accessKey: 'a', pathStyle: true } };
    const [f, c, dead] = [newId(), newId(), newId()];
    await h.owner.post(`/backup-targets/${c}/test`, cloud);
    expect(s3.files.size).toBe(0);
    await h.owner.put(`/backup-targets/${f}`, folder);
    await h.owner.put(`/backup-targets/${c}`, cloud);
    await h.owner.put(`/backup-targets/${dead}`, { name: 'Takılı değil', kind: 'folder', config: { path: join(tmp, 'yok', 'daha-yok') } });
    // Görseller de gider.
    mkdirSync(join(h.dir, 'files'), { recursive: true });
    writeFileSync(join(h.dir, 'files', 'gorsel.webp'), 'x');
    const made = await h.owner.post('/backups');
    await h.server.app.backup.sync();
    const v = await h.owner.get<BackupView>('/backups');
    expect(JSON.stringify(v)).not.toContain('cok-gizli');
    expect(h.server.app.db.select().from(backupTargets).all().some((t) => t.secret.includes('cok-gizli'))).toBe(false);
    const by = (id: string) => v.targets.find((t) => t.id === id);
    expect([by(f)?.lastFile, by(c)?.lastFile, by(c)?.hasSecret, by(dead)?.error]).toEqual([`${made.name}.gz`, `${made.name}.gz`, true, 'FOLDER_MISSING']);
    expect(readdirSync(join(tmp, 'usb')).sort()).toEqual(['files', `${made.name}.gz`]);
    expect([...s3.files.keys()].sort()).toEqual([`d1/${made.name}.gz`, ...readdirSync(join(h.dir, 'files')).map((name) => `d1/files/${name}`)].sort());

    // Parola yazılmadan kaydedilince eskisi kalır.
    const { secret: _, ...again } = cloud;
    await h.owner.put(`/backup-targets/${c}`, again);
    const files = await h.owner.get(`/backup-targets/${c}/files`);
    expect(files.map((x: { name: string }) => x.name)).toEqual([`${made.name}.gz`]);
    rmSync(join(h.dir, 'backups', made.name));
    rmSync(join(h.dir, 'files', 'gorsel.webp'));
    await h.owner.post(`/backup-targets/${c}/restore`, { name: files[0].name, confirm: true });
    expect(existsSync(join(h.dir, 'files', 'gorsel.webp'))).toBe(true);
    expect(readFileSync(join(h.dir, 'restore.txt'), 'utf8')).toContain(made.name);
    rmSync(join(h.dir, 'restore.txt'));
    const bad = await h.owner.req('POST', `/backup-targets/${c}/test`, { ...cloud, config: { ...cloud.config, bucket: 'baska' } });
    expect([bad.status, bad.body]).toEqual([502, { error: 'BACKUP_TARGET', params: { reason: 'S3_NoSuchBucket' } }]);
  } finally {
    s3.server.close();
  }
});

/** Tek kişilik SMTP sunucusu. */
function fakeSmtp(): Promise<{ port: number; got: string[]; close: () => void }> {
  const got: string[] = [];
  const s = tcp((c) => {
    let data = false;
    let text = '';
    c.write('220 test\r\n');
    c.on('error', () => {}).on('data', (b) => {
      text += b.toString();
      for (let i = text.indexOf('\r\n'); i >= 0; i = text.indexOf('\r\n')) {
        const line = text.slice(0, i);
        text = text.slice(i + 2);
        if (data) {
          if (line === '.') {
            data = false;
            c.write('250 ok\r\n');
          } else got.push(line);
        } else if (/^EHLO/.test(line)) c.write('250-test\r\n250 AUTH PLAIN\r\n');
        else if (/^AUTH/.test(line)) c.write(Buffer.from(line.split(' ')[2] ?? '', 'base64').toString().endsWith('dogru') ? '235 ok\r\n' : '535 no\r\n');
        else if (/^DATA/.test(line)) {
          data = true;
          c.write('354 go\r\n');
        } else if (/^QUIT/.test(line)) c.end('221 bye\r\n');
        else c.write('250 ok\r\n');
      }
    });
  });
  return new Promise((r) => s.listen(0, '127.0.0.1', () => r({ port: (s.address() as AddressInfo).port, got, close: () => s.close() })));
}
test('e-posta: deneme, yanlış parola, kapalı sunucuda bekleyip sonra gitme', async () => {
  const smtp = await fakeSmtp();
  const base = { host: '127.0.0.1', port: smtp.port, security: 'none', user: 'kasa', fromAddress: 'kasa@ornek.test', fromName: '', to: ['patron@ornek.test'] };
  await h.owner.post('/mail/test', { ...base, password: 'dogru' });
  expect(smtp.got.join('\n')).toContain('To: patron@ornek.test');
  expect((await h.owner.req('POST', '/mail/test', { ...base, password: 'yanlis' })).body.error).toBe('MAIL_LOGIN');

  // Sunucu yokken yazılan e-posta sırada bekler.
  await h.owner.put('/mail', { ...base, port: 1, password: 'dogru' });
  const { app } = h.server;
  new Ctx(app).tx(() => app.mail.enqueue(new Ctx(app), { subject: 'Gün sonu', text: 'Rapor', attachments: [{ filename: 'z.txt', base64: Buffer.from('ek').toString('base64') }] }));
  await app.mail.flush();
  let v = await h.owner.get<MailView>('/mail');
  expect([v.waiting, v.lastError, v.hasPassword]).toEqual([1, 'UNREACHABLE', true]);
  expect(JSON.stringify(v)).not.toContain('dogru');
  await h.owner.put('/mail', base);
  app.db.update(mails).set({ nextTryAt: 0 }).run();
  smtp.got.length = 0;
  await app.mail.flush();
  v = await h.owner.get<MailView>('/mail');
  expect([v.waiting, v.lastError]).toEqual([0, null]);
  expect(smtp.got.join('\n')).toContain('z.txt');
  smtp.close();
});
