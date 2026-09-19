import { type OrganizationRole, type Permission, permission } from '@krona/core';

export const PERMISSION_CONTACTS_READ: Permission = permission('contacts:read');
export const PERMISSION_CONTACTS_WRITE: Permission = permission('contacts:write');
export const PERMISSION_CONTEXT_READ: Permission = permission('context:read');
export const PERMISSION_INVITES_READ: Permission = permission('invites:read');
export const PERMISSION_INVITES_WRITE: Permission = permission('invites:write');
export const PERMISSION_MEMBERS_READ: Permission = permission('members:read');
export const PERMISSION_MEMBERS_WRITE: Permission = permission('members:write');
export const PERMISSION_ORDERS_READ: Permission = permission('orders:read');
export const PERMISSION_ORDERS_WRITE: Permission = permission('orders:write');
export const PERMISSION_ORGANIZATION_READ: Permission = permission('organization:read');
export const PERMISSION_ORGANIZATION_WRITE: Permission = permission('organization:write');
export const PERMISSION_RECORDS_READ: Permission = permission('records:read');
export const PERMISSION_RECORDS_WRITE: Permission = permission('records:write');
export const PERMISSION_SESSION_REVOKE: Permission = permission('session:revoke');
export const PERMISSION_SETTINGS_READ: Permission = permission('settings:read');
export const PERMISSION_SETTINGS_WRITE: Permission = permission('settings:write');

/**
 * The one and only list of every permission the api asks for. The owner role holds exactly this
 * list (see DEFAULT_ROLE_PERMISSIONS.owner, a reference to the same array, never a copy), and the
 * migration 202609190020_owner_permissions_and_roles is checked against it by
 * apps/api/tests/owner-roles-migration.test.ts.
 */
export const ALL_API_PERMISSIONS: readonly Permission[] = Object.freeze([
  PERMISSION_CONTACTS_READ,
  PERMISSION_CONTACTS_WRITE,
  PERMISSION_CONTEXT_READ,
  PERMISSION_INVITES_READ,
  PERMISSION_INVITES_WRITE,
  PERMISSION_MEMBERS_READ,
  PERMISSION_MEMBERS_WRITE,
  PERMISSION_ORDERS_READ,
  PERMISSION_ORDERS_WRITE,
  PERMISSION_ORGANIZATION_READ,
  PERMISSION_ORGANIZATION_WRITE,
  PERMISSION_RECORDS_READ,
  PERMISSION_RECORDS_WRITE,
  PERMISSION_SESSION_REVOKE,
  PERMISSION_SETTINGS_READ,
  PERMISSION_SETTINGS_WRITE,
]);

export const DEFAULT_ROLE_PERMISSIONS: Readonly<Record<OrganizationRole, readonly Permission[]>> = Object.freeze({
  owner: ALL_API_PERMISSIONS,
  admin: Object.freeze([
    PERMISSION_CONTACTS_READ,
    PERMISSION_CONTACTS_WRITE,
    PERMISSION_CONTEXT_READ,
    PERMISSION_INVITES_READ,
    PERMISSION_INVITES_WRITE,
    PERMISSION_MEMBERS_READ,
    PERMISSION_MEMBERS_WRITE,
    PERMISSION_ORDERS_READ,
    PERMISSION_ORDERS_WRITE,
    PERMISSION_ORGANIZATION_READ,
    PERMISSION_RECORDS_READ,
    PERMISSION_RECORDS_WRITE,
    PERMISSION_SESSION_REVOKE,
    PERMISSION_SETTINGS_READ,
  ]),
  member: Object.freeze([
    PERMISSION_CONTACTS_READ,
    PERMISSION_CONTEXT_READ,
    PERMISSION_ORDERS_READ,
    PERMISSION_RECORDS_READ,
  ]),
  guest: Object.freeze([
    PERMISSION_CONTEXT_READ,
  ]),
});

export function getRolePermissions(role: OrganizationRole): readonly Permission[] {
  const perms = DEFAULT_ROLE_PERMISSIONS[role];
  if (perms !== undefined) {
    return perms;
  }
  return Object.freeze([]);
}
