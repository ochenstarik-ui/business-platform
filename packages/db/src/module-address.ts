import type { DatabaseClient } from './database-pool.js';

export type ModuleAddress =
  | { readonly state: 'enabled'; readonly address: string }
  | { readonly state: 'disabled' }
  | { readonly state: 'not_installed' };

export type ModuleAddressResolver = (
  moduleId: string,
) => Promise<ModuleAddress> | ModuleAddress;

export function createInstalledModuleResolver(
  _db: DatabaseClient,
  _tenantId: string,
): ModuleAddressResolver {
  throw new Error('не реализовано');
}
