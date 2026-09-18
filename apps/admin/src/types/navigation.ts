/**
 * Navigation types and route definitions for Krona Admin SPA.
 */

export type RouteId =
  | 'dashboard'
  | 'crm'
  | 'contacts'
  | 'companies'
  | 'orders'
  | 'team'
  | 'inventory'
  | 'documents'
  | 'finance'
  | 'tasks'
  | 'marketing'
  | 'analytics'
  | 'site'
  | 'ai-team'
  | 'settings'
  | 'settings/profile'
  | 'modules'
  | 'module-settings'
  | 'directories'
  | 'fields'
  | 'records';


export interface NavItem {
  id: RouteId;
  labelKey: string;
  path: string;
}

export const NAV_ITEMS: readonly NavItem[] = [
  { id: 'dashboard', labelKey: 'navigation:dashboard', path: '#/dashboard' },
  { id: 'crm', labelKey: 'navigation:crm', path: '#/crm' },
  { id: 'orders', labelKey: 'navigation:orders', path: '#/orders' },
  { id: 'team', labelKey: 'navigation:team', path: '#/team' },
  { id: 'inventory', labelKey: 'navigation:inventory', path: '#/inventory' },
  { id: 'documents', labelKey: 'navigation:documents', path: '#/documents' },
  { id: 'finance', labelKey: 'navigation:finance', path: '#/finance' },
  { id: 'tasks', labelKey: 'navigation:tasks', path: '#/tasks' },
  { id: 'marketing', labelKey: 'navigation:marketing', path: '#/marketing' },
  { id: 'analytics', labelKey: 'navigation:analytics', path: '#/analytics' },
  { id: 'site', labelKey: 'navigation:site', path: '#/site' },
  { id: 'ai-team', labelKey: 'navigation:aiTeam', path: '#/ai-team' },
  { id: 'settings', labelKey: 'navigation:settings', path: '#/settings' },
  { id: 'modules', labelKey: 'navigation:modules', path: '#/modules' },
  { id: 'module-settings', labelKey: 'navigation:moduleSettings', path: '#/module-settings' },
  { id: 'directories', labelKey: 'navigation:directories', path: '#/directories' },
  { id: 'fields', labelKey: 'navigation:fields', path: '#/fields' },
  { id: 'records', labelKey: 'navigation:records', path: '#/records' },
] as const;

export const DEFAULT_ROUTE: RouteId = 'dashboard';

export function parseRouteFromHash(hash: string): RouteId {
  const cleanPath = hash.replace(/^#\/?/, '').split('?')[0]?.replace(/\/+$/, '') ?? '';
  if (cleanPath === 'settings/profile' || cleanPath.startsWith('settings/profile/')) {
    return 'settings/profile';
  }
  if (cleanPath === 'crm/companies' || cleanPath.startsWith('crm/companies/')) {
    return 'companies';
  }
  if (cleanPath === 'crm/contacts' || cleanPath.startsWith('crm/contacts/')) {
    return 'contacts';
  }
  const topSegment = cleanPath.split('/')[0] ?? '';
  const validRoutes: RouteId[] = [
    'dashboard',
    'crm',
    'contacts',
    'companies',
    'orders',
    'team',
    'inventory',
    'documents',
    'finance',
    'tasks',
    'marketing',
    'analytics',
    'site',
    'ai-team',
    'settings',
    'modules',
    'module-settings',
    'directories',
    'fields',
    'records',
  ];
  if (validRoutes.includes(topSegment as RouteId)) {
    return topSegment as RouteId;
  }
  return DEFAULT_ROUTE;
}
