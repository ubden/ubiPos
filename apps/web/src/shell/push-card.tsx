import { Link } from '@tanstack/react-router';
import { BellRing, Download, ShieldCheck } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { api } from '../lib/api.ts';
import { useCommand } from '../lib/hooks.ts';
import { type PushState, pushOff, pushOn, pushState, standalone, useInstall } from '../lib/pwa.ts';
import { useBootstrap } from '../lib/session.ts';
import { toast } from '../lib/toast.ts';
import { Button, Card, Switch } from '../ui/index.ts';

/** Uygulama olarak kurma ve kilitli ekran bildirimi. Cihazda yapılacak bir şey yoksa hiç görünmez. */
export function PushCard() {
  const { t } = useTranslation();
  const boot = useBootstrap().data;
  const prompt = useInstall((s) => s.prompt);
  const [state, setState] = useState<PushState | null>(null);
  const read = () => void pushState().then(setState);
  useEffect(read, []);
  const change = useCommand((on: boolean) => (on ? pushOn() : pushOff()), { onDone: read });
  const test = useCommand(() => api.post('/push/test'), { onDone: () => toast(t('push.sent')) });
  const wantsSecure = state === 'insecure' && !!boot?.securePort;
  const push = boot?.push && state && state !== 'insecure' && state !== 'unsupported';
  if (!wantsSecure && !push && !(prompt && !standalone())) return null;
  return (
    <Card className="space-y-4 p-5">
      {wantsSecure ? <><p className="text-pretty">{t('push.secureFirst')}</p><Link to={'/secure' as never} reloadDocument className="flex h-12 items-center justify-center gap-2 rounded-ctl border border-line-strong font-semibold hover:bg-sunk"><ShieldCheck aria-hidden className="size-5" />{t('push.secureGo')}</Link></> : null}
      {prompt && !standalone() ? <Button block size="lg" icon={Download} onClick={() => void prompt.prompt()}>{t('push.install')}</Button> : null}
      {!push ? null : state === 'install' ? <p className="text-pretty">{t('push.iosInstall')}</p> : state === 'denied' ? <p className="text-pretty">{t('push.denied')}</p> : (
        <>
          <Switch label={t('push.title')} hint={t('push.hint')} checked={change.isPending ? change.variables : state === 'on'} onChange={(on) => change.mutate(on)} />
          {state === 'on' ? <Button icon={BellRing} busy={test.isPending} onClick={() => test.mutate()}>{t('push.test')}</Button> : null}
        </>
      )}
    </Card>
  );
}
