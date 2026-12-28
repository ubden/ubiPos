import { LANGUAGES } from '@ubipos/i18n';
import { useTranslation } from 'react-i18next';
import { useSession } from '../../lib/session.ts';
import { Field, Input, Switch, Textarea } from '../../ui/index.ts';
import type { Tab } from './draft.ts';

export function Content({ d, set }: Tab) {
  const { t } = useTranslation('qrmenu');
  const { venue } = useSession();
  const main = LANGUAGES.find((l) => l.code === venue.language);
  return (
    <div className="grid gap-7">
      <section className="grid gap-3">
        <h2 className="text-lg font-bold">{t('welcome.title')}</h2>
        <Field label={main?.name ?? t('welcome.title')}><Textarea rows={2} maxLength={300} value={d.welcome} placeholder={t('welcome.placeholder')} onChange={(e) => set({ welcome: e.target.value })} /></Field>
        {LANGUAGES.filter((l) => l.code !== main?.code).map((l) => (
          <Field key={l.code} label={l.name}><Textarea rows={2} maxLength={300} lang={l.code} value={d.welcomeTranslations[l.code] ?? ''} placeholder={d.welcome} onChange={(e) => set({ welcomeTranslations: { ...d.welcomeTranslations, [l.code]: e.target.value } })} /></Field>
        ))}
      </section>
      <section>
        <h2 className="mb-1 text-lg font-bold">{t('show.title')}</h2>
        <Switch checked={d.showImages} onChange={(showImages) => set({ showImages })} label={t('show.images')} />
        <Switch checked={d.showPrices} onChange={(showPrices) => set({ showPrices })} label={t('show.prices')} hint={d.showPrices ? undefined : t('show.noPrices')} />
      </section>
      <section className="grid gap-3">
        <Switch checked={d.showWifi} onChange={(showWifi) => set({ showWifi })} label={t('wifi.show')} hint={t('wifi.hint')} />
        {d.showWifi ? (
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label={t('wifi.name')}><Input maxLength={60} value={d.wifiName} onChange={(e) => set({ wifiName: e.target.value })} /></Field>
            <Field label={t('wifi.password')}><Input maxLength={60} autoComplete="off" value={d.wifiPassword} onChange={(e) => set({ wifiPassword: e.target.value })} /></Field>
          </div>
        ) : null}
      </section>
      <section className="grid gap-3">
        <h2 className="text-lg font-bold">{t('contact.title')}</h2>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label={t('contact.phone')}><Input type="tel" maxLength={40} value={d.phone} onChange={(e) => set({ phone: e.target.value })} /></Field>
          <Field label="Instagram"><Input maxLength={60} value={d.instagram} placeholder="cinaralti" autoCapitalize="none" onChange={(e) => set({ instagram: e.target.value })} /></Field>
          <Field label={t('contact.website')} className="sm:col-span-2"><Input type="url" maxLength={200} value={d.website} placeholder="https://" autoCapitalize="none" onChange={(e) => set({ website: e.target.value })} /></Field>
        </div>
      </section>
    </div>
  );
}
