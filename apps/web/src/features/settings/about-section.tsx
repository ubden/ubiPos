import { BRAND } from '@ubipos/core';
import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { api } from '../../lib/api.ts';
import { useFormat } from '../../lib/format.ts';
import { Loading, PoweredBy } from '../../ui/index.ts';
import { Group } from './parts.tsx';
import { UpdateCard } from './update-card.tsx';

export interface SystemInfo { version: string; node: string; port: number; guestPort: number; addresses: string[]; dataDir: string; database: 'sqlite' | 'postgres'; dbSize: number; startedAt: number }
const Line = ({ label, children }: { label: string; children: ReactNode }) => <div className="flex min-h-11 flex-wrap items-center justify-between gap-x-6 border-t border-line py-1.5 first:border-0"><dt className="text-muted">{label}</dt><dd className="font-semibold break-all">{children}</dd></div>;
const LINK = 'flex min-h-11 items-center font-semibold text-primary-text underline underline-offset-4';

export default function AboutSection() {
  const { t } = useTranslation('settings');
  const f = useFormat();
  const { data } = useQuery({ queryKey: ['settings', 'info'], queryFn: () => api.get<SystemInfo>('/system/info') });
  if (!data) return <Loading />;
  return (
    <>
      <Group>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
          <img src="/icon.svg" alt="" className="size-14 shrink-0" />
          <div className="mr-auto"><h2 className="text-2xl leading-tight font-extrabold tracking-[-0.01em]">ubiPos</h2><p className="text-muted">{t('about.version')} <span className="num">{data.version}</span></p></div>
          <PoweredBy className="font-semibold" />
        </div>
      </Group>
      <UpdateCard />
      <Group title={t('about.contact')}>
        <dl>
          <Line label={t('about.company')}>{BRAND.name}</Line>
          <Line label={t('about.email')}><a href={`mailto:${BRAND.email}?subject=${encodeURIComponent(`ubiPos ${data.version}`)}`} className={LINK}>{BRAND.email}</a></Line>
          <Line label={t('about.website')}><a href={BRAND.url} target="_blank" rel="noreferrer" className={LINK}>{BRAND.site}</a></Line>
        </dl>
      </Group>
      <Group title={t('about.license')}>
        <dl>
          <Line label={t('about.license')}>{t('about.licenseName')}</Line>
          <Line label={t('about.copyright')}>{BRAND.copyright}</Line>
        </dl>
        <p className="text-pretty text-muted">{t('about.licenseBody')}</p>
        <p className="flex flex-wrap gap-x-6">
          <a href="/license.txt" target="_blank" rel="noreferrer" className={LINK}>{t('about.licenseText')}</a>
          <a href="/licenses.txt" target="_blank" rel="noreferrer" className={LINK}>{t('about.thirdParty')}</a>
          <a href="/source.zip" className={LINK}>{t('about.source')}</a>
        </p>
      </Group>
      <Group title={t('about.system')}>
        <dl>
          <Line label={t('about.address')}>{data.addresses.length ? data.addresses.map((a) => `http://${a}:${data.port}`).join(', ') : `http://localhost:${data.port}`}</Line>
          <Line label={t('about.data')}>{data.dataDir}</Line>
          <Line label={t('about.database')}>{data.database === 'postgres' ? 'PostgreSQL' : 'SQLite'}</Line>
          <Line label={t('about.size')}>{f.number(Math.round(data.dbSize / 104_857.6) / 10)} MB</Line>
          <Line label={t('about.started')}>{f.dateTime(data.startedAt)}</Line>
        </dl>
      </Group>
    </>
  );
}
