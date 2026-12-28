import type { UpdateView } from '@ubipos/contracts';
import { queryOptions, useQuery } from '@tanstack/react-query';
import { api } from './api.ts';
import { useCan } from './session.ts';

export const updateQuery = queryOptions({ queryKey: ['settings', 'updates'], queryFn: () => api.get<UpdateView>('/updates') });
/** Kurulmayı bekleyen yeni sürümün numarası. Yalnız ayarları yönetene görünür. */
export function useNewVersion(): string | null {
  const allowed = useCan('settings.manage');
  return useQuery({ ...updateQuery, enabled: allowed }).data?.release?.version ?? null;
}
