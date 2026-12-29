import type { CountryCode, VenueType } from '@ubipos/core';
import { z } from 'zod';
import { zColor, zId, zName, zPin } from './common.ts';
import { PERMISSIONS, type Permission } from './permissions.ts';

export const zPermission = z.enum(PERMISSIONS as [Permission, ...Permission[]]);
export const zLogin = z.object({ userId: zId, pin: zPin });
export const zApprove = z.object({ pin: zPin, permission: zPermission });
export const zDeviceMode = z.enum(['register', 'waiter', 'kitchen', 'terminal']);
export type DeviceMode = z.infer<typeof zDeviceMode>;
export const zPairCreate = z.object({ name: zName, mode: zDeviceMode, stationId: zId.nullable().default(null) });
export const zPairClaim = z.object({ code: z.string().trim().min(6).max(12) });
export const zUserInput = z.object({
  name: zName, color: zColor, roleId: zId, pin: zPin.optional(), language: z.string().max(8).nullable().default(null), active: z.boolean().default(true),
  grants: z.array(zPermission).default([]), denies: z.array(zPermission).default([]), areaIds: z.array(zId).default([]),
});
export const zRoleInput = z.object({ name: zName, permissions: z.array(zPermission) });

export interface UserView { id: string; name: string; color: string; roleId: string; language: string | null; active: boolean; isOwner: boolean; grants: Permission[]; denies: Permission[]; areaIds: string[] }
export interface RoleView { id: string; key: string | null; name: string; permissions: Permission[] }
export interface DeviceView { id: string; name: string; mode: DeviceMode; stationId: string | null; registerId: string | null; createdAt: number; lastSeenAt: number | null; current: boolean }

export interface VenueInfo {
  name: string; country: CountryCode; venueType: VenueType; currency: string; timeZone: string; language: string; dayStartMinutes: number;
  /** Mali cihaz yokken Almanya profili yalnızca eğitim amaçlıdır. */
  training: boolean;
  /** Demo verisiyle kurulmuş; gerçek satış için baştan kurulur. */
  demo: boolean;
  /** Yazarkasa bağlı: ödemeler toplanır ve hesap kapanırken tek seferde gönderilir. */
  collectAll: boolean;
  /** Fiş her satışta basılır, kapatılamaz. */
  receiptRequired: boolean;
}
/** Uygulama açılışında ekranın ihtiyaç duyduğu her şey. */
export interface Bootstrap {
  serverId: string; version: string; setupDone: boolean; venue: VenueInfo | null;
  device: { id: string; name: string; mode: DeviceMode; stationId: string | null; registerId: string | null } | null;
  /** Yeni cihaz ancak sunucunun kendisinden veya eşleme koduyla açılır. */
  canSelfPair: boolean;
  /** Güvenli kapı açıksa numarası; kilitli ekran bildirimi açık mı. */
  securePort: number | null; push: boolean;
  user: { id: string; name: string; color: string; language: string | null; permissions: Permission[]; isOwner: boolean; areaIds: string[] } | null;
  users: { id: string; name: string; color: string; roleName: string; roleKey: string | null; pinLength: number; /** Yalnız demoda, örnek kişiler için. */ demoPin?: string }[];
}
