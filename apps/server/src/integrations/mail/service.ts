import type { MailSettings, MailView } from '@ubipos/contracts';
import { newId } from '@ubipos/core';
import { and, asc, desc, eq, lt, lte, ne, sql } from 'drizzle-orm';
import nodemailer from 'nodemailer';
import type { App, Ctx } from '../../kernel/app.ts';
import { type MailAttachment, mails } from './schema.ts';

export interface MailInput { to?: string[]; subject: string; text: string; html?: string; attachments?: MailAttachment[] }
const MAX_TRIES = 12;

/** Ekranda çevirisi olan kısa hata kodu. */
export function mailError(e: unknown): string {
  const { code = '', responseCode = 0, message = '' } = e as { code?: string; responseCode?: number; message?: string };
  if (message === 'SECRET_LOST' || message === 'NOT_READY') return message;
  if (code === 'EAUTH' || responseCode === 535) return 'LOGIN';
  if (/certificate|self.signed/i.test(message)) return 'CERTIFICATE';
  if (code === 'ETLS' || /wrong version number|SSL routines/i.test(message)) return 'SECURITY';
  if (['ECONNECTION', 'EDNS', 'ENOTFOUND', 'ECONNREFUSED', 'ETIMEDOUT', 'ESOCKET', 'EHOSTUNREACH'].includes(code)) return 'UNREACHABLE';
  if (code === 'EENVELOPE' || (responseCode >= 500 && responseCode < 600)) return 'REFUSED';
  return 'UNKNOWN';
}

export class MailService {
  readonly app: App;
  #timer: NodeJS.Timeout | null = null;
  #busy: Promise<void> | null = null;
  constructor(app: App) {
    this.app = app;
  }
  start(): void {
    this.#timer = setInterval(() => void this.flush(), 60_000);
    this.#timer.unref();
  }
  async stop(): Promise<void> {
    if (this.#timer) clearInterval(this.#timer);
    await this.#busy;
  }
  get ready(): boolean {
    const { host, fromAddress } = this.app.settings.get('mail');
    return !!host && !!fromAddress;
  }
  view(): MailView {
    const { secret, ...s } = this.app.settings.get('mail');
    const waiting = this.app.db.select({ n: sql<number>`count(*)` }).from(mails).where(eq(mails.state, 'queued')).get()?.n ?? 0;
    const last = this.app.db.select({ error: mails.error, state: mails.state }).from(mails).orderBy(desc(mails.createdAt)).limit(1).get();
    return { ...s, hasPassword: !!secret, ready: this.ready, waiting, lastError: last && last.state !== 'sent' ? last.error : null };
  }
  /** Komutla aynı işlemde sıraya girer; gönderim sonradan olur. */
  enqueue(ctx: Ctx, m: MailInput): boolean {
    const to = m.to?.length ? m.to : this.app.settings.get('mail').to;
    if (!this.ready || !to.length) return false;
    ctx.db.insert(mails).values({ id: newId(), to, subject: m.subject, text: m.text, html: m.html ?? '', attachments: m.attachments ?? [], nextTryAt: ctx.now, createdAt: ctx.now }).run();
    ctx.after(() => void this.flush());
    return true;
  }
  /** Deneme e-postası sıraya girmez; sonucu hemen söylenir. */
  async sendNow(m: MailInput, settings: MailSettings & { secret: string }): Promise<void> {
    if (!settings.host || !settings.fromAddress) throw new Error('NOT_READY');
    const pass = settings.secret ? this.app.secrets.open(settings.secret) : '';
    if (pass === null) throw new Error('SECRET_LOST');
    const transport = nodemailer.createTransport({
      host: settings.host, port: settings.port, secure: settings.security === 'tls', requireTLS: settings.security === 'starttls', ignoreTLS: settings.security === 'none',
      ...(settings.user ? { auth: { user: settings.user, pass } } : {}), connectionTimeout: 15_000, greetingTimeout: 15_000, socketTimeout: 30_000, disableFileAccess: true, disableUrlAccess: true,
    });
    try {
      await transport.sendMail({
        from: { name: settings.fromName || this.app.settings.get('venue').name, address: settings.fromAddress }, to: m.to?.length ? m.to : settings.to, subject: m.subject, text: m.text,
        ...(m.html ? { html: m.html } : {}), attachments: (m.attachments ?? []).map((a) => ({ filename: a.filename, content: Buffer.from(a.base64, 'base64') })),
      });
    } finally {
      transport.close();
    }
  }
  flush(): Promise<void> {
    this.#busy ??= this.#flush().finally(() => {
      this.#busy = null;
    });
    return this.#busy;
  }
  async #flush(): Promise<void> {
    const { db } = this.app;
    for (let n = 0; n < 20 && this.app.sqlite.open && this.ready; n++) {
      const m = db.select().from(mails).where(and(eq(mails.state, 'queued'), lte(mails.nextTryAt, Date.now()))).orderBy(asc(mails.createdAt)).limit(1).get();
      if (!m) break;
      const attempts = m.attempts + 1;
      try {
        await this.sendNow(m, this.app.settings.get('mail'));
        db.update(mails).set({ state: 'sent', attempts, sentAt: Date.now(), error: null, attachments: [] }).where(eq(mails.id, m.id)).run();
      } catch (e) {
        const error = mailError(e);
        // Adres hatasını yinelemek işe yaramaz; bağlantı ve parola hatası düzelince kendiliğinden gider.
        const give = error === 'REFUSED' || attempts >= MAX_TRIES;
        this.app.log.warn(e, 'e-posta gönderilemedi');
        db.update(mails).set({ attempts, error, state: give ? 'failed' : 'queued', nextTryAt: Date.now() + Math.min(2 ** attempts * 60_000, 4 * 3_600_000) }).where(eq(mails.id, m.id)).run();
      }
    }
    if (this.app.sqlite.open) db.delete(mails).where(and(ne(mails.state, 'queued'), lt(mails.createdAt, Date.now() - 30 * 86_400_000))).run();
  }
}
