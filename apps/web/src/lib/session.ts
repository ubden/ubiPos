import type { Bootstrap, OrderSettings, Permission, PrivacySettings, ReceiptSettings, VenueInfo, VenueSettings } from '@ubipos/contracts';
import type { CountryCode } from '@ubipos/core';
import { useQuery, useSuspenseQuery } from '@tanstack/react-query';
import { api } from './api.ts';
import { queryClient } from './query.ts';

export const bootstrapQuery = { queryKey: ['bootstrap'], queryFn: () => api.get<Bootstrap>('/bootstrap'), staleTime: 60_000, retry: 100, retryDelay: 1500 };
export const useBootstrap = () => useQuery(bootstrapQuery);

export interface Session {
  user: NonNullable<Bootstrap['user']> | null;
  users: Bootstrap['users'];
  device: NonNullable<Bootstrap['device']>;
  venue: VenueInfo;
  can: (p: Permission) => boolean;
}
/** Uygulama kabuğunun içinde her zaman doludur. */
export function useSession(): Session {
  const { data } = useSuspenseQuery(bootstrapQuery);
  const user = data.user;
  const device = data.device as Session['device'];
  return { user, users: data.users, device, venue: data.venue as VenueInfo, can: (p) => user?.permissions.includes(p) ?? (device?.mode === 'kitchen' && p === 'kitchen.view') };
}
export const useCan = (p: Permission): boolean => useSession().can(p);

export interface AllSettings { country: CountryCode; venue: VenueSettings; receipt: ReceiptSettings; orders: OrderSettings; privacy: PrivacySettings }
export const settingsQuery = { queryKey: ['settings'], queryFn: () => api.get<AllSettings>('/settings') };
export const useSettings = () => useSuspenseQuery(settingsQuery).data;

export async function lock(): Promise<void> {
  await api.post('/auth/logout').catch(() => {});
  queryClient.removeQueries({ predicate: (q) => q.queryKey[0] !== 'bootstrap' });
  await queryClient.invalidateQueries({ queryKey: ['bootstrap'] });
}
