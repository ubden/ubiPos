import { useQueryClient } from '@tanstack/react-query';
import { useBlocker } from '@tanstack/react-router';
import { type ReactNode, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button, confirm } from '../ui/index.ts';
import { useCommand } from './hooks.ts';
import { toast } from './toast.ts';

/** Kaydedilene kadar ekranda duran değişiklikler. Başka cihazdaki değişiklik, burada düzenleme yoksa kendiliğinden gelir. */
export function useDraft<T extends object>(source: T, save: (v: T) => Promise<unknown>, refresh: string[] = ['settings']) {
  const qc = useQueryClient();
  const json = JSON.stringify(source);
  const [s, set] = useState({ base: json, value: source, accept: false });
  const dirty = JSON.stringify(s.value) !== s.base;
  if ((json !== s.base && (!dirty || JSON.stringify(s.value) === json)) || s.accept) set({ base: json, value: source, accept: false });
  const { t } = useTranslation();
  const run = useCommand(async (v: T) => {
    await save(v);
    await qc.invalidateQueries({ queryKey: refresh });
  }, { onDone: () => { set((x) => ({ ...x, accept: true })); toast(t('common:saved')); } });
  return {
    value: s.value, dirty, busy: run.isPending,
    patch: (p: Partial<T>) => set((x) => ({ ...x, value: { ...x.value, ...p } })),
    reset: () => set({ base: json, value: source, accept: false }),
    save: () => run.mutate(s.value),
  };
}
type Draft = Pick<ReturnType<typeof useDraft>, 'dirty' | 'busy' | 'reset' | 'save'>;

/** Değişiklik varken altta duran kaydet çubuğu; kaydetmeden çıkışta sorar. */
export function SaveBar({ draft, invalid, children }: { draft: Draft; invalid?: boolean; children?: ReactNode }) {
  const { t } = useTranslation();
  useBlocker({ disabled: !draft.dirty, enableBeforeUnload: draft.dirty, shouldBlockFn: async () => !(await confirm(t('unsaved.title'), { body: t('unsaved.body'), yes: t('unsaved.leave') })) });
  if (!draft.dirty) return null;
  return (
    <div className="animate-rise sticky bottom-0 z-20 -mx-4 mt-6 flex items-center gap-2 border-t border-line bg-card px-4 py-3 sm:mx-0 sm:rounded-card sm:border sm:shadow-pop">
      <span className="min-w-0 flex-1 truncate font-medium text-muted">{children ?? t('unsaved.short')}</span>
      <Button onClick={draft.reset} disabled={draft.busy}>{t('undo')}</Button>
      <Button tone="primary" busy={draft.busy} disabled={invalid} onClick={draft.save}>{t('save')}</Button>
    </div>
  );
}
