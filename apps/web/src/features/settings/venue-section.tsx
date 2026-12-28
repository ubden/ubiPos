import type { VenueSettings } from '@ubipos/contracts';
import { VENUE_TYPES } from '@ubipos/core';
import { LANGUAGES } from '@ubipos/i18n';
import { useTranslation } from 'react-i18next';
import { api } from '../../lib/api.ts';
import { SaveBar, useDraft } from '../../lib/draft.tsx';
import { useSettings } from '../../lib/session.ts';
import { Field, ImagePicker, Input, Select, Textarea } from '../../ui/index.ts';
import { Group, Two } from './parts.tsx';

export default function VenueSection() {
  const { t } = useTranslation('settings');
  const { venue, country } = useSettings();
  const d = useDraft<VenueSettings>(venue, (v) => api.put('/settings/venue', v));
  const v = d.value;
  const text = (key: 'name' | 'legalName' | 'phone' | 'website' | 'taxOffice' | 'taxNumber', extra: object = {}) => <Field label={t(`venue.${key}`)}><Input value={v[key]} maxLength={200} onChange={(e) => d.patch({ [key]: e.target.value })} {...extra} /></Field>;
  return (
    <>
      <Group title={t('venue.identity')}>
        <Two>
          {text('name')}
          <Field label={t('setup:venue.type')} hint={t('venue.typeHint')}><Select value={v.venueType} onChange={(venueType) => d.patch({ venueType })} options={VENUE_TYPES.map((x) => ({ value: x, label: t(`setup:venue.types.${x}`) }))} /></Field>
          {text('phone', { type: 'tel', inputMode: 'tel' })}
          {text('website', { inputMode: 'url' })}
        </Two>
        <ImagePicker label={t('venue.logo')} value={v.logoId} onChange={(logoId) => d.patch({ logoId })} />
      </Group>
      <Group title={t('venue.legal')} hint={t('venue.legalHint')}>
        {text('legalName')}
        <Field label={t('venue.address')}><Textarea rows={2} maxLength={400} value={v.address} onChange={(e) => d.patch({ address: e.target.value })} /></Field>
        <Two>{text('taxOffice')}{text('taxNumber')}</Two>
      </Group>
      <Group title={t('venue.running')}>
        <Two>
          <Field label={t('venue.language')} hint={t('venue.languageHint')}><Select value={v.language} onChange={(language) => d.patch({ language })} options={LANGUAGES.map((l) => ({ value: l.code, label: l.name }))} /></Field>
          <Field label={t('venue.dayStart')} hint={t('venue.dayStartHint')}>
            <Input type="time" className="num" value={`${String(Math.floor(v.dayStartMinutes / 60)).padStart(2, '0')}:${String(v.dayStartMinutes % 60).padStart(2, '0')}`}
              onChange={(e) => { const [h = 0, m = 0] = e.target.value.split(':').map(Number); d.patch({ dayStartMinutes: Math.min(720, h * 60 + m) }); }} />
          </Field>
        </Two>
        <p className="text-[15px] text-muted">{t('venue.country', { country: t(`setup:language.${country}`) })}</p>
      </Group>
      <SaveBar draft={d} invalid={!v.name.trim()} />
    </>
  );
}
