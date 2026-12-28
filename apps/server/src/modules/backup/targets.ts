import { constants } from 'node:fs';
import { access, copyFile, mkdir, readdir, rename, rm, stat, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { type RemoteFile, S3, type S3Config } from './s3.ts';
import { connectShare, uncPath } from './smb.ts';

/** Uzak kopyanın yazıldığı yer. Anahtarlar "/" ile ayrılır: "qradisyon-….db.gz", "files/<ad>". */
export interface Store {
  put: (key: string, file: string) => Promise<void>;
  get: (key: string, dest: string) => Promise<void>;
  list: (prefix: string) => Promise<RemoteFile[]>;
  remove: (key: string) => Promise<void>;
  close: () => Promise<void>;
}

/** Kapalı NAS'a dosya işlemi dakikalarca bekleyebilir; süre dolunca vazgeçilir. */
const within = <T>(p: Promise<T>, ms: number): Promise<T> => {
  let timer: NodeJS.Timeout;
  return Promise.race([p, new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error('TIMEOUT')), ms);
  })]).finally(() => clearTimeout(timer));
};

function folderStore(root: string, close: Store['close'] = async () => {}): Store {
  const at = (key: string) => join(root, ...key.split('/'));
  return {
    put: async (key, file) => {
      const dest = at(key);
      await within(mkdir(dirname(dest), { recursive: true }), 20_000);
      // Yarım kalan kopya gerçek yedek sanılmasın diye ad en son verilir.
      await within(copyFile(file, `${dest}.part`), 30 * 60_000);
      if ((await stat(`${dest}.part`)).size !== (await stat(file)).size) throw new Error('COPY_INCOMPLETE');
      await rename(`${dest}.part`, dest);
    },
    get: (key, dest) => within(copyFile(at(key), dest), 30 * 60_000),
    list: async (prefix) => {
      const sub = prefix.includes('/') ? prefix.slice(0, prefix.lastIndexOf('/') + 1) : '';
      const dir = at(sub || '.');
      const names = await within(readdir(dir, { withFileTypes: true }), 20_000).catch((e: NodeJS.ErrnoException) => {
        if (e.code === 'ENOENT') return [];
        throw e;
      });
      const files = names.filter((n) => n.isFile() && !n.name.endsWith('.part') && `${sub}${n.name}`.startsWith(prefix));
      return Promise.all(files.map(async (n) => {
        const s = await stat(join(dir, n.name));
        return { key: `${sub}${n.name}`, size: s.size, at: Math.round(s.mtimeMs) };
      }));
    },
    remove: (key) => rm(at(key), { force: true }),
    close,
  };
}

export interface TargetRow { kind: 'folder' | 'smb' | 's3'; config: unknown }
export async function openStore(t: TargetRow, secret: string): Promise<Store> {
  if (t.kind === 's3') {
    const s3 = new S3(t.config as S3Config, secret);
    return { put: (k, f) => s3.put(k, f), get: (k, d) => s3.get(k, d), list: (p) => s3.list(p), remove: (k) => s3.remove(k), close: async () => {} };
  }
  const { path, user = '' } = t.config as { path: string; user?: string };
  if (t.kind === 'folder') {
    try {
      // Takılı olmayan USB belleğin yerine sistem diskinde klasör açılmasın: kök yoksa durulur.
      await stat(path).catch(() => stat(dirname(path)));
      await mkdir(path, { recursive: true });
      await access(path, constants.W_OK);
      // Windows'ta W_OK izinlere bakmaz; yazılabildiği ancak yazarak anlaşılır.
      const probe = join(path, `.qradisyon-${process.pid}`);
      await writeFile(probe, '');
      await rm(probe, { force: true });
    } catch (e) {
      // Hizmet kendi hesabıyla çalışır: Masaüstü ve Belgeler gibi kişiye ait klasörleri göremez.
      if (['EPERM', 'EACCES'].includes((e as NodeJS.ErrnoException).code ?? '')) throw new Error('FOLDER_DENIED');
      throw e;
    }
    return folderStore(path);
  }
  const unc = uncPath(path);
  if (!unc) throw new Error('SMB_PATH');
  const close = await connectShare(unc.share, user, secret);
  try {
    await within(mkdir(unc.path, { recursive: true }), 20_000);
  } catch (e) {
    await close();
    throw e;
  }
  return folderStore(unc.path, close);
}

/** Ekranda çevirisi olan kısa hata kodu. */
export function targetError(e: unknown): string {
  const { message = '', code = '' } = e as { message?: string; code?: string };
  if (/^(S3|SMB|FOLDER|COPY|SECRET)_/.test(message)) return message;
  if (message === 'TIMEOUT' || code === 'ETIMEDOUT') return 'TIMEOUT';
  if (code === 'ENOTFOUND' || code === 'ECONNREFUSED' || code === 'EHOSTUNREACH' || code === 'ECONNRESET' || code === 'EAI_AGAIN' || code === 'ENETUNREACH') return 'UNREACHABLE';
  if (code === 'EACCES' || code === 'EPERM') return 'DENIED';
  if (code === 'ENOSPC') return 'DISK_FULL';
  if (code === 'ENOENT') return 'FOLDER_MISSING';
  if (/certificate|self.signed|CERT_/i.test(`${message} ${code}`)) return 'CERTIFICATE';
  return code || message.slice(0, 120) || 'UNKNOWN';
}
