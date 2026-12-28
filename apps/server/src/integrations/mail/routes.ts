import { zMailSave } from '@ubipos/contracts';
import { AppError } from '../../kernel/errors.ts';
import { translator } from '../../kernel/i18n.ts';
import type { Router } from '../../kernel/http.ts';
import { nextSecret } from '../../kernel/secrets.ts';
import { mailError } from './service.ts';

export function mailRoutes(r: Router): void {
  const { app } = r;
  const guard = { perm: 'settings.manage' } as const;
  r.get('/mail', guard, () => app.mail.view());
  r.put('/mail', guard, zMailSave, (ctx, { body }) => {
    const { password, ...rest } = body;
    app.settings.set('mail', { ...rest, secret: nextSecret(app.secrets, password, app.settings.get('mail').secret) });
    ctx.audit('settings.mail', 'settings', 'mail', { host: rest.host, user: rest.user, to: rest.to });
    ctx.emit('settings', 'mail');
    ctx.after(() => void app.mail.flush());
  });
  r.action('POST', '/mail/test', guard, zMailSave, async (ctx, { body }) => {
    const { password, ...rest } = body;
    const t = translator(ctx.lang, 'mail');
    try {
      await app.mail.sendNow({ to: rest.to.length ? rest.to : [rest.fromAddress], subject: t('test.subject', { venue: app.settings.get('venue').name }), text: t('test.body') }, { ...rest, secret: nextSecret(app.secrets, password, app.settings.get('mail').secret) });
    } catch (e) {
      throw new AppError(`MAIL_${mailError(e)}`, 502);
    }
    return { ok: true };
  });
}
