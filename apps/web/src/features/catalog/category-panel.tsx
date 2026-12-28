import type { CatalogView, CategoryView } from '@ubipos/contracts';
import { newId } from '@ubipos/core';
import { Trash2 } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { api } from '../../lib/api.ts';
import { useCommand } from '../../lib/hooks.ts';
import { toast } from '../../lib/toast.ts';
import { Button, ColorPicker, Field, ImagePicker, Input, Modal, PALETTE, Select, Switch } from '../../ui/index.ts';
import { changed, refresh, Section, TranslationFields, translationSum, useLeave } from './parts.tsx';

export function CategoryPanel({ c, id, onClose, onSaved }: { c: CatalogView; id: string | null; onClose: () => void; onSaved: (id: string) => void }) {
  const { t } = useTranslation('catalog');
  const [start] = useState<CategoryView>(() => c.categories.find((x) => x.id === id) ?? {
    id: newId(), name: '', color: PALETTE.find((x) => !c.categories.some((y) => y.color === x)) ?? (PALETTE[c.categories.length % PALETTE.length] as string), icon: null, imageId: null,
    stationId: c.stations[0]?.id ?? null, translations: {}, sort: Math.max(-1, ...c.categories.map((x) => x.sort)) + 1, showOnQr: true, fromMin: null, toMin: null,
  });
  const [v, setV] = useState(start);
  const set = (part: Partial<CategoryView>) => setV((x) => ({ ...x, ...part }));
  const close = useLeave(changed(start, v), onClose);
  const put = (x: CategoryView) => { const { id: key, ...body } = x; return api.put(`/categories/${key}`, body); };
  const save = useCommand(() => put({ ...v, name: v.name.trim() }), { refresh, onDone: () => { onSaved(v.id); onClose(); } });
  const restore = useCommand(put, { refresh });
  const remove = useCommand(() => api.del(`/categories/${start.id}`), { refresh, onDone: () => { onClose(); toast(t('deletedNamed', { name: start.name }), { action: { label: t('common:undo'), run: () => restore.mutate(start) } }); } });
  return (
    <Modal open side title={id ? start.name : t('category.add')} onClose={close}
      footer={<>{id ? <Button icon={Trash2} busy={remove.isPending} className="mr-auto" onClick={() => remove.mutate()}>{t('common:delete')}</Button> : null}<Button type="submit" form="category" tone="primary" busy={save.isPending} disabled={!v.name.trim()} className={id ? 'min-w-32' : 'flex-1'}>{t('common:save')}</Button></>}>
      <form id="category" className="space-y-5" onSubmit={(e) => { e.preventDefault(); if (v.name.trim() && !save.isPending) save.mutate(); }}>
        <Field label={t('common:name')}><Input autoFocus={!id} value={v.name} maxLength={120} onChange={(e) => set({ name: e.target.value })} className="font-semibold" /></Field>
        <ColorPicker label={t('common:color')} value={v.color} onChange={(color) => set({ color })} />
        <Field label={t('field.station')} hint={t('category.stationHint')}><Select value={v.stationId ?? ''} onChange={(x) => set({ stationId: x || null })} options={[...(v.stationId ? [] : [{ value: '', label: t('common:none') }]), ...c.stations.map((s) => ({ value: s.id, label: s.name }))]} /></Field>
        <div className="border-t border-line pt-2"><Switch checked={v.showOnQr} onChange={(showOnQr) => set({ showOnQr })} label={t('showOnQr')} /></div>
      </form>
      <div className="mt-2">
        <Section title={t('field.image')} sum={v.imageId ? null : t('common:none')} open={!!v.imageId}><ImagePicker label={t('field.image')} value={v.imageId} onChange={(imageId) => set({ imageId })} /></Section>
        <Section title={t('translation.title')} sum={translationSum(v.translations) || t('common:none')}><TranslationFields value={v.translations} onChange={(translations) => set({ translations })} name={v.name} /></Section>
      </div>
    </Modal>
  );
}
