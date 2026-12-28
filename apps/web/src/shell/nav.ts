import type { Permission } from '@ubipos/contracts';
import { BarChart3, Bike, BookOpen, Boxes, CalendarDays, ChefHat, LayoutGrid, type LucideIcon, Settings, ShoppingBag, Users, Wallet } from 'lucide-react';

export interface NavItem { to: string; key: string; icon: LucideIcon; perms: Permission[] }
/** Sıra kullanım sıklığına göredir; yönetim ekranları sonda durur. */
export const NAV: NavItem[] = [
  { to: '/floor', key: 'floor', icon: LayoutGrid, perms: ['orders.take'] },
  { to: '/quick', key: 'quick', icon: ShoppingBag, perms: ['orders.take'] },
  { to: '/kitchen', key: 'kitchen', icon: ChefHat, perms: ['kitchen.view'] },
  { to: '/delivery', key: 'delivery', icon: Bike, perms: ['delivery.manage'] },
  { to: '/reservations', key: 'reservations', icon: CalendarDays, perms: ['reservations.manage'] },
  { to: '/cash', key: 'cash', icon: Wallet, perms: ['billing.pay', 'cash.session', 'cash.day_close'] },
  { to: '/customers', key: 'customers', icon: Users, perms: ['customers.view'] },
  { to: '/reports', key: 'reports', icon: BarChart3, perms: ['reports.sales', 'reports.financial'] },
  { to: '/menu', key: 'catalog', icon: BookOpen, perms: ['catalog.manage'] },
  { to: '/stock', key: 'stock', icon: Boxes, perms: ['stock.view'] },
  { to: '/settings', key: 'settings', icon: Settings, perms: ['settings.manage', 'users.manage', 'devices.manage', 'system.backup', 'audit.view'] },
];
/** Telefonda altta duranlar; kalanı "Daha fazla" ekranındadır. */
export const MOBILE = ['floor', 'kitchen', 'quick', 'delivery', 'cash'];
