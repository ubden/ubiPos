import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

/**
 * Dış hizmet parolaları (SMTP, S3, NAS) veritabanında şifreli durur. Anahtar ayrı dosyadadır ve yedeğe girmez:
 * yedeği ele geçiren parolaları okuyamaz, başka bilgisayara geri yüklenince parolalar yeniden yazılır.
 */
export class Secrets {
  readonly #key: Buffer;
  constructor(dataDir: string) {
    const file = join(dataDir, 'secret.key');
    if (!existsSync(file)) {
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, randomBytes(32), { mode: 0o600, flag: 'wx' });
    }
    this.#key = readFileSync(file);
    if (this.#key.length !== 32) throw new Error('secret.key bozuk');
  }
  seal(text: string): string {
    const iv = randomBytes(12);
    const c = createCipheriv('aes-256-gcm', this.#key, iv);
    const body = Buffer.concat([c.update(text, 'utf8'), c.final()]);
    return `v1.${Buffer.concat([iv, c.getAuthTag(), body]).toString('base64url')}`;
  }
  /** Anahtar değişmişse null döner; ekran parolayı yeniden ister. */
  open(sealed: string): string | null {
    if (!sealed.startsWith('v1.')) return null;
    try {
      const raw = Buffer.from(sealed.slice(3), 'base64url');
      const d = createDecipheriv('aes-256-gcm', this.#key, raw.subarray(0, 12));
      d.setAuthTag(raw.subarray(12, 28));
      return Buffer.concat([d.update(raw.subarray(28)), d.final()]).toString('utf8');
    } catch {
      return null;
    }
  }
}
/** Girişteki parola: yazılmadıysa eskisi kalır, boşsa silinir. */
export const nextSecret = (secrets: Secrets, input: string | undefined, old: string): string => (input === undefined ? old : input ? secrets.seal(input) : '');
