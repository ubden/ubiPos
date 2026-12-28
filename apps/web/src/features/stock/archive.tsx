import type { StockArchiveView } from '@ubipos/contracts';
import { useQuery } from '@tanstack/react-query';
import { Archive, ArchiveRestore } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { api } from '../../lib/api.ts';
import { useFormat } from '../../lib/format.ts';
import { useCommand } from '../../lib/hooks.ts';
import { toast } from '../../lib/toast.ts';
import { Button, Empty, Loading, Modal } from '../../ui/index.ts';
import { refresh } from './data.ts';

export function ArchiveDialog({ kind, onClose }: { kind: 'ingredients' | 'suppliers'; onClose: () => void }) {
  const { t } = useTranslation('stock');
  const f = useFormat();
  const { data } = useQuery({ queryKey: ['stock', 'archive'], queryFn: () => api.get<StockArchiveView>('/stock/archive') });
  const restore = useCommand((x: { id: string; name: string }) => api.post(`/stock/archive/${kind}/${x.id}/restore`), { refresh, onDone: (_, x) => toast(t('archive.restored', { name: x.name })) });
  const list = data?.[kind];
  return (
    <Modal open size="md" title={t('archive.title')} onClose={onClose}>
      {!list ? <Loading /> : list.length ? <ul className="divide-y divide-line">{list.map((x) => <li key={x.id} className="flex min-h-14 items-center gap-3 py-1.5"><span className="min-w-0 flex-1"><span className="block truncate font-semibold">{x.name}</span><span className="block text-sm text-muted">{f.date(x.archivedAt)}</span></span><Button icon={ArchiveRestore} busy={restore.isPending && restore.variables.id === x.id} onClick={() => restore.mutate(x)}>{t('archive.restore')}</Button></li>)}</ul> : <Empty icon={Archive} title={t('archive.empty')} />}
    </Modal>
  );
}
