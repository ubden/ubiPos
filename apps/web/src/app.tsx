import { RouterProvider } from '@tanstack/react-router';
import { Component, type ReactNode, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { Login } from './features/auth/login.tsx';
import { Pair } from './features/auth/pair.tsx';
import { SecurePage } from './features/network/secure-page.tsx';
import { Setup } from './features/setup/setup.tsx';
import { setLanguage, storedLanguage } from './lib/i18n.ts';
import { connect } from './lib/live.ts';
import { standalone } from './lib/pwa.ts';
import { useBootstrap } from './lib/session.ts';
import { unlockSound } from './lib/sound.ts';
import { router } from './router.tsx';
import { ApprovalHost } from './shell/approval.tsx';
import { InstallPage, MovedPage } from './shell/install.tsx';
import { Button, ConfirmHost, Notice, Spinner, ToastHost } from './ui/index.ts';

export class Crash extends Component<{ children: ReactNode; fallback: ReactNode }, { failed: boolean }> {
  override state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  override render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}
export function CrashScreen() {
  const { t } = useTranslation();
  return <div className="grid min-h-full place-items-center p-6"><div className="max-w-md"><Notice hue="coral" title={t('common:crash.title')}>{t('common:crash.body')}</Notice><Button tone="primary" size="lg" block className="mt-4" onClick={() => location.reload()}>{t('common:crash.reload')}</Button></div></div>;
}

function Gate() {
  const { t } = useTranslation('auth');
  const { data } = useBootstrap();
  const deviceId = data?.device?.id;
  const language = data?.user?.language ?? storedLanguage() ?? data?.venue?.language;
  const userId = data?.user?.id;
  // biome-ignore lint/correctness/useExhaustiveDependencies: kişi değişince bağlantı yeni oturumla kurulur
  useEffect(() => (deviceId ? connect() : undefined), [deviceId, userId]);
  useEffect(() => {
    if (language) void setLanguage(language);
  }, [language]);
  if (!data) return <div className="grid h-full place-content-center justify-items-center gap-4 text-muted"><Spinner className="size-10" /><p>{t('connecting')}</p></div>;
  if (data.setupDone && location.pathname === '/secure') return <SecurePage />;
  if (!data.setupDone) return data.canSelfPair ? <Setup /> : <div className="grid h-full place-items-center p-6"><div className="max-w-md"><Notice title={t('setupRemote.title')}>{t('setupRemote.body')}</Notice></div></div>;
  if (location.pathname === '/install' && !standalone()) return data.device ? <InstallPage /> : <MovedPage />;
  if (!data.device) return <Pair canSelfPair={data.canSelfPair} />;
  if (!data.user && data.device.mode !== 'kitchen') return <Login key={data.users.length} data={data} />;
  return <RouterProvider router={router} />;
}
export function App() {
  useEffect(() => {
    window.addEventListener('pointerdown', unlockSound);
    return () => window.removeEventListener('pointerdown', unlockSound);
  }, []);
  return <><Crash fallback={<CrashScreen />}><Gate /></Crash><ApprovalHost /><ConfirmHost /><ToastHost /></>;
}
