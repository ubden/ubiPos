import type { NetworkSettings, NetworkView } from '@ubipos/contracts';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { api } from '../../lib/api.ts';
import { useCommand } from '../../lib/hooks.ts';
import { Badge, Loading, Notice, Switch } from '../../ui/index.ts';
import { Group } from './parts.tsx';

export default function NetworkSection() {
  const { t } = useTranslation('network');
  const { data } = useQuery({ queryKey: ['settings', 'network'], queryFn: () => api.get<NetworkView>('/network') });
  const save = useCommand((next: NetworkSettings) => api.put('/network', next), { refresh: [['settings'], ['bootstrap'], ['trust']] });
  if (!data) return <Loading />;
  const s = save.isPending && save.variables ? save.variables : data.settings;
  const [main, ...others] = data.addresses;
  // Geliştirmede sayfa başka kapıdan gelir; telefon bu ekranın açıldığı kapıyı kullanır.
  const port = location.protocol === 'http:' && location.port ? location.port : data.port;
  const secure = main ? `http://${main}:${port}/secure` : null;
  return (
    <>
      <Group title={t('address.title')} hint={t('address.hint')}>
        {main ? (
          <>
            <p className="num text-2xl font-bold break-all">http://{main}:{port}</p>
            {others.length ? <p className="text-[15px] text-muted">{t('address.others')}: <span className="num">{others.map((a) => `${a}:${port}`).join(', ')}</span></p> : null}
            <p className="text-[15px] text-pretty text-muted">{t('address.fixed')}</p>
          </>
        ) : <Notice hue="amber">{t('address.none')}</Notice>}
      </Group>
      <Group>
        <Switch label={t('https.title')} hint={t('https.hint')} checked={s.secure} onChange={(on) => save.mutate({ ...s, secure: on })} />
        {s.secure && !save.isPending ? data.state === 'on' ? (
          <div className="flex flex-wrap items-center gap-5 border-t border-line pt-4">
            {secure ? <img src={`/api/qr.svg?text=${encodeURIComponent(secure)}`} alt={t('https.qr')} className="size-40 rounded-ctl bg-white p-1" /> : null}
            <div className="min-w-0 flex-1 basis-56 space-y-2">
              <p className="font-semibold text-pretty">{t('https.scan')}</p>
              {secure ? <p className="num break-all text-muted">{secure}</p> : null}
              <p className="text-sm text-muted">{t('fingerprint')}: <span className="num font-semibold">{data.fingerprint}</span></p>
            </div>
          </div>
        ) : <Notice hue="coral" title={t('https.failed')}>{t(data.state === 'port_busy' ? 'https.busy' : 'https.failedBody', { port: data.securePort })}</Notice> : null}
      </Group>
      <Group>
        <Switch label={t('push.title')} hint={t('push.hint')} checked={s.push} onChange={(on) => save.mutate({ ...s, push: on })} />
        {s.push ? <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4"><p className="text-pretty">{t(s.secure ? 'push.how' : 'push.needsHttps')}</p><Badge hue={data.pushDevices ? 'green' : 'gray'}>{t('push.devices', { count: data.pushDevices })}</Badge></div> : null}
      </Group>
      <Group title={t('guest.title')} hint={t('guest.hint')}>
        <ol className="list-decimal space-y-2 pl-5 text-pretty">
          <li>{t('guest.step1')}</li>
          <li>{t('guest.step2')} <span className="num font-semibold">http://localhost:{data.guestPort}</span></li>
          <li>{t('guest.step3')}</li>
        </ol>
      </Group>
    </>
  );
}
