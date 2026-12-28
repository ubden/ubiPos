import type { QrMenuSettings, QrMenuView } from '@qr/contracts';
import { useQuery } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { ExternalLink, Smartphone } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { api } from '../../lib/api.ts';
import { useCommand, useMedia } from '../../lib/hooks.ts';
import { toast } from '../../lib/toast.ts';
import { Button, IconButton, Loading, Modal, Notice, PageHeader, Segmented } from '../../ui/index.ts';
import { Appearance } from './appearance.tsx';
import { Cards } from './cards.tsx';
import { Content } from './content.tsx';
import { Ordering } from './ordering.tsx';
import { Preview } from './preview.tsx';

const TABS = ['look', 'content', 'order', 'cards'] as const;
export default function QrMenuPage() {
  const { t } = useTranslation('qrmenu');
  const go = useNavigate();
  const wide = useMedia('(min-width: 1000px)');
  const { data } = useQuery({ queryKey: ['settings', 'qr-menu'], queryFn: () => api.get<QrMenuView>('/qr-menu') });
  const [tab, setTab] = useState<(typeof TABS)[number]>('look');
  const [edits, setEdits] = useState<Partial<QrMenuSettings>>({});
  const [phone, setPhone] = useState(false);
  const save = useCommand((next: QrMenuSettings) => api.put('/qr-menu', next), { refresh: [['settings'], ['floor']], onDone: () => { setEdits({}); toast(t('common:saved')); } });
  if (!data) return <><PageHeader title={t('title')} back={() => void go({ to: '/menu' })} /><Loading /></>;
  if (!data.port) return <><PageHeader title={t('title')} back={() => void go({ to: '/menu' })} /><div className="px-4 sm:px-6"><Notice hue="amber" title={t('off.title')}>{t('off.body')}</Notice></div></>;
  const saved = data.settings;
  const d: QrMenuSettings = { ...saved, ...edits };
  const set = (patch: Partial<QrMenuSettings>) => setEdits((old) => ({ ...old, ...patch }));
  const dirty = (Object.keys(edits) as (keyof QrMenuSettings)[]).some((k) => JSON.stringify(edits[k]) !== JSON.stringify(saved[k]));
  const props = { d, set };
  return (
    <>
      <PageHeader title={t('title')} back={() => void go({ to: '/menu' })}>
        {!wide ? <IconButton icon={Smartphone} tone="plain" label={t('preview.title')} onClick={() => setPhone(true)} /> : <a href={`http://${location.hostname}:${data.previewPort}/`} target="_blank" rel="noreferrer" className="flex h-11 items-center gap-2 rounded-ctl px-3 text-[15px] font-semibold hover:bg-sunk"><ExternalLink aria-hidden className="size-5" />{t('openMenu')}</a>}
        {dirty ? <Button tone="ghost" onClick={() => setEdits({})}>{t('common:cancel')}</Button> : null}
        <Button tone={dirty ? 'primary' : 'soft'} disabled={!dirty} busy={save.isPending} onClick={() => save.mutate(d)}>{t('common:save')}</Button>
      </PageHeader>
      <div className="flex min-h-0 flex-1 gap-8 px-4 sm:px-6">
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          <div className="no-bar shrink-0 overflow-x-auto pb-4"><Segmented label={t('title')} value={tab} onChange={setTab} className="min-w-max" options={TABS.map((x) => ({ value: x, label: t(`tab.${x}`) }))} /></div>
          <div className="relative -mx-4 min-h-0 flex-1 overflow-y-auto px-4 pb-10 sm:-mx-2 sm:px-2">
            <div className="max-w-2xl">
              {tab === 'look' ? <Appearance {...props} /> : tab === 'content' ? <Content {...props} /> : tab === 'order' ? <Ordering {...props} /> : <Cards {...props} view={data} logo={d.logoId ?? data.venueLogo} />}
            </div>
          </div>
        </div>
        {wide ? <aside aria-label={t('preview.title')} className="hidden min-h-0 w-[clamp(300px,32vw,420px)] shrink-0 pb-5 min-[1000px]:block"><Preview draft={d} port={data.previewPort} /></aside> : null}
      </div>
      {phone && !wide ? <Modal open size="full" bare title={t('preview.title')} onClose={() => setPhone(false)}><div className="h-[calc(92dvh-84px)] p-2"><Preview draft={d} port={data.previewPort} /></div></Modal> : null}
    </>
  );
}
