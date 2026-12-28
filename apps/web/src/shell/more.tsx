import { LANGUAGES } from '@ubipos/i18n';
import { Link } from '@tanstack/react-router';
import { LockKeyhole, LogOut, Moon, Printer, Sun, SunMoon, Wifi, WifiOff } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { setLanguage } from '../lib/i18n.ts';
import { useStored } from '../lib/hooks.ts';
import { useLink } from '../lib/live.ts';
import { lock, useSession } from '../lib/session.ts';
import { setTheme, useTheme } from '../lib/theme.ts';
import { Avatar, Badge, Button, Card, Page, PageHeader, PoweredBy, Segmented, Switch } from '../ui/index.ts';
import { InstallCard } from './install.tsx';
import { PushCard } from './push-card.tsx';
import { useNav, usePrintProblems } from './shell.tsx';

/** Telefonda "Daha fazla", masaüstünde kişi menüsü. */
export default function More() {
  const { t, i18n } = useTranslation();
  const { user, device, venue } = useSession();
  const nav = useNav();
  const theme = useTheme((s) => s.theme);
  const online = useLink((s) => s.state === 'online');
  const problems = usePrintProblems();
  const [mute, setMute] = useStored('qa-mute', false);
  return (
    <>
      <PageHeader title={user?.name ?? device.name} sub={`${venue.name}, ${device.name}`}>{user ? <Avatar name={user.name} color={user.color} size={44} /> : null}</PageHeader>
      <Page className="space-y-5">
        <div className="grid grid-cols-3 gap-2.5 sm:grid-cols-4 lg:hidden">
          {nav.map((n) => <Link key={n.to} to={n.to as never} className="flex min-h-24 flex-col items-center justify-center gap-2 rounded-card border border-line bg-card p-2 text-center text-sm font-semibold active:bg-sunk"><n.icon aria-hidden className="size-7 text-primary-text" strokeWidth={1.8} />{t(`nav.${n.key}`)}</Link>)}
        </div>
        <div className="grid max-w-3xl gap-5 md:grid-cols-2">
          <Card className="space-y-4 p-5">
            <div><p className="mb-1.5 text-sm font-semibold">{t('language')}</p><Segmented label={t('language')} value={i18n.language} onChange={(l) => void setLanguage(l, true)} options={LANGUAGES.map((l) => ({ value: l.code, label: l.name }))} /></div>
            <div><p className="mb-1.5 text-sm font-semibold">{t('theme.label')}</p><Segmented label={t('theme.label')} value={theme} onChange={setTheme} options={[{ value: 'light', label: t('theme.light'), icon: Sun }, { value: 'dark', label: t('theme.dark'), icon: Moon }, { value: 'auto', label: t('theme.auto'), icon: SunMoon }]} /></div>
            <Switch label={t('sound')} checked={!mute} onChange={(on) => setMute(!on)} />
          </Card>
          <Card className="space-y-1 p-5">
            <div className="flex min-h-11 items-center justify-between gap-3"><span className="flex items-center gap-2.5 font-medium">{online ? <Wifi aria-hidden className="size-5" /> : <WifiOff aria-hidden className="size-5" />}{device.name}</span><Badge hue={online ? 'green' : 'coral'}>{online ? t('status.online') : t('status.connecting')}</Badge></div>
            <div className="flex min-h-11 items-center justify-between gap-3"><span className="flex items-center gap-2.5 font-medium"><Printer aria-hidden className="size-5" />{t('status.printers')}</span><Badge hue={problems ? 'coral' : 'green'}>{problems ? t('status.printersWaiting', { count: problems }) : t('status.printersOk')}</Badge></div>
            {user ? <div className="grid grid-cols-2 gap-2 pt-4"><Button icon={LockKeyhole} onClick={() => void lock()}>{t('auth:lock')}</Button><Button icon={LogOut} onClick={() => { localStorage.removeItem('qa-user'); void lock(); }}>{t('auth:switchUser')}</Button></div> : null}
          </Card>
          <InstallCard />
          {user ? <PushCard /> : null}
        </div>
        <PoweredBy className="text-muted" />
      </Page>
    </>
  );
}
