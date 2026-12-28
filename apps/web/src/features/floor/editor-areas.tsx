import type { AreaView, FloorView } from '@ubipos/contracts';
import { newId } from '@ubipos/core';
import { useQueryClient } from '@tanstack/react-query';
import { Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { api } from '../../lib/api.ts';
import { useCommand } from '../../lib/hooks.ts';
import { toast } from '../../lib/toast.ts';
import { Button, confirm, IconButton, Input, Modal, PALETTE } from '../../ui/index.ts';
import { SortableList } from '../../ui/sortable.tsx';
import { toPlan } from './editor-plan.ts';

const refresh = [['floor']];
/** Bölge kayıtları masalardan ayrıdır ve hemen kaydedilir. */
export function useAreaCommands(floor: FloorView, onOpen: (id: string) => void) {
  const { t } = useTranslation('editor');
  const save = (a: Pick<AreaView, 'id' | 'name' | 'color' | 'sort'>) => api.put(`/areas/${a.id}`, { name: a.name, color: a.color, sort: a.sort });
  const add = useCommand(async () => {
    const id = newId();
    const n = floor.areas.length;
    const names = new Set(floor.areas.map((a) => a.name));
    let name = n ? t('area.nth', { n: n + 1 }) : t('area.first');
    for (let i = n + 2; names.has(name); i++) name = t('area.nth', { n: i });
    await save({ id, name, color: PALETTE[n % PALETTE.length] as string, sort: Math.max(-1, ...floor.areas.map((a) => a.sort)) + 1 });
    return id;
  }, { refresh, onDone: onOpen });
  const rename = useCommand(save, { refresh });
  const restore = useCommand(async ({ area, plan }: { area: AreaView; plan: ReturnType<typeof toPlan> }) => {
    await save(area);
    await api.put(`/areas/${area.id}/plan`, plan);
  }, { refresh });
  const remove = useCommand(async (area: AreaView) => {
    const plan = toPlan(floor, area);
    await api.del(`/areas/${area.id}`);
    return { area, plan };
  }, { refresh, onDone: (r) => toast(t('area.deleted', { name: r.area.name }), { action: { label: t('common:undo'), run: () => restore.mutate(r) } }) });
  return { add, rename, remove };
}

export function AreasModal({ floor, onOpen, onClose }: { floor: FloorView; onOpen: (id: string) => void; onClose: () => void }) {
  const { t } = useTranslation('editor');
  const qc = useQueryClient();
  const { add, rename, remove } = useAreaCommands(floor, onOpen);
  const sort = useCommand((areas: AreaView[]) => api.put('/areas-order', { ids: areas.map((a) => a.id) }), { refresh });
  const count = (id: string) => floor.tables.filter((x) => x.areaId === id).length;
  const ask = async (a: AreaView) => {
    const n = count(a.id);
    if (!n || (await confirm(t('area.ask', { name: a.name }), { body: t('area.askBody', { count: n }), yes: t('common:delete') }))) remove.mutate(a);
  };
  return (
    <Modal open onClose={onClose} title={t('area.title')} size="sm" footer={<Button icon={Plus} block busy={add.isPending} onClick={() => add.mutate()}>{t('area.add')}</Button>}>
      <SortableList items={floor.areas} nameOf={(a) => a.name} className="space-y-2" onSort={(areas) => { qc.setQueryData<FloorView>(['floor'], (f) => (f ? { ...f, areas } : f)); sort.mutate(areas); }}>
        {(a, handle) => (
          <div className="flex items-center gap-1.5 bg-card">
            {handle}
            <AreaName key={a.name} area={a} onSave={(name) => rename.mutate({ ...a, name })} />
            <span className="num w-20 shrink-0 text-right text-sm text-muted">{t('tableCount', { count: count(a.id) })}</span>
            <IconButton icon={Trash2} label={t('area.delete', { name: a.name })} onClick={() => void ask(a)} />
          </div>
        )}
      </SortableList>
    </Modal>
  );
}
function AreaName({ area, onSave }: { area: AreaView; onSave: (name: string) => void }) {
  const { t } = useTranslation('editor');
  const [name, setName] = useState(area.name);
  const done = () => (name.trim() && name.trim() !== area.name ? onSave(name.trim()) : setName(area.name));
  return <Input aria-label={t('area.name')} value={name} maxLength={60} onChange={(e) => setName(e.target.value)} onBlur={done} onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()} className="min-w-0 flex-1 font-semibold" />;
}
