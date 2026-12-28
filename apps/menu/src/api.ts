import type { ApiErrorBody, GuestMenu, GuestOrderInput, GuestOrderStatus, GuestTable } from '@ubipos/contracts';

export const token = /\/t\/([\w-]{6,64})\/?$/.exec(location.pathname)?.[1] ?? null;
/** Yönetim ekranındaki çerçeve: veri iletiyle gelir, sunucuya hiçbir şey gönderilmez. */
export const preview = ((): string | null => {
  const origin = new URLSearchParams(location.search).get('preview');
  if (!origin || window.parent === window || !URL.canParse(origin)) return null;
  const u = new URL(origin);
  return u.hostname === location.hostname ? u.origin : null;
})();

export class ApiError extends Error {
  readonly code: string;
  readonly params: Record<string, string | number>;
  constructor(body: Partial<ApiErrorBody>) {
    super(body.error ?? 'OFFLINE');
    this.code = body.error ?? 'OFFLINE';
    this.params = body.params ?? {};
  }
}
async function call<R>(url: string, body?: unknown): Promise<R> {
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), 15_000);
  try {
    const r = await fetch(url, { signal: abort.signal, ...(body ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : {}) });
    const json = await r.json().catch(() => ({}));
    if (!r.ok) throw new ApiError(json as ApiErrorBody);
    return json as R;
  } catch (e) {
    throw e instanceof ApiError ? e : new ApiError({});
  } finally {
    clearTimeout(timer);
  }
}
export const getMenu = (lang: string | null) => call<GuestMenu>(`/api/menu${lang ? `?lang=${lang}` : ''}`);
export const getTable = () => call<GuestTable>(`/api/table/${token}`);
export const callStaff = (kind: 'waiter' | 'bill') => call<GuestTable>('/api/call', { token, kind });
export const sendOrder = (o: Omit<GuestOrderInput, 'token'>) => call<GuestOrderStatus>('/api/order', { ...o, token });

export const imageUrl = (id: string, width: number) => (preview ? `${preview}/api/files/${id}` : `/api/image/${id}?w=${width}`);
