import type { ReportMeta, ReportView } from '@ubipos/contracts';
import { rangeText } from '@ubipos/contracts';
import { Download, FileSpreadsheet, FileText } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ApiError } from '../../lib/api.ts';
import { useCommand } from '../../lib/hooks.ts';
import { useCan } from '../../lib/session.ts';
import { Button, Field, Modal, Segmented } from '../../ui/index.ts';
import { useCells } from './state.ts';

async function save(url: string): Promise<void> {
  const r = await fetch(`/api${url}`, { credentials: 'same-origin' });
  if (!r.ok) throw new ApiError(r.status, await r.json().catch(() => ({})));
  const link = URL.createObjectURL(await r.blob());
  Object.assign(document.createElement('a'), { href: link, download: /filename="([^"]+)"/.exec(r.headers.get('content-disposition') ?? '')?.[1] ?? 'rapor' }).click();
  setTimeout(() => URL.revokeObjectURL(link), 60_000);
}

/** Ekrandaki raporun dosyası ve muhasebeciye verilecek satış dökümü. */
export function DownloadModal({ view, query, meta, onClose }: { view: ReportView; query: string; meta: ReportMeta; onClose: () => void }) {
  const { t, i18n } = useTranslation('reports');
  const e = useCells();
  const financial = useCan('reports.financial');
  const [rows, setRows] = useState<'bills' | 'lines'>('bills');
  const [format, setFormat] = useState<'csv' | 'xlsx'>('csv');
  const [decimal, setDecimal] = useState(meta.decimal);
  const get = useCommand((v: { url: string; key: string }) => save(v.url), { onDone: onClose });
  const busy = (key: string) => get.isPending && get.variables?.key === key;
  const period = new URLSearchParams({ period: 'custom', from: view.from, to: view.to });
  const file = (format: string) => get.mutate({ key: format, url: `/reports/${view.name}/file?${query}&format=${format}&lang=${i18n.language}` });
  return (
    <Modal open size="sm" title={t('download.open')} subtitle={`${t(`name.${view.name}`)}, ${rangeText(view, e)}`} onClose={onClose}>
      <div className="grid grid-cols-2 gap-3">
        <Button size="lg" icon={FileSpreadsheet} busy={busy('xlsx')} disabled={get.isPending} onClick={() => file('xlsx')}>Excel</Button>
        <Button size="lg" icon={FileText} busy={busy('pdf')} disabled={get.isPending} onClick={() => file('pdf')}>PDF</Button>
      </div>
      {financial ? (
        <section className="mt-6 space-y-4 border-t border-line pt-5">
          <div><h3 className="text-lg font-bold">{t('export.title')}</h3><p className="text-pretty text-muted">{t('export.body', { range: rangeText(view, e) })}</p></div>
          <Field label={t('export.rowsLabel')}><Segmented label={t('export.rowsLabel')} value={rows} onChange={setRows} options={(['bills', 'lines'] as const).map((value) => ({ value, label: t(`export.${value}`) }))} /></Field>
          <Field label={t('export.format')}><Segmented label={t('export.format')} value={format} onChange={setFormat} options={[{ value: 'csv', label: 'CSV' }, { value: 'xlsx', label: 'Excel' }]} /></Field>
          {format === 'csv' ? <Field label={t('export.decimal')}><Segmented label={t('export.decimal')} value={decimal} onChange={setDecimal} options={[{ value: 'comma', label: '1234,50' }, { value: 'dot', label: '1234.50' }]} /></Field> : null}
          <Button block icon={Download} busy={busy('dump')} disabled={get.isPending} onClick={() => get.mutate({ key: 'dump', url: `/reports/export?${period}&rows=${rows}&format=${format}&decimal=${decimal}&lang=${i18n.language}` })}>{t('download.dump')}</Button>
        </section>
      ) : null}
    </Modal>
  );
}
