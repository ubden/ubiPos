import type { CatalogView } from '@ubipos/contracts';
import type { TaxClass } from '@ubipos/core';
import clsx from 'clsx';
import { ArrowRight, Download, FileUp } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { api } from '../../lib/api.ts';
import { useFormat } from '../../lib/format.ts';
import { useCommand } from '../../lib/hooks.ts';
import { toast } from '../../lib/toast.ts';
import { Badge, Button, Field, Input, Modal, Notice, Segmented, Select, Spinner } from '../../ui/index.ts';
import { downloadText } from './export.ts';
import { cellsToRows, compare, csvMoney, decodeText, FIELDS, guessMapping, type ImportField, type ImportRow, type Mapping, parseCsv, readRows, type Rows, taxFromText, tidyRows, toCsv } from './import-parse.ts';
import { refresh, useTaxClasses } from './parts.tsx';

const LIMIT = 5000;
interface Sheet { name: string; rows: Rows }
async function readFile(file: File): Promise<Sheet[]> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  // xlsx bir zip dosyasıdır; uzantısı yanlış yazılmış dosya da okunur.
  const zip = bytes[0] === 0x50 && bytes[1] === 0x4b;
  if (!zip) {
    if (bytes[0] === 0xd0 && bytes[1] === 0xcf) return [];
    return [{ name: file.name, rows: tidyRows(parseCsv(decodeText(bytes))) }];
  }
  const { default: read } = await import('read-excel-file/universal-single-thread');
  return (await read(file)).map((s) => ({ name: s.sheet, rows: tidyRows(cellsToRows(s.data)) }));
}

export function ImportDialog({ c, onClose }: { c: CatalogView; onClose: () => void }) {
  const { t } = useTranslation('catalog');
  const f = useFormat();
  const [file, setFile] = useState<{ name: string; sheets: Sheet[] } | null>(null);
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  const [over, setOver] = useState(false);
  const open = async (picked: File | undefined) => {
    if (!picked) return;
    setBusy(true);
    setProblem('');
    try {
      const sheets = (await readFile(picked)).filter((s) => s.rows.some((r) => r.filter(Boolean).length > 1));
      if (sheets.length) setFile({ name: picked.name, sheets });
      else setProblem(t('import.unreadable'));
    } catch {
      setProblem(t('import.unreadable'));
    } finally {
      setBusy(false);
    }
  };
  const template = () => {
    const row = (n: 1 | 2 | 3, portion: string, price: number, tax: TaxClass) => [t(`import.sample.category.${n}`), t(`import.sample.name.${n}`), portion, csvMoney(price, f.currency, f.locale), '', t(`tax.${tax}`)];
    downloadText(`${t('import.templateFile')}.csv`, toCsv([FIELDS.map((x) => t(`import.field.${x}`)), row(1, '', 9000, 'food'), row(2, t('portion.full'), 32000, 'food'), row(2, t('import.sample.portion'), 45000, 'food'), row(3, '', 4000, 'soft_drink')], f.locale));
  };
  if (file) return <Preview c={c} file={file} onBack={() => setFile(null)} onClose={onClose} />;
  return (
    <Modal open title={t('import.title')} onClose={onClose}>
      <label onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={(e) => { e.preventDefault(); setOver(false); void open(e.dataTransfer.files[0]); }}
        className={clsx('grid min-h-44 place-content-center justify-items-center gap-2 rounded-card border-2 border-dashed px-6 py-8 text-center focus-within:border-primary', over ? 'border-primary bg-primary-soft' : 'border-line-strong hover:bg-sunk')}>
        <input type="file" accept=".csv,.txt,.tsv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" className="sr-only" disabled={busy} onChange={(e) => { void open(e.target.files?.[0]); e.target.value = ''; }} />
        {busy ? <Spinner /> : <FileUp aria-hidden className="size-8 text-muted" />}
        <span className="text-lg font-bold">{t('import.choose')}</span><span className="text-pretty text-muted">{t('import.kinds')}</span>
      </label>
      {problem ? <div className="mt-4"><Notice hue="coral">{problem}</Notice></div> : null}
      <p className="mt-5 text-[15px] leading-relaxed text-pretty text-muted">{t('import.how')}</p>
      <Button icon={Download} className="mt-3" onClick={template}>{t('import.template')}</Button>
    </Modal>
  );
}

type Show = 'all' | 'error' | 'new' | 'price';
function Preview({ c, file, onBack, onClose }: { c: CatalogView; file: { name: string; sheets: Sheet[] }; onBack: () => void; onClose: () => void }) {
  const { t } = useTranslation('catalog');
  const f = useFormat();
  const classes = useTaxClasses();
  const [at, setAt] = useState('0');
  const rows = (file.sheets[Number(at)] as Sheet).rows;
  const guess = useMemo(() => guessMapping(rows, f.currency), [rows, f.currency]);
  const [own, setOwn] = useState<{ rows: Rows; mapping: Mapping } | null>(null);
  const mapping = own?.rows === rows ? own.mapping : guess.mapping;
  const [fallback, setFallback] = useState('');
  const [taxes, setTaxes] = useState<Record<string, TaxClass>>({});
  const [show, setShow] = useState<Show>('all');

  const list = useMemo(() => compare(readRows(rows, guess.header, mapping, f.currency, fallback), c), [rows, guess.header, mapping, f.currency, fallback, c]);
  const good = list.filter((r) => !r.error);
  const counts = { all: list.length, error: list.length - good.length, new: good.filter((r) => r.state === 'new').length, price: good.filter((r) => r.state === 'price').length };
  // Vergi sınıfı dosyada yoksa yeni ürünler için kategori başına bir kez sorulur.
  const asking = [...new Set(good.filter((r) => r.state === 'new' && !r.taxClass).map((r) => r.category))];
  const taxOf = (category: string): TaxClass => taxes[category] ?? taxFromText(category) ?? 'food';
  const visible = list.filter((r) => show === 'all' || (show === 'error' ? r.error : !r.error && r.state === show));
  const width = Math.max(0, ...rows.slice(0, 50).map((r) => r.length));
  const columns = Array.from({ length: width }, (_, i) => {
    const title = guess.header >= 0 ? rows[guess.header]?.[i] : '';
    const sample = rows.slice(guess.header + 1).find((r) => r[i])?.[i] ?? '';
    return { value: String(i), label: title || `${t('import.column', { n: i + 1 })}${sample ? ` (${sample.slice(0, 24)})` : ''}` };
  }).filter((_, i) => rows.some((r) => r[i]));
  const setField = (field: ImportField, v: string) => {
    const next: Mapping = Object.fromEntries(Object.entries(mapping).filter(([k, i]) => k !== field && String(i) !== v));
    setOwn({ rows, mapping: v ? { ...next, [field]: Number(v) } : next });
  };
  const send = useCommand(() => api.post<{ created: number; updated: number }>('/catalog/import', { rows: good.map((r) => {
    const tax = r.taxClass ?? (r.state === 'new' ? taxOf(r.category) : undefined);
    return { category: r.category, name: r.name, portion: r.portion, price: r.price, description: r.description, ...(tax ? { taxClass: tax } : {}) };
  }) }), { refresh, onDone: (r) => { toast(t('import.done', { created: t('import.created', { count: r.created }), updated: t('import.updated', { count: r.updated }) })); onClose(); } });

  return (
    <Modal open size="xl" title={t('import.title')} subtitle={file.name} onClose={onClose}
      footer={<><Button className="mr-auto" onClick={onBack}>{t('import.other')}</Button><Button tone="primary" busy={send.isPending} disabled={!good.length || good.length > LIMIT} onClick={() => send.mutate()}>{t('import.yes', { count: good.length })}</Button></>}>
      <div className="space-y-5">
        {file.sheets.length > 1 ? <Field label={t('import.sheet')} className="max-w-xs"><Select value={at} onChange={setAt} options={file.sheets.map((s, i) => ({ value: String(i), label: s.name }))} /></Field> : null}
        <fieldset>
          <legend className="mb-2 font-bold">{t('import.columns')}</legend>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
            {FIELDS.map((x) => <Field key={x} label={t(`import.field.${x}`)}><Select value={mapping[x] === undefined ? '' : String(mapping[x])} onChange={(v) => setField(x, v)} options={[{ value: '', label: t('common:none') }, ...columns]} /></Field>)}
          </div>
          {list.some((r) => r.error === 'noCategory') || fallback ? <Field label={t('import.fallback')} hint={t('import.fallbackHint')} className="mt-3 max-w-sm"><Input value={fallback} maxLength={120} list="import-categories" onChange={(e) => setFallback(e.target.value)} /></Field> : null}
          <datalist id="import-categories">{c.categories.map((x) => <option key={x.id} value={x.name} />)}</datalist>
        </fieldset>
        {asking.length ? (
          <fieldset>
            <legend className="font-bold">{t('import.taxTitle')}</legend>
            <p className="mb-2 text-[15px] text-pretty text-muted">{t('import.taxBody')}</p>
            <div className="grid gap-x-5 gap-y-2 sm:grid-cols-2">{asking.map((x) => <div key={x} className="flex items-center gap-3"><span className="min-w-0 flex-1 truncate font-medium">{x}</span><Select label={t('taxOf', { name: x })} value={taxOf(x)} onChange={(v) => setTaxes({ ...taxes, [x]: v })} options={classes.map((k) => ({ value: k.value, label: `${k.label}, ${k.rate}` }))} className="!w-48 shrink-0" /></div>)}</div>
          </fieldset>
        ) : null}
        {good.length > LIMIT ? <Notice hue="coral">{t('import.tooMany', { max: f.number(LIMIT) })}</Notice> : null}
        <div>
          <Segmented<Show> label={t('import.preview')} value={show} onChange={setShow} className="mb-3 sm:w-fit" options={(['all', 'new', 'price', 'error'] as const).map((x) => ({ value: x, label: <>{t(`import.show.${x}`)} <span className="num font-normal">{counts[x]}</span></>, disabled: x !== 'all' && !counts[x] }))} />
          {visible.length ? (
            <ul className="divide-y divide-line rounded-card border border-line">
              {visible.slice(0, 200).map((r) => <PreviewRow key={r.line} r={r} />)}
              {visible.length > 200 ? <li className="px-4 py-3 text-muted">{t('import.rest', { count: visible.length - 200 })}</li> : null}
            </ul>
          ) : <p className="py-6 text-center text-muted">{t('import.noRows')}</p>}
        </div>
      </div>
    </Modal>
  );
}
function PreviewRow({ r }: { r: ImportRow }) {
  const { t } = useTranslation('catalog');
  const f = useFormat();
  return (
    <li className={clsx('flex min-h-12 items-center gap-3 px-4 py-2', r.error && 'bg-coral-soft')}>
      <span className="num w-9 shrink-0 text-sm text-muted">{r.line}</span>
      <span className="min-w-0 flex-1"><span className="font-semibold">{r.name || '–'}</span>{r.portion ? <span className="text-muted">, {r.portion}</span> : null}<span className="block truncate text-sm text-muted">{r.category}</span></span>
      {r.error ? <span className="max-w-[50%] text-right text-[15px] font-medium text-coral-text">{t(`import.error.${r.error}`, { text: r.priceText })}</span> : (
        <span className="num flex shrink-0 items-center gap-1.5 text-[17px] font-semibold">{r.state === 'price' ? <><span className="font-normal text-muted">{f.plain(r.oldPrice ?? 0)}</span><ArrowRight aria-hidden className="size-4 text-muted" /></> : null}{f.plain(r.price)}</span>
      )}
      {r.error ? null : <span className="w-20 text-right max-sm:hidden">{r.state === 'new' ? <Badge hue="green">{t('import.show.new')}</Badge> : r.state === 'price' ? <Badge hue="amber">{t('field.price')}</Badge> : <Badge>{t('import.same')}</Badge>}</span>}
    </li>
  );
}
