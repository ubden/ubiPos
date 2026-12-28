import { QueryClient } from '@tanstack/react-query';

/** Veriyi sunucu olayı tazeler; süre dolduğu için gereksiz istek atılmaz. */
export const queryClient = new QueryClient({
  defaultOptions: { queries: { staleTime: 60_000, gcTime: 10 * 60_000, retry: 1, refetchOnWindowFocus: true, networkMode: 'always' }, mutations: { networkMode: 'always' } },
});
