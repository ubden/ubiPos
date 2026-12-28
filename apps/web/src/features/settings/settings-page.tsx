import type { Permission } from '@ubipos/contracts';
import { Link, useNavigate, useParams } from '@tanstack/react-router';
import clsx from 'clsx';
import {
  Archive, BadgeInfo, ChevronRight, CreditCard, FileClock, Landmark, type LucideIcon, Mail, Network, PhoneIncoming, Printer, ReceiptText, ShieldCheck, Workflow, SlidersHorizontal, Smartphone, Store, UserRoundCog, Users,
} from 'lucide-react';
import { type ComponentType, lazy, Suspense } from 'react';
import { useTranslation } from 'react-i18next';
import { useWide } from '../../lib/hooks.ts';
import { useSession } from '../../lib/session.ts';
import { useNewVersion } from '../../lib/updates.ts';
import { Loading, Page, PageHeader } from '../../ui/index.ts';

interface Section { key: string; icon: LucideIcon; perm: Permission; view: ComponentType }
const s = (key: string, icon: LucideIcon, perm: Permission, load: () => Promise<{ default: ComponentType }>): Section => ({ key, icon, perm, view: lazy(load) });
const GROUPS: { key: string; items: Section[] }[] = [
  { key: 'business', items: [
    s('venue', Store, 'settings.manage', () => import('./venue-section.tsx')), s('receipt', ReceiptText, 'settings.manage', () => import('./receipt-section.tsx')),
    s('orders', SlidersHorizontal, 'settings.manage', () => import('./orders-section.tsx')), s('payments', CreditCard, 'settings.manage', () => import('./payments-section.tsx')),
    s('rules', Workflow, 'settings.manage', () => import('./rules-section.tsx')),
  ] },
  { key: 'people', items: [
    s('users', Users, 'users.manage', () => import('./users-section.tsx')), s('roles', UserRoundCog, 'users.manage', () => import('./roles-section.tsx')), s('devices', Smartphone, 'devices.manage', () => import('./devices-section.tsx')),
  ] },
  { key: 'hardware', items: [
    s('printers', Printer, 'settings.manage', () => import('./printers-section.tsx')), s('fiscal', Landmark, 'settings.manage', () => import('./fiscal-section.tsx')),
    s('callerid', PhoneIncoming, 'settings.manage', () => import('./callerid-section.tsx')), s('network', Network, 'settings.manage', () => import('./network-section.tsx')),
    s('mail', Mail, 'settings.manage', () => import('./mail-section.tsx')),
  ] },
  { key: 'data', items: [
    s('backup', Archive, 'system.backup', () => import('./backup-section.tsx')), s('audit', FileClock, 'audit.view', () => import('./audit-section.tsx')),
    s('privacy', ShieldCheck, 'settings.manage', () => import('./privacy-section.tsx')), s('about', BadgeInfo, 'settings.manage', () => import('./about-section.tsx')),
  ] },
];

export default function SettingsPage() {
  const { t } = useTranslation('settings');
  const { can } = useSession();
  const wide = useWide();
  const fresh = useNewVersion();
  const nav = useNavigate();
  const { section } = useParams({ strict: false }) as { section?: string };
  const groups = GROUPS.map((g) => ({ ...g, items: g.items.filter((x) => can(x.perm)) })).filter((g) => g.items.length);
  const all = groups.flatMap((g) => g.items);
  const current = all.find((x) => x.key === section) ?? (wide ? all[0] : undefined);
  const View = current?.view;
  const menu = (
    <nav aria-label={t('title')} className="space-y-5">
      {groups.map((g) => (
        <div key={g.key}>
          <p className="mb-1.5 px-3 text-sm font-semibold text-muted">{t(`group.${g.key}`)}</p>
          <ul className={clsx(!wide && 'divide-y divide-line overflow-hidden rounded-card border border-line bg-card')}>
            {g.items.map((x) => (
              <li key={x.key}>
                <Link to={`/settings/${x.key}` as never} aria-current={wide && x.key === current?.key ? 'page' : undefined}
                  ref={wide && x.key === current?.key ? (el) => el?.scrollIntoView({ block: 'nearest' }) : undefined}
                  className={clsx('flex items-center gap-3 px-3 font-semibold', wide ? ['h-11 rounded-ctl', x.key === current?.key ? 'bg-primary-soft text-primary-text' : 'hover:bg-sunk'] : 'min-h-14')}>
                  <x.icon aria-hidden className="size-5 shrink-0" /><span className="flex-1 truncate">{t(`section.${x.key}`)}</span>{fresh && x.key === 'about' ? <span title={t('update.available', { version: fresh })} className="size-2.5 shrink-0 rounded-full bg-amber" /> : null}{wide ? null : <ChevronRight aria-hidden className="size-5 text-muted" />}
                </Link>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </nav>
  );
  if (!wide && !current) return <><PageHeader title={t('title')} /><Page>{menu}</Page></>;
  return (
    <div className="flex min-h-0 flex-1">
      {wide ? <aside className="w-[248px] shrink-0 overflow-y-auto border-r border-line px-3 py-4"><h1 className="mb-4 px-3 text-[22px] font-extrabold tracking-[-0.01em]">{t('title')}</h1>{menu}</aside> : null}
      <div className="flex min-w-0 flex-1 flex-col">
        <PageHeader title={current ? t(`section.${current.key}`) : t('title')} {...(wide ? {} : { back: () => void nav({ to: '/settings' as never }) })} />
        <Page key={current?.key}><div className="max-w-4xl"><Suspense fallback={<Loading />}>{View ? <View /> : null}</Suspense></div></Page>
      </div>
    </div>
  );
}
