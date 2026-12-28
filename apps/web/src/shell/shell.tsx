import { useQuery } from '@tanstack/react-query';
import { type ErrorComponentProps, Link, Outlet, useNavigate, useRouterState } from '@tanstack/react-router';
import clsx from 'clsx';
import { CloudOff, Ellipsis, FileQuestion, GraduationCap, LockKeyhole, Printer, ShieldX } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { api } from '../lib/api.ts';
import { useLink } from '../lib/live.ts';
import { pushOn, pushState, useAwake } from '../lib/pwa.ts';
import { lock, useSession, useSettings } from '../lib/session.ts';
import { useNewVersion } from '../lib/updates.ts';
import { Avatar, Button, Empty, Notice } from '../ui/index.ts';
import { DemoBar } from '../features/setup/demo-bar.tsx';
import { LiveAlerts } from './alerts.tsx';
import { InstallBar } from './install.tsx';
import { MOBILE, NAV, type NavItem } from './nav.ts';

export function useNav(): NavItem[] {
  const { can } = useSession();
  return NAV.filter((n) => n.perms.some(can));
}
/** Basılmayı bekleyen veya takılan fişler; her ekranda aynı yerde görünür. */
export function usePrintProblems(): number {
  const { user, can } = useSession();
  // Kurye gibi yazıcıyla işi olmayan kişide sorulmaz; sunucu yetki ister ve ekrana PIN penceresi gelirdi.
  const allowed = !!user && (['settings.manage', 'billing.pay', 'kitchen.view'] as const).some(can);
  return useQuery({ queryKey: ['printing', 'problems'], queryFn: () => api.get<unknown[]>('/print-jobs?problems=1'), enabled: allowed }).data?.length ?? 0;
}

export function Shell() {
  const { t } = useTranslation();
  const { user, device, venue } = useSession();
  const nav = useNav();
  const path = useRouterState({ select: (s) => s.location.pathname });
  const fromDelivery = useRouterState({ select: (s) => (s.location.search as { from?: string }).from === 'delivery' });
  const problems = usePrintProblems();
  const fresh = useNewVersion();
  const go = useNavigate();
  const full = device.mode === 'kitchen' && !user;
  useAwake(device.mode !== 'waiter');
  // Aynı telefonda kişi değişince bildirim yeni kişiye döner.
  useEffect(() => {
    if (user?.id) void pushState().then((s) => (s === 'on' ? pushOn() : undefined)).catch(() => {});
  }, [user?.id]);
  const mobile = MOBILE.map((k) => nav.find((n) => n.key === k)).filter((n) => !!n).slice(0, 4);
  // Sipariş ekranında alt çubuk yerini "gönder" düğmesine bırakır.
  const hideMobileNav = /^\/order\//.test(path) || full;
  const active = (to: string) => path === to || path.startsWith(`${to}/`) || (to === '/cash' && ['/bills', '/day'].includes(path)) || (to === (fromDelivery ? '/delivery' : '/floor') && path.startsWith('/order/'));
  return (
    <div className="flex h-full flex-col lg:flex-row">
      {full ? null : (
        <nav aria-label={t('nav.main')} className="no-print hidden w-[94px] shrink-0 flex-col bg-rail text-rail-text lg:flex">
          <div className="no-bar flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto p-1.5">
            {nav.map((n) => (
              <Link key={n.to} to={n.to as never} aria-current={active(n.to) ? 'page' : undefined}
                className={clsx('relative flex max-h-[62px] min-h-[46px] flex-1 basis-0 flex-col items-center justify-center gap-1 rounded-ctl px-1 text-center text-[12px] leading-tight font-semibold transition-colors', active(n.to) ? 'bg-primary text-white' : 'hover:bg-white/8 hover:text-white')}>
                <n.icon aria-hidden className="size-[23px]" strokeWidth={1.9} /><span className="max-w-full truncate">{t(`nav.${n.key}`)}</span>
                {fresh && n.key === 'settings' ? <span title={t('settings:update.available', { version: fresh })} className="absolute top-1.5 right-5 size-2.5 rounded-full bg-amber" /> : null}
              </Link>
            ))}
          </div>
          <div className="flex flex-col items-center gap-1 border-t border-white/10 p-1.5">
            {problems ? (
              <Link to={'/settings/printers' as never} aria-label={t('status.printersWaiting', { count: problems })} title={t('status.printersWaiting', { count: problems })} className="relative grid h-11 w-full place-items-center rounded-ctl bg-coral text-white">
                <Printer aria-hidden className="size-6" /><span className="num absolute top-1 right-3 text-sm font-bold">{problems}</span>
              </Link>
            ) : null}
            <Link to="/me" aria-label={user?.name ?? t('more')} className="flex w-full flex-col items-center gap-1 rounded-ctl py-1.5 hover:bg-white/8">
              {user ? <Avatar name={user.name} color={user.color} size={36} /> : <Ellipsis />}
            </Link>
            {user ? <button type="button" onClick={() => void lock()} className="flex h-12 w-full flex-col items-center justify-center gap-0.5 rounded-ctl text-[12.5px] font-semibold hover:bg-white/8 hover:text-white"><LockKeyhole aria-hidden className="size-5" />{t('auth:lock')}</button> : null}
          </div>
        </nav>
      )}
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <LinkBar />
        {venue.demo ? <DemoBar /> : null}
        {hideMobileNav ? null : <InstallBar />}
        {venue.training ? (
          <button type="button" onClick={() => void go({ to: '/settings/fiscal' as never })} className="no-print flex shrink-0 items-center justify-center gap-2 bg-amber px-4 py-1 text-sm font-semibold text-[#14202b]" title={t('status.trainingBody')}>
            <GraduationCap aria-hidden className="size-4" />{t('status.training')}<span className="truncate font-normal max-md:hidden">{t('status.trainingBody')}</span>
          </button>
        ) : null}
        <main className="flex min-h-0 flex-1 flex-col"><Outlet /></main>
        {hideMobileNav ? null : (
          <nav aria-label={t('nav.main')} className="no-print safe-bottom shrink-0 border-t border-line bg-card lg:hidden">
            <div className="grid h-16 auto-cols-fr grid-flow-col">
              {mobile.map((n) => (
                <Link key={n.to} to={n.to as never} aria-current={active(n.to) ? 'page' : undefined} className={clsx('flex flex-col items-center justify-center gap-0.5 text-xs font-semibold', active(n.to) ? 'text-primary-text' : 'text-muted')}>
                  <span className={clsx('grid h-7 w-14 place-items-center rounded-full', active(n.to) && 'bg-primary-soft')}><n.icon aria-hidden className="size-[22px]" /></span>{t(`nav.${n.key}`)}
                </Link>
              ))}
              <Link to="/me" className={clsx('flex flex-col items-center justify-center gap-0.5 text-xs font-semibold', path === '/me' ? 'text-primary-text' : 'text-muted')}>
                <span className={clsx('relative grid h-7 w-14 place-items-center rounded-full', path === '/me' && 'bg-primary-soft')}><Ellipsis aria-hidden className="size-[22px]" />{problems || fresh ? <span className={clsx('absolute top-0.5 right-3 size-2.5 rounded-full', problems ? 'bg-coral' : 'bg-amber')} /> : null}</span>{t('more')}
              </Link>
            </div>
          </nav>
        )}
      </div>
      <LiveAlerts />
      {user ? <AutoLock /> : null}
    </div>
  );
}

/** Bağlantı kopunca üstte ince şerit çıkar; ekran kullanılmaya devam eder. */
function LinkBar() {
  const { t } = useTranslation();
  const state = useLink((s) => s.state);
  if (state !== 'offline') return null;
  return <div role="alert" className="no-print flex shrink-0 items-center justify-center gap-2 bg-coral px-4 py-1.5 text-[15px] font-semibold text-white"><CloudOff aria-hidden className="size-5" />{t('status.offline')}<span className="font-normal max-sm:hidden">{t('status.offlineBody')}</span></div>;
}

/** Ortak kullanılan cihazlar bir süre dokunulmayınca kilitlenir. */
function AutoLock() {
  const minutes = useSettings().orders.autoLockMinutes;
  const { device } = useSession();
  const last = useRef(Date.now());
  useEffect(() => {
    if (!minutes || device.mode === 'kitchen') return;
    const touch = () => {
      last.current = Date.now();
    };
    const id = setInterval(() => Date.now() - last.current > minutes * 60_000 && void lock(), 5000);
    window.addEventListener('pointerdown', touch);
    window.addEventListener('keydown', touch);
    return () => {
      clearInterval(id);
      window.removeEventListener('pointerdown', touch);
      window.removeEventListener('keydown', touch);
    };
  }, [minutes, device.mode]);
  return null;
}

export function NotFound() {
  const { t } = useTranslation();
  const go = useNavigate();
  return <Empty icon={FileQuestion} title={t('notFound')} action={<Button tone="primary" onClick={() => void go({ to: '/' })}>{t('back')}</Button>} />;
}
export function Forbidden() {
  const { t } = useTranslation();
  const go = useNavigate();
  return <Empty icon={ShieldX} title={t('errors:FORBIDDEN')} action={<Button tone="primary" onClick={() => void go({ to: '/' })}>{t('back')}</Button>} />;
}
export function RouteCrash({ error, reset }: ErrorComponentProps) {
  const { t } = useTranslation();
  console.error(error);
  return <div className="grid flex-1 place-items-center p-6"><div className="max-w-md"><Notice hue="coral" title={t('crash.title')}>{t('crash.body')}</Notice><Button tone="primary" size="lg" block className="mt-4" onClick={() => { reset(); location.reload(); }}>{t('crash.reload')}</Button></div></div>;
}
