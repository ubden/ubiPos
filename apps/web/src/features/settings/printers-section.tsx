import { newId } from '@ubipos/core';
import { useQuery } from '@tanstack/react-query';
import { Eye, Plus, Printer, RotateCw, Search, Trash2, X } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { api } from '../../lib/api.ts';
import { useFormat } from '../../lib/format.ts';
import { useCommand } from '../../lib/hooks.ts';
import { toast } from '../../lib/toast.ts';
import { Badge, Button, confirm, Empty, Field, IconButton, Input, Loading, Modal, NumberInput, Segmented, Select, Switch } from '../../ui/index.ts';
import { Row, Rows } from './parts.tsx';

export interface PrinterView {
  id: string; name: string; kind: 'network' | 'windows' | 'virtual'; address: string; widthDots: 384 | 576; mode: 'raster' | 'text'; codePageId: number | null; codePage: 'cp857' | 'windows-1254' | 'windows-1252' | null;
  cutter: boolean; buzzer: boolean; drawer: boolean; reportsStatus: boolean; fallbackId: string | null; copies: number;
}
interface Health { printerId: string; waiting: number; error: string | null; since: number | null }
interface Job { id: string; printerId: string; kind: string; state: 'queued' | 'sending' | 'sent' | 'unknown' | 'failed' | 'cancelled'; attempts: number; error: string | null; isCopy: boolean; createdAt: number }
interface Found { names: string[]; hosts: string[] }

const blank = (name: string): PrinterView => ({ id: newId(), name, kind: 'network', address: '', widthDots: 576, mode: 'raster', codePageId: null, codePage: null, cutter: true, buzzer: false, drawer: false, reportsStatus: false, fallbackId: null, copies: 1 });

function PrinterPanel({ printer, isNew, others, onClose }: { printer: PrinterView; isNew: boolean; others: PrinterView[]; onClose: () => void }) {
  const { t } = useTranslation('settings');
  const [p, set] = useState(printer);
  const [found, setFound] = useState<Found | null>(null);
  const [pages, setPages] = useState<{ codePage: string; codePageId: number }[] | null>(null);
  const patch = (x: Partial<PrinterView>) => set((o) => ({ ...o, ...x }));
  const { id, ...body } = p;
  const ok = !!p.name.trim() && (p.kind === 'virtual' || !!p.address.trim());
  const save = useCommand(() => api.put(`/printers/${id}`, body), { refresh: [['printing']], onDone: onClose });
  const test = useCommand(async () => {
    await api.put(`/printers/${id}`, body);
    await api.post(`/printers/${id}/test`);
  }, { refresh: [['printing']], onDone: () => toast(t('printers.testSent')) });
  const scan = useCommand(() => api.get<Found>('/printers/system?lan=1'), { onDone: setFound });
  const tryPages = useCommand(async () => {
    await api.put(`/printers/${id}`, body);
    return api.post<{ options: { codePage: string; codePageId: number }[] }>(`/printers/${id}/code-pages`);
  }, { onDone: (r) => setPages(r.options) });
  const del = useCommand(() => api.del(`/printers/${id}`), { refresh: [['printing']], onDone: onClose });
  const remove = async () => (await confirm(t('printers.deleteAsk', { name: printer.name }), { body: t('printers.deleteBody'), yes: t('common:delete') })) && del.mutate();
  return (
    <Modal open side onClose={onClose} title={isNew ? t('printers.new') : printer.name}
      footer={<>{isNew ? null : <IconButton icon={Trash2} label={t('common:delete')} className="mr-auto text-coral-text" onClick={() => void remove()} />}<Button icon={Printer} disabled={!ok} busy={test.isPending} onClick={() => test.mutate()}>{t('printers.test')}</Button><Button tone="primary" disabled={!ok} busy={save.isPending} onClick={() => save.mutate()}>{t('common:save')}</Button></>}>
      <div className="space-y-5">
        <Field label={t('common:name')}><Input value={p.name} maxLength={60} onChange={(e) => patch({ name: e.target.value })} /></Field>
        <div><p className="mb-1.5 text-sm font-semibold">{t('printers.connection')}</p><Segmented label={t('printers.connection')} value={p.kind} onChange={(kind) => patch({ kind, address: kind === p.kind ? p.address : '' })} options={[{ value: 'network', label: t('printers.kind.network') }, { value: 'windows', label: t('printers.kind.windows') }, { value: 'virtual', label: t('printers.kind.virtual') }]} /></div>
        {p.kind === 'virtual' ? <p className="text-[15px] text-muted">{t('setup:printer.virtualBody')}</p> : (
          <>
            <Field label={p.kind === 'network' ? t('setup:printer.address') : t('printers.windowsName')} hint={p.kind === 'network' ? t('printers.addressHint') : undefined}><Input value={p.address} maxLength={200} className={p.kind === 'network' ? 'num' : ''} placeholder={p.kind === 'network' ? '192.168.1.50' : ''} onChange={(e) => patch({ address: e.target.value })} /></Field>
            <div>
              <Button icon={Search} busy={scan.isPending} onClick={() => scan.mutate()}>{scan.isPending ? t('setup:printer.scanning') : t('setup:printer.scan')}</Button>
              {found ? <div className="mt-3 flex flex-wrap gap-2">{(p.kind === 'network' ? found.hosts : found.names).map((x) => <button key={x} type="button" onClick={() => patch({ address: x })} className="num min-h-11 rounded-ctl border border-line-strong px-3.5 font-medium hover:bg-sunk">{x}</button>)}{(p.kind === 'network' ? found.hosts : found.names).length ? null : <p className="text-[15px] text-muted">{t('setup:printer.nothing')}</p>}</div> : null}
            </div>
          </>
        )}
        <div><p className="mb-1.5 text-sm font-semibold">{t('setup:printer.paper')}</p><Segmented label={t('setup:printer.paper')} value={p.widthDots} onChange={(widthDots) => patch({ widthDots })} options={[{ value: 576, label: '80 mm' }, { value: 384, label: '58 mm' }]} /></div>
        <div>
          <Switch label={t('printers.cutter')} checked={p.cutter} onChange={(cutter) => patch({ cutter })} />
          <Switch label={t('printers.drawer')} hint={t('printers.drawerHint')} checked={p.drawer} onChange={(drawer) => patch({ drawer })} />
          <Switch label={t('printers.buzzer')} hint={t('printers.buzzerHint')} checked={p.buzzer} onChange={(buzzer) => patch({ buzzer })} />
        </div>
        <Field label={t('printers.fallback')} hint={t('printers.fallbackHint')}><Select value={p.fallbackId ?? ''} onChange={(x) => patch({ fallbackId: x || null })} options={[{ value: '', label: t('common:none') }, ...others.map((o) => ({ value: o.id, label: o.name }))]} /></Field>
        <Field label={t('printers.copies')} className="max-w-40"><NumberInput min={1} max={5} value={p.copies} onChange={(copies) => patch({ copies })} /></Field>
        <details className="rounded-card border border-line p-4">
          <summary className="cursor-pointer font-semibold">{t('printers.advanced')}</summary>
          <div className="mt-4 space-y-4">
            <Switch label={t('printers.status')} hint={t('printers.statusHint')} checked={p.reportsStatus} onChange={(reportsStatus) => patch({ reportsStatus })} />
            <Switch label={t('printers.textMode')} hint={t('printers.textModeHint')} checked={p.mode === 'text'} onChange={(on) => patch({ mode: on ? 'text' : 'raster' })} />
            {p.mode === 'text' ? (
              <div>
                <Button busy={tryPages.isPending} disabled={!ok} onClick={() => tryPages.mutate()}>{t('printers.codePages')}</Button>
                <p className="mt-2 text-sm text-muted">{t('printers.codePagesHint')}</p>
                {pages ? <div className="mt-3 flex flex-wrap gap-2">{pages.map((x) => <button key={`${x.codePage}-${x.codePageId}`} type="button" aria-pressed={p.codePage === x.codePage && p.codePageId === x.codePageId} onClick={() => patch({ codePage: x.codePage as PrinterView['codePage'], codePageId: x.codePageId })} className="num min-h-11 rounded-ctl border border-line-strong px-3 font-medium aria-pressed:border-primary aria-pressed:bg-primary-soft aria-pressed:text-primary-text">{x.codePage} / {x.codePageId}</button>)}</div> : null}
              </div>
            ) : null}
          </div>
        </details>
      </div>
    </Modal>
  );
}

const STATE_HUE = { queued: 'amber', sending: 'primary', sent: 'green', unknown: 'coral', failed: 'coral', cancelled: 'gray' } as const;
export default function PrintersSection() {
  const { t } = useTranslation('settings');
  const f = useFormat();
  const { data } = useQuery({ queryKey: ['printing', 'printers'], queryFn: () => api.get<{ printers: PrinterView[]; health: Health[] }>('/printers') });
  const jobs = useQuery({ queryKey: ['printing', 'jobs'], queryFn: () => api.get<Job[]>('/print-jobs') });
  const [edit, setEdit] = useState<{ p: PrinterView; isNew: boolean } | null>(null);
  const [view, setView] = useState<Job | null>(null);
  const retry = useCommand((id: string) => api.post(`/print-jobs/${id}/retry`), { refresh: [['printing']] });
  const cancel = useCommand((id: string) => api.post(`/print-jobs/${id}/cancel`), { refresh: [['printing']] });
  if (!data) return <Loading />;
  const add = () => setEdit({ p: blank(''), isNew: true });
  const nameOf = (id: string) => data.printers.find((p) => p.id === id)?.name ?? t('printers.deleted');
  return (
    <>
      {data.printers.length ? (
        <>
          <Rows>{data.printers.map((p) => {
            const h = data.health.find((x) => x.printerId === p.id);
            return <Row key={p.id} onClick={() => setEdit({ p, isNew: false })} icon={<Printer aria-hidden className="size-6 text-muted" />} title={p.name} sub={[t(`printers.kind.${p.kind}`), p.address, p.widthDots === 576 ? '80 mm' : '58 mm'].filter(Boolean).join(', ')} end={h?.error ? <Badge hue="coral">{t(`printers.error.${h.error}`, { defaultValue: t('printers.error.other') })}</Badge> : <Badge hue="green">{t('printers.ready')}</Badge>} />;
          })}</Rows>
          <Button tone="primary" icon={Plus} onClick={add}>{t('printers.add')}</Button>
        </>
      ) : <Empty icon={Printer} title={t('printers.none')} body={t('printers.noneBody')} action={<Button tone="primary" icon={Plus} onClick={add}>{t('printers.add')}</Button>} />}
      {jobs.data?.length ? (
        <>
          <h2 className="mt-8 mb-2 text-lg font-bold">{t('printers.jobs')}</h2>
          <Rows>{jobs.data.slice(0, 30).map((j) => (
            <Row key={j.id} title={t(`printers.job.${j.kind}`, { defaultValue: j.kind })} sub={`${f.dateTime(j.createdAt)}, ${nameOf(j.printerId)}`} end={
              <span className="flex shrink-0 items-center gap-1">
                <Badge hue={STATE_HUE[j.state]} className="mr-1">{t(`printers.state.${j.state}`)}</Badge>
                {j.kind === 'drawer' ? null : <IconButton icon={Eye} label={t('printers.show')} onClick={() => setView(j)} />}
                {j.state === 'sent' || j.state === 'cancelled' || j.state === 'failed' || j.state === 'unknown' || j.state === 'queued' ? <IconButton icon={RotateCw} label={j.state === 'sent' ? t('printers.again') : t('common:retry')} onClick={() => retry.mutate(j.id)} /> : null}
                {j.state === 'queued' ? <IconButton icon={X} label={t('common:cancel')} onClick={() => cancel.mutate(j.id)} /> : null}
              </span>} />
          ))}</Rows>
        </>
      ) : null}
      {edit ? <PrinterPanel printer={edit.p} isNew={edit.isNew} others={data.printers.filter((x) => x.id !== edit.p.id)} onClose={() => setEdit(null)} /> : null}
      {view ? <Modal open onClose={() => setView(null)} size="sm" title={t(`printers.job.${view.kind}`, { defaultValue: view.kind })}><img src={`/api/print-jobs/${view.id}/preview.png`} alt={t('printers.preview')} className="mx-auto w-full max-w-[300px] bg-white shadow-tile" /></Modal> : null}
    </>
  );
}
