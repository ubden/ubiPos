export const PERMISSION_GROUPS = {
  orders: ['orders.take', 'orders.all_tables', 'orders.move', 'orders.void', 'orders.comp', 'orders.discount', 'orders.price'],
  billing: ['billing.pay', 'billing.refund'],
  cash: ['cash.session', 'cash.movement', 'cash.drawer', 'cash.day_close'],
  kitchen: ['kitchen.view', 'kitchen.sold_out'],
  service: ['guest.manage', 'delivery.manage', 'reservations.manage', 'reservations.overbook'],
  customers: ['customers.view', 'customers.manage', 'customers.account'],
  stock: ['stock.view', 'stock.manage'],
  reports: ['reports.sales', 'reports.financial', 'audit.view'],
  admin: ['catalog.manage', 'floor.manage', 'users.manage', 'devices.manage', 'settings.manage', 'system.backup'],
} as const;

export type PermissionGroup = keyof typeof PERMISSION_GROUPS;
export type Permission = (typeof PERMISSION_GROUPS)[PermissionGroup][number];
export const PERMISSIONS = Object.values(PERMISSION_GROUPS).flat() as Permission[];

/** Sahip rolünden asla çıkarılamayan yetkiler; aksi hâlde kimse ayarlara giremez. */
export const OWNER_LOCKED: readonly Permission[] = ['users.manage', 'settings.manage'];

/** Yönetici PIN'iyle anlık onaylanabilen yetkiler. */
export const APPROVABLE: readonly Permission[] = [
  'orders.void', 'orders.comp', 'orders.discount', 'orders.price', 'orders.move', 'orders.all_tables',
  'billing.refund', 'cash.movement', 'cash.drawer', 'cash.day_close', 'customers.account', 'reservations.overbook',
];

export const DEFAULT_ROLES: Record<string, readonly Permission[]> = {
  owner: PERMISSIONS,
  manager: PERMISSIONS.filter((p) => p !== 'users.manage' && p !== 'system.backup'),
  cashier: [
    'orders.take', 'orders.all_tables', 'orders.move', 'billing.pay', 'cash.session', 'cash.movement', 'cash.drawer',
    'kitchen.view', 'kitchen.sold_out', 'guest.manage', 'delivery.manage', 'reservations.manage', 'reservations.overbook', 'customers.view', 'customers.manage', 'reports.sales',
  ],
  waiter: ['orders.take', 'orders.move', 'guest.manage', 'reservations.manage', 'kitchen.view'],
  kitchen: ['kitchen.view', 'kitchen.sold_out', 'stock.view'],
  courier: ['delivery.manage'],
};
