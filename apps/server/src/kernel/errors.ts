import type { Permission } from '@ubipos/contracts';

/** Kullanıcıya gösterilecek hata: kod arayüzde çevrilir. */
export class AppError extends Error {
  readonly code: string;
  readonly status: number;
  readonly params: Record<string, string | number> | undefined;
  readonly permission: Permission | undefined;
  constructor(code: string, status = 400, opts: { params?: Record<string, string | number>; permission?: Permission } = {}) {
    super(code);
    this.code = code;
    this.status = status;
    this.params = opts.params;
    this.permission = opts.permission;
  }
}
export const notFound = (entity: string) => new AppError('NOT_FOUND', 404, { params: { entity } });
export const conflict = (code: string, params?: Record<string, string | number>) => new AppError(code, 409, params ? { params } : {});
export function must<T>(value: T | undefined | null, entity: string): T {
  if (value === undefined || value === null) throw notFound(entity);
  return value;
}
