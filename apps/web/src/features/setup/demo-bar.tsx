import type { Bootstrap } from '@ubipos/contracts';
import { FlaskConical } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { api } from '../../lib/api.ts';
import { useCommand } from '../../lib/hooks.ts';
import { useCan } from '../../lib/session.ts';
import { Button, Modal } from '../../ui/index.ts';

const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));
/** Sunucu yeniden açılana kadar sorar; kurulum ekranı hazır olunca sayfa baştan yüklenir. */
async function startFresh(): Promise<void> {
  await api.post('/setup/fresh');
  for (let i = 0; i < 60; i++) {
    await pause(1000);
    const boot = await api.get<Bootstrap>('/bootstrap').catch(() => null);
    if (boot && !boot.setupDone) break;
  }
  localStorage.removeItem('qa-user');
  location.assign(import.meta.env.BASE_URL);
}

/** Demo açıkken her ekranda durur; işletme sahibi buradan gerçek kuruluma geçer. */
export function DemoBar() {
  const { t } = useTranslation('setup');
  const can = useCan('settings.manage');
  const [open, setOpen] = useState(false);
  const fresh = useCommand(startFresh);
  return (
    <>
      <div className="no-print flex shrink-0 items-center justify-center gap-3 bg-amber px-4 text-sm text-[#14202b]">
        <FlaskConical aria-hidden className="size-4 shrink-0" /><span className="truncate py-1"><b>{t('demoBar.title')}</b><span className="max-md:hidden"> {t('demoBar.body')}</span></span>
        {can ? <button type="button" onClick={() => setOpen(true)} className="min-h-11 shrink-0 px-2 font-bold underline underline-offset-2 lg:min-h-8">{t('demoBar.leave')}</button> : null}
      </div>
      <Modal open={open} onClose={() => !fresh.isPending && setOpen(false)} title={t('demoBar.askTitle')} size="sm"
        footer={<><Button disabled={fresh.isPending} onClick={() => setOpen(false)}>{t('demoBar.stay')}</Button><Button tone="primary" busy={fresh.isPending} onClick={() => fresh.mutate()}>{t('demoBar.leave')}</Button></>}>
        <p className="text-pretty">{t('demoBar.askBody')}</p>
      </Modal>
    </>
  );
}
