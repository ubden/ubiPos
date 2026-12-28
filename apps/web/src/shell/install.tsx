import { Download, EllipsisVertical, Share, ShieldCheck, Smartphone, SquarePlus, X } from 'lucide-react';
import { type ReactNode, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { api } from '../lib/api.ts';
import { useStored } from '../lib/hooks.ts';
import { platform, useInstall, useInstallWay } from '../lib/pwa.ts';
import { useBootstrap } from '../lib/session.ts';
import { Button, Card, IconButton, Loading, Notice, PoweredBy, Step } from '../ui/index.ts';

const WAIT = 30 * 86_400_000;
const useWay = () => useInstallWay(useBootstrap().data?.securePort);
/** Tarayıcı soruyu kendisi sorabiliyorsa hemen sorar, yoksa adımları gösterir. */
function go(): void {
  const { prompt } = useInstall.getState();
  if (prompt) void prompt.prompt();
  else location.assign('/install');
}

/** Telefonda, uygulama kurulana ya da kapatılana kadar üstte durur. */
export function InstallBar() {
  const { t } = useTranslation();
  const way = useWay();
  const [closed, setClosed] = useStored('qa-install-later', 0);
  if (platform() === 'desktop' || way === 'installed' || way === 'none' || Date.now() - closed < WAIT) return null;
  return (
    <div className="no-print flex shrink-0 items-center gap-2 border-b border-line bg-card pl-4 lg:hidden">
      <Smartphone aria-hidden className="size-5 shrink-0 text-primary-text" />
      <span className="min-w-0 flex-1 truncate text-[15px] font-medium">{t('install.bar')}</span>
      <button type="button" onClick={go} className="min-h-11 shrink-0 px-3 font-bold text-primary-text">{t('install.go')}</button>
      <IconButton icon={X} label={t('install.later')} onClick={() => setClosed(Date.now())} />
    </div>
  );
}

/** "Daha fazla" ekranındaki kurulum kartı; üstteki şerit kapatılsa da durur. */
export function InstallCard() {
  const { t } = useTranslation();
  const way = useWay();
  // Güvenli bağlantı gerekiyorsa bildirim kartı zaten oraya götürür.
  if (way === 'installed' || way === 'none' || way === 'secure') return null;
  return (
    <Card className="space-y-4 p-5">
      <div className="flex gap-3"><Smartphone aria-hidden className="mt-0.5 size-6 shrink-0" /><div><p className="font-semibold">{t('install.bar')}</p><p className="text-pretty text-muted">{t('install.body')}</p></div></div>
      <Button block size="lg" icon={Download} onClick={go}>{way === 'prompt' ? t('install.go') : t('install.how')}</Button>
    </Card>
  );
}

const MOVE = 'qa-move';
const FRESH = 9 * 60_000;
/** iPhone uygulaması ayrı bir tarayıcı gibidir. Sayfanın adresi ve manifesti, telefonu yeniden eşlemeden tanıtan kodu taşır. */
function useMove(on: boolean): boolean {
  const code = new URLSearchParams(location.search).get('pair');
  const [saved, at] = (sessionStorage.getItem(MOVE) ?? '').split(' ');
  const left = code && code === saved ? Number(at) + FRESH - Date.now() : 0;
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!on) return;
    const renew = () => {
      if (document.visibilityState !== 'visible') return;
      void api.post<{ code: string }>('/auth/move').then((m) => {
        sessionStorage.setItem(MOVE, `${m.code} ${Date.now()}`);
        location.replace(`/install?pair=${m.code}`);
      }, () => setFailed(true));
    };
    if (left <= 0) return renew();
    const id = setTimeout(renew, left);
    const back = () => Number(at) + FRESH < Date.now() && renew();
    document.addEventListener('visibilitychange', back);
    return () => {
      clearTimeout(id);
      document.removeEventListener('visibilitychange', back);
    };
  }, [on, left, at]);
  // Kod alınamazsa da kurulabilir; uygulama ilk açılışta cihaz kodunu sorar.
  return !on || left > 0 || failed;
}

function Frame({ title, children }: { title: string; children: ReactNode }) {
  const { t } = useTranslation();
  return (
    <main className="h-full overflow-y-auto">
      <div className="mx-auto flex min-h-full max-w-lg flex-col p-5 pb-8">
        <img src="/icon-192.png" alt="" width={64} height={64} className="rounded-card" />
        <h1 className="mt-4 text-2xl font-extrabold tracking-[-0.01em] text-balance">{title}</h1>
        {children}
        <Button tone="ghost" size="lg" block className="mt-6" onClick={() => location.assign('/')}>{t('install.toApp')}</Button>
        <PoweredBy className="mt-auto pt-6 text-muted" />
      </div>
    </main>
  );
}
const Sign = ({ icon: Icon }: { icon: typeof Share }) => <Icon aria-hidden className="ml-2 inline size-6 align-[-5px] text-primary-text" />;

/** /install: telefona kurma adımları. Eşlenmiş cihazda, giriş yapmadan da açılır. */
export function InstallPage() {
  const { t } = useTranslation();
  const way = useWay();
  const ready = useMove(way === 'ios');
  if (!ready) return <Loading />;
  if (way === 'installed' || way === 'none') return <Frame title={t('install.doneTitle')}><p className="mt-2 text-pretty">{t('install.doneBody')}</p></Frame>;
  return (
    <Frame title={t('install.title')}>
      <p className="mt-2 text-pretty text-muted">{t('install.body')}</p>
      {way === 'prompt' ? <Button tone="primary" size="lg" block icon={Download} className="mt-6" onClick={go}>{t('install.go')}</Button> : null}
      {way === 'secure' ? <><p className="mt-5 text-pretty">{t('install.secure')}</p><Button tone="primary" size="lg" block icon={ShieldCheck} className="mt-4" onClick={() => location.assign('/secure')}>{t('push.secureGo')}</Button></> : null}
      {way === 'ios' ? (
        <ol className="mt-3 divide-y divide-line">
          <Step n={1}>{t('install.ios.share')}<Sign icon={Share} /></Step>
          <Step n={2}>{t('install.ios.add')}<Sign icon={SquarePlus} /></Step>
          <Step n={3}>{t('install.ios.confirm')}</Step>
          <Step n={4}>{t('install.ios.open')}</Step>
        </ol>
      ) : null}
      {way === 'menu' ? (
        <ol className="mt-3 divide-y divide-line">
          <Step n={1}>{t('install.menu.open')}<Sign icon={EllipsisVertical} /></Step>
          <Step n={2}>{t('install.menu.pick')}</Step>
          <Step n={3}>{t('install.menu.start')}</Step>
        </ol>
      ) : null}
    </Frame>
  );
}

/** Uygulama telefonun yerini aldıktan sonra Safari'de açık kalan sekme. */
export function MovedPage() {
  const { t } = useTranslation();
  return (
    <main className="grid h-full place-items-center p-6">
      <div className="max-w-md space-y-4"><Notice hue="green" title={t('install.doneTitle')}>{t('install.movedBody')}</Notice><Button block onClick={() => location.assign('/')}>{t('install.again')}</Button></div>
    </main>
  );
}
