import type { TrustView } from '@ubipos/contracts';
import { useQuery } from '@tanstack/react-query';
import { Download, ShieldCheck } from 'lucide-react';
import { type ReactNode, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { api } from '../../lib/api.ts';
import { platform, secureUrl, trusts } from '../../lib/pwa.ts';
import { Button, Loading, Notice, Segmented } from '../../ui/index.ts';

const STEPS = { android: ['open', 'pick'], ios: ['allow', 'install', 'trust'], desktop: ['open', 'store', 'restart'] } as const;
type Device = keyof typeof STEPS;

function Step({ n, children }: { n: number; children: ReactNode }) {
  return <li className="flex gap-3.5 py-4"><span className="num grid size-8 shrink-0 place-items-center rounded-full bg-sunk font-bold">{n}</span><div className="min-w-0 flex-1 pt-0.5 text-pretty">{children}</div></li>;
}

/** Telefona bu işletmenin sertifikasını kurdurur. Giriş ve eşleme gerekmeden açılır. */
export function SecurePage() {
  const { t } = useTranslation('network');
  const { data } = useQuery({ queryKey: ['trust'], queryFn: () => api.get<TrustView>('/trust') });
  const [device, setDevice] = useState<Device>(platform);
  const [state, setState] = useState<'unknown' | 'checking' | 'ok' | 'no'>('unknown');
  const port = data?.securePort;
  const check = async (loud: boolean) => {
    if (!port) return;
    setState('checking');
    setState((await trusts(port)) ? 'ok' : loud ? 'no' : 'unknown');
  };
  // biome-ignore lint/correctness/useExhaustiveDependencies: yalnız kapı belli olunca bir kez denenir
  useEffect(() => void check(false), [port]);
  if (!data) return <Loading />;
  return (
    <main className="h-full overflow-y-auto">
      <div className="mx-auto max-w-lg p-5 pb-12">
        <h1 className="text-2xl font-extrabold tracking-[-0.01em]">{t('secure.title')}</h1>
        {data.name ? <p className="mt-0.5 text-muted">{data.name}</p> : null}
        {!port ? <div className="mt-5"><Notice hue="amber" title={t('secure.offTitle')}>{t('secure.offBody')}</Notice></div> : state === 'ok' ? (
          <div className="mt-5 space-y-4">
            <Notice hue="green" title={t('secure.okTitle')}>{t(`secure.okBody.${device}`)}</Notice>
            <Button tone="primary" size="lg" block icon={ShieldCheck} onClick={() => location.replace(secureUrl(port))}>{t('secure.go')}</Button>
          </div>
        ) : (
          <>
            <p className="mt-3 text-pretty">{t('secure.why')}</p>
            <div className="mt-5"><Segmented label={t('secure.device')} value={device} onChange={setDevice} options={(['android', 'ios', 'desktop'] as const).map((d) => ({ value: d, label: t(`secure.${d}`) }))} /></div>
            <ol className="mt-2 divide-y divide-line">
              <Step n={1}><p>{t('secure.download')}</p><a href="/api/trust/ubiPos.crt" className="mt-3 flex h-12 items-center justify-center gap-2 rounded-ctl bg-primary px-4 font-bold text-white"><Download aria-hidden className="size-5" />{t('secure.downloadButton')}</a></Step>
              {STEPS[device].map((s, i) => <Step key={s} n={i + 2}>{t(`secure.steps.${device}.${s}`)}</Step>)}
              <Step n={STEPS[device].length + 2}>
                <p>{t('secure.checkBody')}</p>
                {state === 'no' ? <div className="mt-3"><Notice hue="amber">{t('secure.notYet')}</Notice></div> : null}
                <Button size="lg" block icon={ShieldCheck} className="mt-3" busy={state === 'checking'} onClick={() => void check(true)}>{t('secure.check')}</Button>
              </Step>
            </ol>
            <p className="mt-3 text-sm text-pretty text-muted">{t('secure.scope')}</p>
            {data.fingerprint ? <p className="mt-2 text-sm text-muted">{t('fingerprint')}: <span className="num font-semibold">{data.fingerprint}</span></p> : null}
          </>
        )}
      </div>
    </main>
  );
}
