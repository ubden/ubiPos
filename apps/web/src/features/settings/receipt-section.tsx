import { applyPreset, LOCKED, PRESETS, type ReceiptSettings, type Section, SECTION_ALIGNS, SECTION_SIZES, type SectionType, styleOf, TEMPLATE_KINDS, type TemplateKind, type TemplatesView } from '@ubipos/contracts';
import { newId } from '@ubipos/core';
import { useQuery } from '@tanstack/react-query';
import clsx from 'clsx';
import { AlignCenter, AlignLeft, AlignRight, ChevronDown, Lock, Plus, Printer, Trash2 } from 'lucide-react';
import { type ReactNode, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { api } from '../../lib/api.ts';
import { SaveBar, useDraft } from '../../lib/draft.tsx';
import { useCommand, useDebounced, useWide } from '../../lib/hooks.ts';
import { useSettings } from '../../lib/session.ts';
import { toast } from '../../lib/toast.ts';
import { Button, Chip, Field, IconButton, Input, Loading, Segmented, Switch, Textarea, Toggle } from '../../ui/index.ts';
import { SortableList } from '../../ui/sortable.tsx';
import { Two } from './parts.tsx';

interface Value { sections: Record<TemplateKind, Section[]>; receipt: ReceiptSettings }
const ALIGN = { left: AlignLeft, center: AlignCenter, right: AlignRight };

export default function ReceiptSection() {
  const { data } = useQuery({ queryKey: ['settings', 'templates'], queryFn: () => api.get<TemplatesView>('/print-templates') });
  const { receipt } = useSettings();
  return data ? <Editor saved={{ sections: data.templates, receipt }} /> : <Loading />;
}

function Editor({ saved }: { saved: Value }) {
  const { t } = useTranslation('templates');
  const wide = useWide();
  const [kind, setKind] = useState<TemplateKind>('receipt');
  const [open, setOpen] = useState<string | null>(null);
  const [tab, setTab] = useState<'layout' | 'preview'>('layout');
  const d = useDraft<Value>(saved, async (v) => {
    for (const k of TEMPLATE_KINDS) if (JSON.stringify(v.sections[k]) !== JSON.stringify(saved.sections[k])) await api.put(`/print-templates/${k}`, { sections: v.sections[k] });
    if (JSON.stringify(v.receipt) !== JSON.stringify(saved.receipt)) await api.put('/settings/receipt', v.receipt);
  });
  const { receipt } = d.value;
  const list = d.value.sections[kind];
  const setList = (next: Section[]) => d.patch({ sections: { ...d.value.sections, [kind]: next } });
  const patch = (id: string, p: Partial<Section>) => setList(list.map((s) => (s.id === id ? { ...s, ...p } : s)));
  const add = (type: 'text' | 'qr') => {
    const id = newId();
    setList([...list, { id, type, on: true, size: 'md', align: 'center', bold: false, line: false, text: '', caption: '' }]);
    setOpen(id);
  };
  const print = useCommand(() => api.post(`/print-templates/${kind}/print`, { sections: list, receipt }), { onDone: () => toast(t('sent')) });
  const label = (s: Section) => (kind === 'kitchen' && s.type === 'title' ? t('kitchenTitle') : kind === 'kitchen' && s.type === 'info' ? t('kitchenInfo') : kind === 'kitchen' && s.type === 'staff' ? t('kitchenStaff') : t(`section.${s.type}`));
  const preview = <Preview kind={kind} sections={list} receipt={receipt} action={<Button icon={Printer} busy={print.isPending} onClick={() => print.mutate()}>{t('tryPrint')}</Button>} />;
  const layout = (
    <div>
      <div className="mb-4 flex flex-wrap items-center gap-2"><span className="mr-1 text-sm font-semibold text-muted">{t('preset.title')}</span>{PRESETS.map((p) => <Chip key={p} onClick={() => setList(applyPreset(kind, p, list))}>{t(`preset.${p}`)}</Chip>)}</div>
      <p className="mb-2 text-[15px] text-muted">{t('layoutHint')}</p>
      <SortableList items={list} nameOf={label} onSort={setList} className="divide-y divide-line overflow-hidden rounded-card border border-line bg-card">
        {(s, handle) => {
          const on = open === s.id;
          return (
            <div>
              <div className="flex min-h-14 items-center gap-1.5 pr-3 pl-3">
                {handle}
                <button type="button" aria-expanded={on} aria-label={t('edit', { name: label(s) })} onClick={() => setOpen(on ? null : s.id)} className={clsx('flex min-h-14 min-w-0 flex-1 items-center gap-2 text-left', !s.on && 'text-muted')}>
                  <span className="min-w-0 flex-1"><span className="block truncate font-semibold">{label(s)}</span>{s.text ? <span className="block truncate text-sm text-muted">{s.text}</span> : null}</span>
                  <ChevronDown aria-hidden className={clsx('size-5 shrink-0 text-muted transition-transform', on && 'rotate-180')} />
                </button>
                {LOCKED[kind].includes(s.type) ? <span title={t('always')} className="grid h-11 w-13 shrink-0 place-items-center text-muted"><Lock aria-label={t('always')} className="size-[18px]" /></span> : <Toggle label={t('show', { name: label(s) })} checked={s.on} onChange={(v) => patch(s.id, { on: v })} />}
              </div>
              {on ? <Options s={s} patch={(p) => patch(s.id, p)} remove={s.type === 'text' || s.type === 'qr' ? () => setList(list.filter((x) => x.id !== s.id)) : undefined}
                receipt={receipt} setReceipt={(p) => d.patch({ receipt: { ...receipt, ...p } })} /> : null}
            </div>
          );
        }}
      </SortableList>
      <div className="mt-3 flex flex-wrap gap-2"><Button icon={Plus} onClick={() => add('text')}>{t('addText')}</Button>{kind === 'kitchen' ? null : <Button icon={Plus} onClick={() => add('qr')}>{t('addQr')}</Button>}</div>
      {kind === 'pre_bill' ? <div className="mt-5 rounded-card border border-line bg-card px-4 py-1.5"><Switch label={t('preBill')} hint={t('preBillHint')} checked={receipt.printPreBill} onChange={(printPreBill) => d.patch({ receipt: { ...receipt, printPreBill } })} /></div> : null}
    </div>
  );
  return (
    <>
      <Segmented label={t('pick')} value={kind} onChange={(k) => { setKind(k); setOpen(null); }} options={TEMPLATE_KINDS.map((k) => ({ value: k, label: t(`kind.${k}`) }))} className="mb-4" />
      {wide ? <div className="grid items-start gap-5 lg:grid-cols-[1fr_320px]">{layout}<div className="lg:sticky lg:top-0">{preview}</div></div> : (
        <><Segmented size="sm" label={t('preview')} value={tab} onChange={setTab} options={[{ value: 'layout', label: t('layout') }, { value: 'preview', label: t('preview') }]} className="mb-4" />{tab === 'layout' ? layout : preview}</>
      )}
      <SaveBar draft={d} />
    </>
  );
}

function Options({ s, patch, remove, receipt, setReceipt }: { s: Section; patch: (p: Partial<Section>) => void; remove: (() => void) | undefined; receipt: ReceiptSettings; setReceipt: (p: Partial<ReceiptSettings>) => void }) {
  const { t } = useTranslation('templates');
  const { venue } = useSettings();
  const can = styleOf(s.type);
  const hint: Partial<Record<SectionType, string>> = { fiscal: t('fiscalHint'), customer: t('customerHint'), ...(venue.logoId ? {} : { logo: t('noLogo') }) };
  return (
    <div className="space-y-4 border-t border-line bg-sunk/50 px-4 py-4">
      {hint[s.type] ? <p className="text-[15px] text-pretty text-muted">{hint[s.type]}</p> : null}
      {s.type === 'text' ? <Field label={t('text')} hint={t('textHint')}><Textarea rows={2} maxLength={400} value={s.text} onChange={(e) => patch({ text: e.target.value })} /></Field> : null}
      {s.type === 'qr' ? <Two><Field label={t('link')} hint={t('linkHint')}><Input inputMode="url" maxLength={400} value={s.text} placeholder="https://" onChange={(e) => patch({ text: e.target.value })} /></Field><Field label={t('caption')}><Input maxLength={80} value={s.caption} onChange={(e) => patch({ caption: e.target.value })} /></Field></Two> : null}
      {s.type === 'wifi' ? <Two><Field label={t('wifiName')}><Input maxLength={60} value={receipt.wifiName} onChange={(e) => setReceipt({ wifiName: e.target.value })} /></Field><Field label={t('wifiPassword')}><Input maxLength={60} autoComplete="off" value={receipt.wifiPassword} onChange={(e) => setReceipt({ wifiPassword: e.target.value })} /></Field></Two> : null}
      {can.size ? <div><p className="mb-1.5 text-sm font-semibold">{t('size')}</p><Segmented size="sm" label={t('size')} value={s.size} onChange={(size) => patch({ size })} options={SECTION_SIZES.map((v) => ({ value: v, label: t(`sizes.${v}`) }))} /></div> : null}
      {can.align ? <div><p className="mb-1.5 text-sm font-semibold">{t('align')}</p><Segmented size="sm" label={t('align')} value={s.align} onChange={(align) => patch({ align })} options={SECTION_ALIGNS.map((v) => ({ value: v, label: t(`aligns.${v}`), icon: ALIGN[v] }))} /></div> : null}
      <div>
        {can.bold ? <Switch label={t('bold')} checked={s.bold} onChange={(bold) => patch({ bold })} /> : null}
        <Switch label={t('line')} checked={s.line} onChange={(line) => patch({ line })} />
      </div>
      {remove ? <IconButton icon={Trash2} label={t('common:delete')} className="text-coral-text" onClick={remove} /> : null}
    </div>
  );
}

function Preview({ kind, sections, receipt, action }: { kind: TemplateKind; sections: Section[]; receipt: ReceiptSettings; action: ReactNode }) {
  const { t } = useTranslation('templates');
  const [widthDots, setWidth] = useState<576 | 384>(576);
  const shown = useDebounced(JSON.stringify({ sections, receipt, widthDots }), 300);
  const { data } = useQuery({ queryKey: ['template-preview', kind, shown], queryFn: () => api.post<{ image: string }>(`/print-templates/${kind}/preview`, JSON.parse(shown)), placeholderData: (x) => x, staleTime: 60_000 });
  return (
    <div className="rounded-card bg-sunk p-4">
      <Segmented size="sm" label={t('paper')} value={widthDots} onChange={setWidth} options={[{ value: 576, label: '80 mm' }, { value: 384, label: '58 mm' }]} className="mb-3 bg-line!" />
      {data ? <img src={data.image} alt={t('preview')} style={{ maxWidth: widthDots === 576 ? 290 : 210 }} className="mx-auto w-full bg-white p-2 shadow-tile" /> : <Loading />}
      <div className="mt-4 grid">{action}</div>
    </div>
  );
}
