import type { CallerIdSave, CallerIdView, SourceHealth } from '@ubipos/contracts';
import { useQuery } from '@tanstack/react-query';
import { PhoneIncoming, RefreshCw } from 'lucide-react';
import { type ReactNode, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { api } from '../../lib/api.ts';
import { SaveBar, useDraft } from '../../lib/draft.tsx';
import { useFormat } from '../../lib/format.ts';
import { useCommand } from '../../lib/hooks.ts';
import { toast } from '../../lib/toast.ts';
import { Badge, Button, confirm, Failed, Field, Input, Loading, Notice, Segmented, Switch } from '../../ui/index.ts';
import type { Info } from './devices-section.tsx';
import { Group, Two } from './parts.tsx';

export default function CallerIdSection() {
  // Bağlantı durumu kendiliğinden değişir; ekran açıkken yeniden sorulur.
  const { data, error, refetch } = useQuery({ queryKey: ['settings', 'callerid'], queryFn: () => api.get<CallerIdView>('/callerid'), refetchInterval: 3000 });
  if (error && !data) return <Failed error={error} onRetry={() => void refetch()} />;
  return data ? <Sources data={data} /> : <Loading />;
}
type SourceKey = keyof CallerIdView;

/** Kaynağın durumu: çalışıyorsa tek satır, çalışmıyorsa ne yapılacağı. */
function State({ id, health }: { id: SourceKey; health: SourceHealth }) {
  const { t } = useTranslation('calls');
  const f = useFormat();
  if (health.state === 'off') return null;
  const last = health.lastAt ? <p className="mt-1 text-sm text-muted">{t('settings.last', { at: f.dateTime(health.lastAt) })}</p> : null;
  if (health.state === 'error') return <div><Notice hue="coral" title={t('settings.down')}>{t(`settings.problem.${health.code === 'REFUSED' && id === 'fritzbox' ? 'FRITZ_CLOSED' : (health.code ?? 'CLOSED')}`)}{health.code === 'AUTH' && health.detail ? <span className="block text-muted">{health.detail}</span> : null}</Notice>{last}</div>;
  return <div><Badge hue={health.state === 'ready' ? 'green' : 'amber'}>{t(`settings.state.${health.state}`)}</Badge>{health.state === 'ready' && health.detail ? <span className="ml-2 text-sm text-muted">{health.detail}</span> : null}{last}</div>;
}

function Sources({ data }: { data: CallerIdView }) {
  const { t } = useTranslation('calls');
  const [password, setPassword] = useState('');
  const d = useDraft(
    { webhook: { on: data.webhook.on }, cidshow: { on: data.cidshow.on, dllPath: data.cidshow.dllPath }, netgsm: { on: data.netgsm.on, username: data.netgsm.username }, fritzbox: { on: data.fritzbox.on, host: data.fritzbox.host }, typed: '' },
    ({ typed: _, netgsm, ...v }) => api.put('/callerid', { ...v, netgsm: { ...netgsm, ...(password ? { password } : {}) } } satisfies CallerIdSave).then(() => setPassword('')), ['settings', 'callerid']);
  const v = d.value;
  const invalid = (v.netgsm.on && (!v.netgsm.username.trim() || !(data.netgsm.hasPassword || password))) || (v.fritzbox.on && !v.fritzbox.host.trim());
  const source = (id: SourceKey, children?: ReactNode) => (
    <Group title={t(`settings.${id}.title`)} hint={t(`settings.${id}.hint`)}>
      <Switch label={t('settings.use')} checked={v[id].on} onChange={(on) => d.patch({ [id]: { ...v[id], on } })} />
      {v[id].on ? <>{children}{data[id].on ? <State id={id} health={data[id].health} /> : null}</> : null}
    </Group>
  );
  return (
    <>
      <Test />
      {source('webhook', data.webhook.on ? <HookAddress /> : <p className="text-[15px] text-muted">{t('settings.webhook.saveFirst')}</p>)}
      {data.cidshow.supported || v.cidshow.on ? source('cidshow', <><ol className="list-decimal space-y-1 pl-5 text-[15px]"><li>{t('settings.cidshow.step1')}</li><li>{t('settings.cidshow.step2')}</li><li>{t('settings.cidshow.step3')}</li></ol><Field label={t('settings.cidshow.path')}><Input value={v.cidshow.dllPath} autoComplete="off" spellCheck={false} placeholder="C:\CidShow\cid.dll" onChange={(e) => d.patch({ cidshow: { ...v.cidshow, dllPath: e.target.value.trim().replace(/^"|"$/g, '') } })} /></Field></>) : null}
      {source('netgsm', <Two><Field label={t('settings.netgsm.user')}><Input value={v.netgsm.username} autoComplete="off" onChange={(e) => d.patch({ netgsm: { ...v.netgsm, username: e.target.value.trim() } })} /></Field><Field label={t('settings.netgsm.password')} {...(data.netgsm.hasPassword ? { hint: t('settings:backup.secretKept') } : {})}><Input type="password" autoComplete="new-password" value={password} placeholder={data.netgsm.hasPassword ? '••••••••' : ''} onChange={(e) => { setPassword(e.target.value); d.patch({ typed: e.target.value ? 'x' : '' }); }} /></Field></Two>)}
      {source('fritzbox', <Field label={t('settings.fritzbox.host')} hint={t('settings.fritzbox.code')} className="sm:max-w-80"><Input value={v.fritzbox.host} autoComplete="off" spellCheck={false} placeholder="fritz.box" onChange={(e) => d.patch({ fritzbox: { ...v.fritzbox, host: e.target.value.trim() } })} /></Field>)}
      <SaveBar draft={d} invalid={invalid} />
    </>
  );
}

function Test() {
  const { t } = useTranslation('calls');
  const [number, setNumber] = useState('');
  const run = useCommand((hidden: boolean) => api.post('/callerid/test', { number: number.trim(), hidden }), { onDone: () => toast(t('settings.test.done')) });
  return (
    <Group title={t('settings.test.title')} hint={t('settings.test.hint')}>
      <div className="flex flex-wrap items-end gap-2">
        <Field label={t('settings.test.number')} className="min-w-48 flex-1"><Input type="tel" inputMode="tel" value={number} maxLength={30} placeholder={t('settings.test.any')} onChange={(e) => setNumber(e.target.value)} /></Field>
        <Button icon={PhoneIncoming} busy={run.isPending && !run.variables} onClick={() => run.mutate(false)}>{t('settings.test.run')}</Button>
        <Button tone="ghost" busy={run.isPending && run.variables} onClick={() => run.mutate(true)}>{t('settings.test.hidden')}</Button>
      </div>
    </Group>
  );
}

/** Gizli adres: telefon uygulamasına QR ile, santral paneline yazıyla aktarılır. */
function HookAddress() {
  const { t } = useTranslation('calls');
  const [from, setFrom] = useState<'phone' | 'pbx'>('phone');
  const info = useQuery({ queryKey: ['system', 'info'], queryFn: () => api.get<Info>('/system/info') });
  const address = useQuery({ queryKey: ['settings', 'callerid', 'address'], queryFn: () => api.get<{ path: string | null }>('/callerid/address') });
  const renew = useCommand(() => api.post('/callerid/address', {}), { refresh: [['settings', 'callerid']], onDone: () => toast(t('settings.webhook.renewed')) });
  if (!info.data || !address.data) return <Loading />;
  const ip = info.data.addresses[0];
  const base = ip && address.data.path ? `http://${ip}:${info.data.port}${address.data.path}` : null;
  if (!base) return <Notice hue="amber">{t('settings:devices.noNetwork')}</Notice>;
  const url = from === 'phone' ? `${base}?number=` : base;
  const ask = async () => (await confirm(t('settings.webhook.renewAsk'), { body: t('settings.webhook.renewBody'), yes: t('settings.webhook.renew') })) && renew.mutate();
  return (
    <div className="space-y-4">
      <Segmented label={t('settings.webhook.from')} value={from} onChange={setFrom} options={[{ value: 'phone', label: t('settings.webhook.phone') }, { value: 'pbx', label: t('settings.webhook.pbx') }]} />
      <div className="flex flex-wrap gap-5">
        <img src={`/api/qr.svg?text=${encodeURIComponent(url)}`} alt={t('settings.webhook.qr')} className="size-44 shrink-0 rounded-ctl bg-white p-1" />
        <div className="min-w-0 flex-1 basis-64 space-y-3">
          <ol className="list-decimal space-y-1.5 pl-5 text-[15px]">{[1, 2, 3].map((n) => <li key={n}>{t(`settings.webhook.${from}Step${n}`)}</li>)}</ol>
          <p className="num rounded-ctl bg-sunk px-3 py-2 text-[15px] break-all select-all">{url}</p>
        </div>
      </div>
      <p className="text-sm text-pretty text-muted">{t('settings.webhook.secret')}</p>
      <Button icon={RefreshCw} busy={renew.isPending} onClick={() => void ask()}>{t('settings.webhook.renew')}</Button>
    </div>
  );
}
