/**
 * Navigation types and route definitions for Krona Admin SPA.
 */

export type RouteId =
  | 'dashboard'
  | 'crm'
  | 'contacts'
  | 'companies'
  | 'orders'
  | 'inventory'
  | 'finance'
  | 'settings'
  | 'settings/profile';


export interface NavItem {
  id: RouteId;
  labelKey: string;
  path: string;
}

export const NAV_ITEMS: readonly NavItem[] = [
  { id: 'dashboard', labelKey: 'navigation:dashboard', path: '#/dashboard' },
  { id: 'crm', labelKey: 'navigation:crm', path: '#/crm' },
  { id: 'orders', labelKey: 'navigation:orders', path: '#/orders' },
  { id: 'inventory', labelKey: 'navigation:inventory', path: '#/inventory' },
  { id: 'finance', labelKey: 'navigation:finance', path: '#/finance' },
  { id: 'settings', labelKey: 'navigation:settings', path: '#/settings' },
] as const;

export const DEFAULT_ROUTE: RouteId = 'dashboard';

export function parseRouteFromHash(hash: string): RouteId {
  const clean = hash.replace(/^#\/?/, '').split('/')[0]?.split('?')[0];
  const validRoutes: RouteId[] = ['dashboard', 'crm', 'orders', 'inventory', 'finance', 'settings'];
  if (validRoutes.includes(clean as RouteId)) {
    return clean as RouteId;
  }
  return DEFAULT_ROUTE;
}
