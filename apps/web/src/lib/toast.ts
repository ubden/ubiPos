import { newId } from '@ubipos/core';
import i18next from 'i18next';
import { create } from 'zustand';
import { ApiError, Dismissed } from './api.ts';

export interface Toast { id: string; tone: 'ok' | 'error' | 'info' | 'warn'; text: string; action?: { label: string; run: () => void } | undefined; ms: number }
export const useToasts = create<{ list: Toast[] }>(() => ({ list: [] }));
export const closeToast = (id: string) => useToasts.setState((s) => ({ list: s.list.filter((t) => t.id !== id) }));

export function toast(text: string, opts: { tone?: Toast['tone']; action?: Toast['action']; ms?: number } = {}): void {
  const t: Toast = { id: newId(), tone: opts.tone ?? 'ok', text, action: opts.action, ms: opts.ms ?? (opts.action || opts.tone === 'error' ? 6000 : 2600) };
  useToasts.setState((s) => ({ list: [...s.list.filter((x) => x.text !== text), t].slice(-3) }));
  setTimeout(() => closeToast(t.id), t.ms);
}
export function errorText(e: unknown): string {
  if (!(e instanceof ApiError)) return i18next.t('errors:INTERNAL');
  const params = { ...e.params, ...(e.code === 'NOT_FOUND' ? { entity: i18next.t(`errors:entity.${e.params.entity}`, { defaultValue: '' }) } : {}) };
  return i18next.t(`errors:${e.code}`, { ...params, defaultValue: i18next.t('errors:INTERNAL') });
}
export function showError(e: unknown): void {
  if (e instanceof Dismissed) return;
  if (!(e instanceof ApiError)) console.error(e);
  toast(errorText(e), { tone: 'error' });
}
