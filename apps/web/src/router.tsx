import type { Permission } from '@ubipos/contracts';
import { createRootRoute, createRoute, createRouter, lazyRouteComponent, redirect } from '@tanstack/react-router';
import type { ComponentType } from 'react';
import type { Bootstrap } from '@ubipos/contracts';
import { queryClient } from './lib/query.ts';
import { Forbidden, NotFound, RouteCrash, Shell } from './shell/shell.tsx';
import { Loading } from './ui/index.ts';

const root = createRootRoute({ component: Shell, notFoundComponent: NotFound });
const boot = () => queryClient.getQueryData<Bootstrap>(['bootstrap']);
const allowed = (p: Permission[]) => {
  const b = boot();
  if (!b?.user) return b?.device?.mode === 'kitchen' && p.includes('kitchen.view');
  return p.length === 0 || p.some((x) => b.user?.permissions.includes(x));
};

/** Her ekran ayrı parçadır; telefon yalnız kullandığı ekranı indirir. */
const page = <P extends string>(path: P, load: () => Promise<{ default: ComponentType }>, perms: Permission[] = []) =>
  createRoute({
    getParentRoute: () => root, path,
    beforeLoad: () => {
      if (!allowed(perms)) throw redirect({ to: '/forbidden' as never });
    },
    component: lazyRouteComponent(load),
  });

/** Cihazın görevine göre ilk ekran. */
export function homeOf(b: Bootstrap | undefined): string {
  const can = (p: Permission) => !!b?.user?.permissions.includes(p);
  if (b?.device?.mode === 'kitchen' || (can('kitchen.view') && !can('orders.take'))) return '/kitchen';
  if (can('orders.take')) return '/floor';
  if (can('delivery.manage')) return '/delivery';
  if (can('reports.sales')) return '/reports';
  if (can('stock.view')) return '/stock';
  return '/me';
}
const index = createRoute({ getParentRoute: () => root, path: '/', beforeLoad: () => { throw redirect({ to: homeOf(boot()) as never }); } });
const forbidden = createRoute({ getParentRoute: () => root, path: '/forbidden', component: Forbidden });

const routeTree = root.addChildren([
  index, forbidden,
  page('/me', () => import('./shell/more.tsx')),
  page('/floor', () => import('./features/floor/floor-page.tsx'), ['orders.take']),
  page('/floor/edit', () => import('./features/floor/editor-page.tsx'), ['floor.manage']),
  page('/order/$id', () => import('./features/pos/order-page.tsx'), ['orders.take', 'delivery.manage']),
  page('/quick', () => import('./features/pos/quick-page.tsx'), ['orders.take']),
  page('/kitchen', () => import('./features/kitchen/kitchen-page.tsx'), ['kitchen.view']),
  page('/cash', () => import('./features/cash/cash-page.tsx'), ['billing.pay', 'cash.session', 'cash.day_close']),
  page('/bills', () => import('./features/cash/bills-page.tsx'), ['billing.pay']),
  page('/day', () => import('./features/cash/day-page.tsx'), ['cash.day_close', 'cash.session']),
  page('/delivery', () => import('./features/delivery/delivery-page.tsx'), ['delivery.manage']),
  page('/reservations', () => import('./features/reservations/reservations-page.tsx'), ['reservations.manage']),
  page('/customers', () => import('./features/customers/customers-page.tsx'), ['customers.view']),
  page('/reports', () => import('./features/reports/reports-page.tsx'), ['reports.sales', 'reports.financial']),
  page('/reports/$report', () => import('./features/reports/reports-page.tsx'), ['reports.sales', 'reports.financial']),
  page('/menu', () => import('./features/catalog/catalog-page.tsx'), ['catalog.manage']),
  page('/menu/layout', () => import('./features/catalog/layout-page.tsx'), ['catalog.manage']),
  page('/menu/qr', () => import('./features/qrmenu/qrmenu-page.tsx'), ['catalog.manage']),
  page('/stock', () => import('./features/stock/stock-page.tsx'), ['stock.view']),
  page('/settings', () => import('./features/settings/settings-page.tsx'), ['settings.manage', 'users.manage', 'devices.manage', 'system.backup', 'audit.view']),
  page('/settings/$section', () => import('./features/settings/settings-page.tsx'), ['settings.manage', 'users.manage', 'devices.manage', 'system.backup', 'audit.view']),
]);
export const router = createRouter({ routeTree, basepath: import.meta.env.BASE_URL, defaultPendingComponent: Loading, defaultErrorComponent: RouteCrash, defaultPendingMs: 150, defaultPendingMinMs: 0, defaultPreload: 'intent' });
declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router;
  }
}
