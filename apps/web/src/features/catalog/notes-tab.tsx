import type { CatalogView } from '@ubipos/contracts';
import { newId } from '@ubipos/core';
import { Plus, X } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { api } from '../../lib/api.ts';
import { useCommand } from '../../lib/hooks.ts';
import { toast } from '../../lib/toast.ts';
import { Button, Input, Page, Select } from '../../ui/index.ts';
import { useCatalogPatch } from './parts.tsx';

type Note = CatalogView['notes'][number];
/** Garsonun tek dokunuşla eklediği notlar. Her değişiklikte liste bütün olarak yazılır. */
export function NotesTab({ c }: { c: CatalogView }) {
  const { t } = useTranslation('catalog');
  const { patch, onError } = useCatalogPatch();
  const [extra, setExtra] = useState<string[]>([]);
  const put = useCommand((items: Note[]) => api.put('/note-templates', { items }), { onError });
  const save = (notes: Note[]) => { patch((x) => ({ ...x, notes })); put.mutate(notes); };
  const remove = (n: Note) => {
    const before = c.notes;
    save(before.filter((x) => x.id !== n.id));
    toast(t('deletedNamed', { name: n.text }), { action: { label: t('common:undo'), run: () => save(before) } });
  };
  const has = (id: string) => extra.includes(id) || c.notes.some((n) => n.categoryId === id);
  const rest = c.categories.filter((x) => !has(x.id));
  const sections = [{ id: null, name: t('notes.all'), color: null }, ...c.categories.filter((x) => has(x.id))];
  return (
    <Page className="pt-4">
      <div className="mx-auto max-w-4xl space-y-3">
        <p className="text-pretty text-muted">{t('notes.intro')}</p>
        {sections.map((s) => (
          <section key={s.id ?? 'all'} className="rounded-card border border-line bg-card p-4">
            <h2 className="mb-3 flex items-center gap-2 text-[17px] font-bold">{s.color ? <span aria-hidden className="size-3 rounded-[4px]" style={{ background: s.color }} /> : null}{s.name}</h2>
            <ul className="flex flex-wrap gap-2">
              {c.notes.filter((n) => n.categoryId === s.id).map((n) => <li key={n.id} className="flex h-11 items-center rounded-full border border-line-strong pl-4 font-medium">{n.text}<button type="button" aria-label={t('deleteNamed', { name: n.text })} onClick={() => remove(n)} className="grid size-11 place-items-center rounded-full text-muted hover:text-ink"><X aria-hidden className="size-4" /></button></li>)}
              <li><AddNote name={s.name} onAdd={(text) => { if (!c.notes.some((n) => n.categoryId === s.id && n.text === text)) save([...c.notes, { id: newId(), text, categoryId: s.id }]); }} /></li>
            </ul>
          </section>
        ))}
        {rest.length ? <Select label={t('notes.addCategory')} value="" onChange={(id) => id && setExtra([...extra, id])} className="max-w-xs" options={[{ value: '', label: t('notes.addCategory') }, ...rest.map((x) => ({ value: x.id, label: x.name }))]} /> : null}
      </div>
    </Page>
  );
}
function AddNote({ name, onAdd }: { name: string; onAdd: (text: string) => void }) {
  const { t } = useTranslation('catalog');
  const [text, setText] = useState('');
  return (
    <form className="flex gap-1.5" onSubmit={(e) => { e.preventDefault(); if (text.trim()) onAdd(text.trim()); setText(''); }}>
      <Input value={text} maxLength={80} aria-label={t('notes.addTo', { name })} placeholder={t('notes.example')} onChange={(e) => setText(e.target.value)} className="!w-52" />
      <Button type="submit" tone="soft" icon={Plus} disabled={!text.trim()}>{t('common:add')}</Button>
    </form>
  );
}
