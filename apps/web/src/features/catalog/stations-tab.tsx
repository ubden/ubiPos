import type { CatalogView, StationView } from '@ubipos/contracts';
import { newId } from '@ubipos/core';
import { useQuery } from '@tanstack/react-query';
import { ChevronRight, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { api } from '../../lib/api.ts';
import { useCommand } from '../../lib/hooks.ts';
import { toast } from '../../lib/toast.ts';
import { Button, ColorPicker, confirm, Field, Input, Modal, NumberInput, Page, PALETTE, Select, Switch } from '../../ui/index.ts';
import { SortableList } from '../../ui/sortable.tsx';
import { changed, refresh, useCatalogPatch, useLeave } from './parts.tsx';

const usePrinters = () => useQuery({ queryKey: ['printing', 'printers'], queryFn: () => api.get<{ printers: { id: string; name: string }[] }>('/printers') }).data?.printers ?? [];
const put = ({ id, ...body }: StationView) => api.put(`/stations/${id}`, body);
export function StationsTab({ c }: { c: CatalogView }) {
  const { t } = useTranslation('catalog');
  const printers = usePrinters();
  const { patch, onError } = useCatalogPatch();
  const [open, setOpen] = useState<string | null>(null);
  const sort = useCommand(async (list: StationView[]) => { for (const s of list) await put(s); }, { refresh, onError });
  const count = (id: string) => {
    const byCategory = new Map(c.categories.map((x) => [x.id, x.stationId]));
    return c.products.filter((p) => (p.stationId ?? byCategory.get(p.categoryId)) === id).length;
  };
  return (
    <Page className="pt-4">
      <div className="mx-auto max-w-4xl">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3"><p className="min-w-0 flex-1 basis-60 text-pretty text-muted">{t('station.intro')}</p><Button tone="primary" icon={Plus} onClick={() => setOpen('new')}>{t('station.add')}</Button></div>
        <SortableList items={c.stations} nameOf={(s) => s.name} className="space-y-2" onSort={(list) => { const next = list.map((s, i) => ({ ...s, sort: i })); patch((x) => ({ ...x, stations: next })); sort.mutate(next.filter((s) => c.stations.find((o) => o.id === s.id)?.sort !== s.sort)); }}>
          {(s, handle) => (
            <div className="flex items-center rounded-card border border-line bg-card pl-3.5">
              {handle}
              <button type="button" onClick={() => setOpen(s.id)} className="flex min-h-[72px] min-w-0 flex-1 items-center gap-3 rounded-card py-3 pr-4 text-left">
                <span aria-hidden className="size-4 shrink-0 rounded-[5px]" style={{ background: s.color }} />
                <span className="min-w-0 flex-1"><span className="block text-[17px] font-bold">{s.name}</span><span className="block text-[15px] text-muted">{[printers.find((p) => p.id === s.printerId)?.name ?? t('station.noPrinter'), ...(s.showOnScreen ? [t('station.screen')] : [])].join(', ')}</span></span>
                <span className="num shrink-0 text-[15px] text-muted">{t('productCount', { count: count(s.id) })}</span><ChevronRight aria-hidden className="size-5 shrink-0 text-muted rtl:rotate-180" />
              </button>
            </div>
          )}
        </SortableList>
      </div>
      {open ? <StationPanel key={open} c={c} id={open === 'new' ? null : open} products={open === 'new' ? 0 : count(open)} onClose={() => setOpen(null)} /> : null}
    </Page>
  );
}
function StationPanel({ c, id, products, onClose }: { c: CatalogView; id: string | null; products: number; onClose: () => void }) {
  const { t } = useTranslation('catalog');
  const printers = usePrinters();
  const [start] = useState<StationView>(() => c.stations.find((s) => s.id === id) ?? { id: newId(), name: '', color: PALETTE.find((x) => !c.stations.some((s) => s.color === x)) ?? (PALETTE[0] as string), printerId: null, showOnScreen: true, warnAfterMin: 10, lateAfterMin: 20, sort: Math.max(-1, ...c.stations.map((s) => s.sort)) + 1 });
  const [v, setV] = useState(start);
  const set = (part: Partial<StationView>) => setV((x) => ({ ...x, ...part }));
  const close = useLeave(changed(start, v), onClose);
  const ready = !!v.name.trim() && v.warnAfterMin <= v.lateAfterMin;
  const save = useCommand(() => put({ ...v, name: v.name.trim() }), { refresh, onDone: () => { toast(t('savedNamed', { name: v.name.trim() })); onClose(); } });
  const remove = useCommand(() => api.del(`/stations/${start.id}`), { refresh, onDone: () => { toast(t('deletedNamed', { name: start.name })); onClose(); } });
  const heir = c.stations.find((s) => s.id !== id);
  const ask = async () => {
    if (!products || !heir || (await confirm(t('station.ask', { name: start.name }), { body: t('station.askBody', { count: products, name: heir.name }), yes: t('common:delete') }))) remove.mutate();
  };
  const missing = v.printerId && printers.length && !printers.some((p) => p.id === v.printerId);
  return (
    <Modal open side title={id ? start.name : t('station.add')} onClose={close}
      footer={<>{id ? <Button icon={Trash2} className="mr-auto" busy={remove.isPending} onClick={() => void ask()}>{t('common:delete')}</Button> : null}<Button type="submit" form="station" tone="primary" busy={save.isPending} disabled={!ready} className={id ? 'min-w-32' : 'flex-1'}>{t('common:save')}</Button></>}>
      <form id="station" className="space-y-5" onSubmit={(e) => { e.preventDefault(); if (ready && !save.isPending) save.mutate(); }}>
        <Field label={t('common:name')}><Input autoFocus={!id} value={v.name} maxLength={120} placeholder={t('station.example')} onChange={(e) => set({ name: e.target.value })} className="font-semibold" /></Field>
        <ColorPicker label={t('common:color')} value={v.color} onChange={(color) => set({ color })} />
        <Field label={t('station.printer')} hint={printers.length ? undefined : t('station.addPrinter')}><Select value={missing ? '' : (v.printerId ?? '')} onChange={(x) => set({ printerId: x || null })} options={[{ value: '', label: t('station.noPrinter') }, ...printers.map((p) => ({ value: p.id, label: p.name }))]} /></Field>
        <div className="border-t border-line pt-2"><Switch checked={v.showOnScreen} onChange={(showOnScreen) => set({ showOnScreen })} label={t('station.showOnScreen')} /></div>
        {v.showOnScreen ? (
          <div className="grid grid-cols-2 gap-3">
            <Field label={t('station.warn')}><NumberInput value={v.warnAfterMin} min={1} max={240} onChange={(warnAfterMin) => set({ warnAfterMin })} /></Field>
            <Field label={t('station.late')} error={v.warnAfterMin > v.lateAfterMin ? t('station.lateBefore') : undefined}><NumberInput value={v.lateAfterMin} min={1} max={240} onChange={(lateAfterMin) => set({ lateAfterMin })} /></Field>
          </div>
        ) : null}
      </form>
    </Modal>
  );
}
