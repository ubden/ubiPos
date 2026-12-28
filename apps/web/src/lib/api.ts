import type { ApiErrorBody } from '@ubipos/contracts';
import { newId } from '@ubipos/core';
import { askApproval } from './approval.ts';
import { queryClient } from './query.ts';

export class ApiError extends Error {
  readonly code: string;
  readonly status: number;
  readonly params: Record<string, string | number>;
  readonly permission: string | undefined;
  constructor(status: number, body: Partial<ApiErrorBody>) {
    super(body.error ?? 'INTERNAL');
    this.code = body.error ?? 'INTERNAL';
    this.status = status;
    this.params = body.params ?? {};
    this.permission = body.permission;
  }
}
/** Kullanıcı yönetici onayı penceresini kapattı; hata göstermeye gerek yok. */
export class Dismissed extends Error {}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

async function send(method: Method, url: string, body: unknown, commandId: string, approval?: string): Promise<Response> {
  // Bağlantı kopsa da aynı komut kimliğiyle yeniden denenir; sunucu ikinci kez işlemez.
  const waits = method === 'GET' ? [0] : [0, 400, 1200, 2500];
  let last: unknown;
  for (const ms of waits) {
    if (ms) await wait(ms);
    try {
      const form = body instanceof FormData;
      return await fetch(`/api${url}`, {
        method, credentials: 'same-origin', signal: AbortSignal.timeout(form ? 600_000 : 30_000),
        headers: { ...(method === 'GET' ? {} : { 'x-command-id': commandId }), ...(body === undefined || form ? {} : { 'content-type': 'application/json' }), ...(approval ? { 'x-approval': approval } : {}) },
        ...(body === undefined ? (method === 'GET' ? {} : {}) : { body: form ? (body as FormData) : JSON.stringify(body) }),
      });
    } catch (e) {
      last = e;
    }
  }
  void last;
  throw new ApiError(0, { error: 'OFFLINE' });
}

async function request<T>(method: Method, url: string, body?: unknown): Promise<T> {
  const id = newId();
  const payload = method === 'GET' || method === 'DELETE' ? undefined : (body ?? {});
  let res = await send(method, url, payload, id);
  if (res.status === 403) {
    const err = (await res.clone().json().catch(() => ({}))) as Partial<ApiErrorBody>;
    if (err.permission) {
      const token = await askApproval(err.permission);
      if (token === null) throw new Dismissed();
      if (token) res = await send(method, url, payload, id, token);
    }
  }
  const json = res.headers.get('content-type')?.includes('json') ? await res.json() : null;
  if (!res.ok) {
    if (res.status === 401) void queryClient.invalidateQueries({ queryKey: ['bootstrap'] });
    throw new ApiError(res.status, (json ?? {}) as ApiErrorBody);
  }
  return json as T;
}

export const api = {
  get: <T>(url: string) => request<T>('GET', url),
  post: <T = unknown>(url: string, body?: unknown) => request<T>('POST', url, body),
  put: <T = unknown>(url: string, body?: unknown) => request<T>('PUT', url, body),
  patch: <T = unknown>(url: string, body?: unknown) => request<T>('PATCH', url, body),
  del: <T = unknown>(url: string) => request<T>('DELETE', url),
  upload: async (file: File): Promise<string> => {
    const form = new FormData();
    form.append('file', file);
    return (await request<{ id: string }>('POST', '/files', form)).id;
  },
};
/** Küçük gösterilen görselde `width` verilir; yoğun ekranda bir üst boy iner. */
export const fileUrl = (id: string, width?: number) => `/api/files/${id}${width ? `?w=${Math.round(width * Math.min(2, window.devicePixelRatio || 1))}` : ''}`;
