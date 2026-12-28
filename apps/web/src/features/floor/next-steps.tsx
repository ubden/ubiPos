import { Link } from '@tanstack/react-router';
import { BookOpen, Smartphone, UserPlus, Wallet, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useStored } from '../../lib/hooks.ts';
import { IconButton } from '../../ui/index.ts';

const STEPS = [['/cash', Wallet, 'cash'], ['/settings/users', UserPlus, 'staff'], ['/settings/devices', Smartphone, 'devices'], ['/menu', BookOpen, 'menu']] as const;

/** İlk kurulumdan sonra bir kez: satıştan önce yapılacaklar. Kapatılınca bir daha çıkmaz. */
export function NextSteps() {
  const { t } = useTranslation('floor');
  const [on, setOn] = useStored('qa-welcome', false);
  if (!on) return null;
  return (
    <section aria-label={t('next.title')} className="mx-4 mb-3 shrink-0 rounded-card border border-line bg-card py-2 pr-2 pl-4 sm:mx-6">
      <div className="flex items-center justify-between gap-3"><h2 className="font-bold">{t('next.title')}</h2><IconButton icon={X} label={t('common:close')} onClick={() => setOn(false)} /></div>
      <ul className="grid grid-cols-2 gap-2 pr-2 pb-2 lg:grid-cols-4">
        {STEPS.map(([to, Icon, key]) => <li key={key}><Link to={to as never} className="flex h-full min-h-12 items-center gap-2.5 rounded-ctl bg-sunk px-3 py-2 leading-tight font-semibold hover:bg-line"><Icon aria-hidden className="size-5 shrink-0 text-primary-text" />{t(`next.${key}`)}</Link></li>)}
      </ul>
    </section>
  );
}
