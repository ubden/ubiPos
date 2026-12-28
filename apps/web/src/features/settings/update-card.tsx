import type { UpdateSettings, UpdateView } from '@ubipos/contracts';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { api } from '../../lib/api.ts';
import { useFormat } from '../../lib/format.ts';
import { useCommand } from '../../lib/hooks.ts';
import { updateQuery } from '../../lib/updates.ts';
import { Button, Notice, Switch } from '../../ui/index.ts';
import { Group } from './parts.tsx';

/** Elle güncellenen kurulumlarda çalıştırılacak komut. */
const COMMAND: Partial<Record<UpdateView['way'], string>> = {
  docker: 'docker compose pull && docker compose up -d',
  source: 'git pull && pnpm install && pnpm build',
};

export function UpdateCard() {
  const { t } = useTranslation('settings');
  const f = useFormat();
  const { data } = useQuery(updateQuery);
  const refresh = [updateQuery.queryKey];
  const check = useCommand(() => api.post<UpdateView>('/updates/check', {}), { refresh });
  const install = useCommand(() => api.post('/updates/install', {}), { refresh });
  const save = useCommand((v: UpdateSettings) => api.put('/updates/settings', v), { refresh });
  if (!data) return null;
  const { release, way } = data;
  const set = (p: Partial<UpdateSettings>) => save.mutate({ check: data.check, auto: data.auto, ...p });
  const command = COMMAND[way];
  return (
    <Group title={release ? t('update.available', { version: release.version }) : data.checkedAt ? t('update.current') : t('update.title')}
      hint={data.checkedAt ? t('update.checkedAt', { at: f.dateTime(data.checkedAt) }) : t('update.never')}
      action={release && way === 'self' ? <Button tone="primary" busy={install.isPending || data.busy} onClick={() => install.mutate(undefined)}>{t('update.install')}</Button> : <Button busy={check.isPending} onClick={() => check.mutate(undefined)}>{t('update.check')}</Button>}>
      {data.busy ? <Notice hue="primary" title={t('update.busy')}>{t('update.busyBody')}</Notice> : null}
      {data.error ? <Notice hue={data.error === 'failed' ? 'coral' : 'amber'}>{t(`update.${data.error}`)}</Notice> : null}
      {release ? (
        <>
          {release.notes ? <p className="max-h-60 overflow-y-auto rounded-ctl bg-sunk p-4 leading-relaxed whitespace-pre-line">{release.notes.replace(/^#+ v?[\d.]+\s*$/m, '').replace(/^#+ /gm, '').replace(/^[*-] /gm, '• ').replace(/\*\*|`/g, '').trim()}</p> : null}
          {way === 'self' ? null : <p className="text-pretty">{t(`update.way.${way}`)}</p>}
          {command ? <code className="block overflow-x-auto rounded-ctl bg-sunk px-4 py-3 text-[15px] whitespace-nowrap">{command}</code> : null}
          <a href={release.url} target="_blank" rel="noreferrer" className="flex min-h-11 items-center font-semibold text-primary-text underline underline-offset-4">{t('update.page')}</a>
        </>
      ) : null}
      <Switch label={t('update.checkLabel')} hint={t('update.checkHint')} checked={data.check} onChange={(on) => set({ check: on })} />
      {way === 'self' ? <Switch label={t('update.autoLabel')} hint={t('update.autoHint')} checked={data.check && data.auto} disabled={!data.check} onChange={(on) => set({ auto: on })} /> : null}
    </Group>
  );
}
