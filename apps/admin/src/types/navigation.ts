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
  | 'roles'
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
  | 'directories';


export interface NavItem {
  id: RouteId;
  labelKey: string;
  path: string;
}

// Modules and their settings are the platform owner's business, not the tenant's, so they
// are not offered here. Fields and records belong to a directory and are reached through it.
export const NAV_ITEMS: readonly NavItem[] = [
  { id: 'dashboard', labelKey: 'navigation:dashboard', path: '#/dashboard' },
  { id: 'crm', labelKey: 'navigation:crm', path: '#/crm' },
  { id: 'orders', labelKey: 'navigation:orders', path: '#/orders' },
  { id: 'team', labelKey: 'navigation:team', path: '#/team' },
  { id: 'roles', labelKey: 'navigation:roles', path: '#/roles' },
  { id: 'inventory', labelKey: 'navigation:inventory', path: '#/inventory' },
  { id: 'documents', labelKey: 'navigation:documents', path: '#/documents' },
  { id: 'finance', labelKey: 'navigation:finance', path: '#/finance' },
  { id: 'tasks', labelKey: 'navigation:tasks', path: '#/tasks' },
  { id: 'marketing', labelKey: 'navigation:marketing', path: '#/marketing' },
  { id: 'analytics', labelKey: 'navigation:analytics', path: '#/analytics' },
  { id: 'site', labelKey: 'navigation:site', path: '#/site' },
  { id: 'ai-team', labelKey: 'navigation:aiTeam', path: '#/ai-team' },
  { id: 'settings', labelKey: 'navigation:settings', path: '#/settings' },
  { id: 'directories', labelKey: 'navigation:directories', path: '#/directories' },
] as const;

export const DEFAULT_ROUTE: RouteId = 'dashboard';

export const DIRECTORIES_PATH = '#/directories';

function cleanHashPath(hash: string): string {
  return hash.replace(/^#\/?/, '').split('?')[0]?.replace(/\/+$/, '') ?? '';
}

export function parseRouteFromHash(hash: string): RouteId {
  const cleanPath = cleanHashPath(hash);
  if (cleanPath === 'settings/profile' || cleanPath.startsWith('settings/profile/')) {
    return 'settings/profile';
  }
  if (cleanPath === 'crm/companies' || cleanPath.startsWith('crm/companies/')) {
    return 'companies';
  }
  if (cleanPath === 'crm/contacts' || cleanPath.startsWith('crm/contacts/')) {
    return 'contacts';
  }
  if (cleanPath === 'directories' || cleanPath.startsWith('directories/')) {
    return 'directories';
  }
  const topSegment = cleanPath.split('/')[0] ?? '';
  const validRoutes: RouteId[] = [
    'dashboard',
    'crm',
    'contacts',
    'companies',
    'orders',
    'team',
    'roles',
    'inventory',
    'documents',
    'finance',
    'tasks',
    'marketing',
    'analytics',
    'site',
    'ai-team',
    'settings',
    'directories',
  ];
  if (validRoutes.includes(topSegment as RouteId)) {
    return topSegment as RouteId;
  }
  return DEFAULT_ROUTE;
}

// The two sections of one directory's page. Fields come first: without them there is
// nothing to write a record into.
export type DirectorySection = 'fields' | 'records';

export interface ParsedDirectoryHash {
  // The directory identifier (its slug) from `#/directories/<slug>`; null on the list itself.
  slug: string | null;
  section: DirectorySection;
}

export const DIRECTORY_LIST: ParsedDirectoryHash = { slug: null, section: 'fields' };

export function parseDirectoryHash(hash: string): ParsedDirectoryHash {
  const parts = cleanHashPath(hash).split('/');
  const slug = parts[1];
  if (parts[0] !== 'directories' || slug === undefined || slug === '') {
    return DIRECTORY_LIST;
  }
  return {
    slug: decodeURIComponent(slug),
    section: parts[2] === 'records' ? 'records' : 'fields',
  };
}

export function buildDirectoryHash(slug: string, section: DirectorySection = 'fields'): string {
  const base = `${DIRECTORIES_PATH}/${encodeURIComponent(slug)}`;
  return section === 'records' ? `${base}/records` : base;
}
