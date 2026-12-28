import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { api } from '../../lib/api.ts';
import { useFormat } from '../../lib/format.ts';
import { Loading } from '../../ui/index.ts';
import { Group } from './parts.tsx';

export interface SystemInfo { version: string; node: string; port: number; guestPort: number; addresses: string[]; dataDir: string; dbSize: number; startedAt: number }
const Line = ({ label, children }: { label: string; children: ReactNode }) => <div className="flex flex-wrap justify-between gap-x-6 gap-y-0.5 border-t border-line py-2.5 first:border-0 first:pt-0 last:pb-0"><dt className="text-muted">{label}</dt><dd className="font-semibold break-all">{children}</dd></div>;

export default function AboutSection() {
  const { t } = useTranslation('settings');
  const f = useFormat();
  const { data } = useQuery({ queryKey: ['settings', 'info'], queryFn: () => api.get<SystemInfo>('/system/info') });
  if (!data) return <Loading />;
  return (
    <>
      <Group title="QrAdisyon">
        <dl>
          <Line label={t('about.version')}>{data.version}</Line>
          <Line label={t('about.address')}>{data.addresses.length ? data.addresses.map((a) => `http://${a}:${data.port}`).join(', ') : `http://localhost:${data.port}`}</Line>
          <Line label={t('about.data')}>{data.dataDir}</Line>
          <Line label={t('about.size')}>{f.number(Math.round(data.dbSize / 104_857.6) / 10)} MB</Line>
          <Line label={t('about.started')}>{f.dateTime(data.startedAt)}</Line>
        </dl>
      </Group>
      <Group title={t('about.license')}>
        <p className="text-pretty text-muted">{t('about.licenseBody')}</p>
      </Group>
    </>
  );
}
