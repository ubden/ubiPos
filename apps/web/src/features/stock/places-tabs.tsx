import type { StockView, SupplierView, WarehouseView } from '@ubipos/contracts';
import { newId } from '@ubipos/core';
import { Archive, Phone, Plus, Truck, Warehouse } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { api } from '../../lib/api.ts';
import { useFormat } from '../../lib/format.ts';
import { useCommand } from '../../lib/hooks.ts';
import { toast } from '../../lib/toast.ts';
import { Badge, Button, Empty, Field, Input, Loading, Modal, Page, Switch, Textarea } from '../../ui/index.ts';
import { ArchiveDialog } from './archive.tsx';
import { refresh, useSuppliers } from './data.ts';

export function SuppliersTab() {
  const { t } = useTranslation('stock');
  const f = useFormat();
  const { data } = useSuppliers();
  const [edit, setEdit] = useState<SupplierView | 'new' | null>(null);
  const [archive, setArchive] = useState(false);
  const add = <Button tone="primary" icon={Plus} onClick={() => setEdit('new')}>{t('suppliers.add')}</Button>;
  const old = <Button tone="ghost" icon={Archive} onClick={() => setArchive(true)}>{t('archive.title')}</Button>;
  return (
    <Page className="pt-4">
      <div className="mx-auto max-w-3xl">
        {!data ? <Loading /> : data.length ? (
          <>
            <div className="mb-4 flex items-center justify-end gap-2">{old}{add}</div>
            <ul className="divide-y divide-line overflow-hidden rounded-card border border-line bg-card">
              {data.map((s) => (
                <li key={s.id} className="flex items-center gap-1 pr-2">
                  <button type="button" onClick={() => setEdit(s)} className="min-h-16 min-w-0 flex-1 px-4 py-2.5 text-left hover:bg-sunk"><span className="block truncate font-semibold">{s.name}</span><span className="block truncate text-[15px] text-muted">{[s.phone, s.lastAt ? t('suppliers.last', { date: f.date(s.lastAt) }) : t('suppliers.never')].filter(Boolean).join(' · ')}</span></button>
                  {s.phone ? <a href={`tel:${s.phone.replace(/[^\d+]/g, '')}`} aria-label={t('suppliers.call', { name: s.name })} className="grid size-11 shrink-0 place-items-center rounded-ctl hover:bg-sunk"><Phone aria-hidden className="size-5" /></a> : null}
                </li>
              ))}
            </ul>
          </>
        ) : <Empty icon={Truck} title={t('suppliers.none')} body={t('suppliers.noneBody')} action={<div className="flex flex-wrap justify-center gap-2">{add}{old}</div>} />}
      </div>
      {edit ? <SupplierForm key={edit === 'new' ? 'new' : edit.id} supplier={edit === 'new' ? null : edit} onClose={() => setEdit(null)} /> : null}
      {archive ? <ArchiveDialog kind="suppliers" onClose={() => setArchive(false)} /> : null}
    </Page>
  );
}
function SupplierForm({ supplier, onClose }: { supplier: SupplierView | null; onClose: () => void }) {
  const { t } = useTranslation('stock');
  const [id] = useState(() => supplier?.id ?? newId());
  const [v, setV] = useState({ name: supplier?.name ?? '', phone: supplier?.phone ?? '', note: supplier?.note ?? '' });
  const save = useCommand(() => api.put(`/stock/suppliers/${id}`, v), { refresh, onDone: () => { toast(t(supplier ? 'saved' : 'added', { name: v.name.trim() })); onClose(); } });
  const restore = useCommand(() => api.post(`/stock/archive/suppliers/${id}/restore`), { refresh });
  const remove = useCommand(() => api.del(`/stock/suppliers/${id}`), { refresh, onDone: () => { onClose(); toast(t('archive.done', { name: v.name }), { action: { label: t('common:undo'), run: () => restore.mutate() } }); } });
  return (
    <Modal open size="sm" title={supplier ? supplier.name : t('suppliers.add')} onClose={onClose} footer={<>{supplier ? <Button icon={Archive} className="mr-auto" busy={remove.isPending} onClick={() => remove.mutate()}>{t('archive.do')}</Button> : null}<Button tone="primary" className="min-w-32" disabled={!v.name.trim()} busy={save.isPending} onClick={() => save.mutate()}>{t('common:save')}</Button></>}>
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); if (v.name.trim() && !save.isPending) save.mutate(); }}>
        <Field label={t('common:name')}><Input autoFocus={!supplier} value={v.name} maxLength={120} onChange={(e) => setV({ ...v, name: e.target.value })} /></Field>
        <Field label={t('suppliers.phone')}><Input type="tel" inputMode="tel" value={v.phone} maxLength={40} onChange={(e) => setV({ ...v, phone: e.target.value })} /></Field>
        <Field label={t('common:note')}><Textarea rows={2} value={v.note} maxLength={500} onChange={(e) => setV({ ...v, note: e.target.value })} /></Field>
        <button type="submit" className="sr-only" tabIndex={-1}>{t('common:save')}</button>
      </form>
    </Modal>
  );
}

export function WarehousesTab({ stock }: { stock: StockView }) {
  const { t } = useTranslation('stock');
  const [edit, setEdit] = useState<WarehouseView | 'new' | null>(null);
  const open = stock.warehouses.filter((w) => !w.archived);
  const closed = stock.warehouses.filter((w) => w.archived);
  const reopen = useCommand((w: WarehouseView) => api.put(`/stock/warehouses/${w.id}`, { name: w.name }), { refresh });
  return (
    <Page className="pt-4">
      <div className="mx-auto max-w-3xl">
        <div className="mb-4 flex flex-wrap items-center gap-3"><p className="min-w-0 flex-1 basis-60 text-pretty text-muted">{t('warehouses.hint')}</p><Button tone="primary" icon={Plus} onClick={() => setEdit('new')}>{t('warehouses.add')}</Button></div>
        <ul className="divide-y divide-line overflow-hidden rounded-card border border-line bg-card">
          {open.map((w) => <li key={w.id}><button type="button" onClick={() => setEdit(w)} className="flex min-h-16 w-full items-center gap-3 px-4 py-2.5 text-left hover:bg-sunk"><Warehouse aria-hidden className="size-5 shrink-0 text-muted" /><span className="min-w-0 flex-1 truncate font-semibold">{w.name}</span>{w.isDefault ? <Badge hue="teal">{t('warehouses.default')}</Badge> : null}</button></li>)}
        </ul>
        {closed.length ? (
          <section className="mt-6">
            <h2 className="mb-1.5 font-bold">{t('warehouses.closed')}</h2>
            <ul className="divide-y divide-line overflow-hidden rounded-card border border-line bg-card">{closed.map((w) => <li key={w.id} className="flex min-h-14 items-center gap-3 py-1.5 pr-2 pl-4"><span className="min-w-0 flex-1 truncate text-muted">{w.name}</span><Button tone="ghost" busy={reopen.isPending && reopen.variables.id === w.id} onClick={() => reopen.mutate(w)}>{t('warehouses.reopen')}</Button></li>)}</ul>
          </section>
        ) : null}
      </div>
      {edit ? <WarehouseForm key={edit === 'new' ? 'new' : edit.id} warehouse={edit === 'new' ? null : edit} onClose={() => setEdit(null)} /> : null}
    </Page>
  );
}
function WarehouseForm({ warehouse, onClose }: { warehouse: WarehouseView | null; onClose: () => void }) {
  const { t } = useTranslation('stock');
  const [id] = useState(() => warehouse?.id ?? newId());
  const [name, setName] = useState(warehouse?.name ?? '');
  const [isDefault, setDefault] = useState(warehouse?.isDefault ?? false);
  const save = useCommand((body: { name: string; isDefault: boolean }) => api.put(`/stock/warehouses/${id}`, body), { refresh });
  const remove = useCommand(() => api.del(`/stock/warehouses/${id}`), { refresh, onDone: () => { onClose(); toast(t('warehouses.closedNamed', { name }), { action: { label: t('common:undo'), run: () => save.mutate({ name, isDefault: false }) } }); } });
  const submit = () => save.mutate({ name: name.trim(), isDefault }, { onSuccess: () => { toast(t(warehouse ? 'saved' : 'added', { name: name.trim() })); onClose(); } });
  return (
    <Modal open size="sm" title={warehouse ? warehouse.name : t('warehouses.add')} onClose={onClose} footer={<>{warehouse && !warehouse.isDefault ? <Button className="mr-auto" busy={remove.isPending} onClick={() => remove.mutate()}>{t('warehouses.close')}</Button> : null}<Button tone="primary" className="min-w-32" disabled={!name.trim()} busy={save.isPending} onClick={submit}>{t('common:save')}</Button></>}>
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); if (name.trim() && !save.isPending) submit(); }}>
        <Field label={t('common:name')}><Input autoFocus={!warehouse} value={name} maxLength={120} placeholder={t('warehouses.example')} onChange={(e) => setName(e.target.value)} /></Field>
        <Switch label={t('warehouses.default')} hint={t(warehouse?.isDefault ? 'warehouses.defaultFixed' : 'warehouses.defaultHint')} checked={isDefault} disabled={!!warehouse?.isDefault} onChange={setDefault} />
        <button type="submit" className="sr-only" tabIndex={-1}>{t('common:save')}</button>
      </form>
    </Modal>
  );
}
