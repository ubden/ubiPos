import type { PrivacySettings } from '@ubipos/contracts';
import { privacyNotice } from '@ubipos/core';
import { FileText } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { api } from '../../lib/api.ts';
import { SaveBar, useDraft } from '../../lib/draft.tsx';
import { useSettings } from '../../lib/session.ts';
import { Button, Field, NumberInput, Textarea } from '../../ui/index.ts';
import { Group } from './parts.tsx';

export default function PrivacySection() {
  const { t } = useTranslation('settings');
  const { privacy, venue, country } = useSettings();
  const d = useDraft<PrivacySettings>(privacy, (v) => api.put('/settings/privacy', v));
  const v = d.value;
  const fill = () => d.patch({ noticeText: privacyNotice(country, { name: venue.legalName || venue.name, address: venue.address, phone: venue.phone, days: v.callRetentionDays }) });
  return (
    <>
      <Group title={t('privacy.calls')} hint={t('privacy.callsHint')}>
        <Field label={t('privacy.days')} className="max-w-60"><NumberInput min={1} max={3650} value={v.callRetentionDays} onChange={(callRetentionDays) => d.patch({ callRetentionDays })} /></Field>
      </Group>
      <Group title={t('privacy.notice')} hint={t('privacy.noticeHint')} action={v.noticeText ? null : <Button icon={FileText} onClick={fill}>{t('privacy.sample')}</Button>}>
        <Field label={t('privacy.text')} hint={t('privacy.check')}><Textarea rows={v.noticeText ? 18 : 5} maxLength={8000} value={v.noticeText} onChange={(e) => d.patch({ noticeText: e.target.value })} /></Field>
      </Group>
      <Group title={t('privacy.requests')} hint={t('privacy.requestsHint')}>{null}</Group>
      <SaveBar draft={d} />
    </>
  );
}
