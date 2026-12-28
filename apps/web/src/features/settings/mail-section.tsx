import type { MailView } from '@ubipos/contracts';
import { useQuery } from '@tanstack/react-query';
import { Send } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { api } from '../../lib/api.ts';
import { SaveBar, useDraft } from '../../lib/draft.tsx';
import { useCommand } from '../../lib/hooks.ts';
import { errorText } from '../../lib/toast.ts';
import { Button, Field, Input, Loading, Notice, NumberInput, Segmented } from '../../ui/index.ts';
import { Group, Two } from './parts.tsx';

/** Yaygın sağlayıcılar tek dokunuşla dolar. */
const PRESETS = [{ name: 'Gmail', host: 'smtp.gmail.com' }, { name: 'Outlook', host: 'smtp.office365.com' }, { name: 'Yandex', host: 'smtp.yandex.com.tr' }, { name: 'GMX', host: 'mail.gmx.net' }, { name: 'IONOS', host: 'smtp.ionos.de' }];
const PORTS = { starttls: 587, tls: 465, none: 25 } as const;

export default function MailSection() {
  const { data } = useQuery({ queryKey: ['settings', 'mail'], queryFn: () => api.get<MailView>('/mail') });
  return data ? <Mail data={data} /> : <Loading />;
}
function Mail({ data }: { data: MailView }) {
  const { t } = useTranslation('settings');
  const { hasPassword, ready: _r, waiting, lastError, ...settings } = data;
  const [password, setPassword] = useState('');
  const [to, setTo] = useState(settings.to.join(', '));
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);
  const addresses = to.split(/[\s,;]+/).filter(Boolean);
  const body = (v: typeof settings) => ({ ...v, to: addresses, ...(password ? { password } : {}) });
  const d = useDraft({ ...settings, typed: '' }, ({ typed: _, ...v }) => api.put('/mail', body(v)).then(() => setPassword('')), ['settings', 'mail']);
  const { typed: _t, ...v } = d.value;
  const patch = (p: Partial<typeof d.value>) => {
    d.patch(p);
    setResult(null);
  };
  const test = useCommand(() => api.post('/mail/test', body(v)), { onDone: () => setResult({ ok: true, text: t('mail.testOk', { to: addresses[0] ?? v.fromAddress }) }), onError: (e) => setResult({ ok: false, text: errorText(e) }) });
  const ready = !!v.host && !!v.fromAddress;
  return (
    <>
      {lastError && waiting ? <div className="mb-5"><Notice hue="amber" title={t('mail.waiting', { count: waiting })}>{t(`errors:MAIL_${lastError}`)}</Notice></div> : null}
      <Group title={t('mail.server')} hint={t('mail.serverHint')}>
        <div className="flex flex-wrap gap-2">{PRESETS.map((p) => <button key={p.host} type="button" aria-pressed={v.host === p.host} onClick={() => patch({ host: p.host, port: 587, security: 'starttls' })} className="min-h-11 rounded-ctl border border-line-strong px-4 font-semibold hover:bg-sunk aria-pressed:border-primary aria-pressed:bg-primary-soft aria-pressed:text-primary-text">{p.name}</button>)}</div>
        <Two>
          <Field label={t('mail.host')}><Input value={v.host} inputMode="url" autoComplete="off" placeholder="smtp.example.com" onChange={(e) => patch({ host: e.target.value.trim() })} /></Field>
          <Field label={t('mail.port')}><NumberInput min={1} max={65535} value={v.port} onChange={(port) => patch({ port })} /></Field>
        </Two>
        <div><p className="mb-1.5 text-sm font-semibold">{t('mail.security')}</p><Segmented label={t('mail.security')} value={v.security} onChange={(security) => patch({ security, port: PORTS[security] })} options={[{ value: 'starttls', label: 'STARTTLS' }, { value: 'tls', label: 'TLS' }, { value: 'none', label: t('mail.none') }]} />{v.security === 'none' ? <p className="mt-1.5 text-sm font-medium text-coral-text">{t('mail.noneHint')}</p> : null}</div>
        <Two>
          <Field label={t('mail.user')}><Input value={v.user} autoComplete="off" onChange={(e) => patch({ user: e.target.value, ...(v.fromAddress === v.user ? { fromAddress: e.target.value } : {}) })} /></Field>
          <Field label={t('mail.password')} hint={hasPassword ? t('backup.secretKept') : t('mail.passwordHint')}><Input type="password" autoComplete="new-password" value={password} placeholder={hasPassword ? '••••••••' : ''} onChange={(e) => { setPassword(e.target.value); patch({ typed: e.target.value ? 'x' : '' }); }} /></Field>
        </Two>
      </Group>
      <Group title={t('mail.addresses')}>
        <Two>
          <Field label={t('mail.fromAddress')}><Input type="email" value={v.fromAddress} onChange={(e) => patch({ fromAddress: e.target.value.trim() })} /></Field>
          <Field label={t('mail.fromName')} hint={t('mail.fromNameHint')}><Input value={v.fromName} maxLength={80} onChange={(e) => patch({ fromName: e.target.value })} /></Field>
        </Two>
        <Field label={t('mail.to')} hint={t('mail.toHint')}><Input value={to} inputMode="email" onChange={(e) => { setTo(e.target.value); patch({ to: e.target.value.split(/[\s,;]+/).filter(Boolean) }); }} /></Field>
      </Group>
      {result ? <div className="mb-5"><Notice hue={result.ok ? 'green' : 'coral'}>{result.text}</Notice></div> : null}
      <Button icon={Send} disabled={!ready} busy={test.isPending} onClick={() => test.mutate()}>{t('mail.test')}</Button>
      <SaveBar draft={d} />
    </>
  );
}
