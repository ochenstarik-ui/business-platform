/**
 * Role rank and assignment rules for organization members.
 * FND-CORE-60
 */

import { ValidationError } from './errors.js';
import { err, ok, type Result } from './result.js';

export type OrganizationRole = 'owner' | 'admin' | 'member' | 'guest';
 
export const ORGANIZATION_ROLES: readonly OrganizationRole[] = Object.freeze([
  'owner',
  'admin',
  'member',
  'guest',
] as const);

const ROLE_RANKS: Readonly<Record<OrganizationRole, number>> = Object.freeze({
  owner: 4,
  admin: 3,
  member: 2,
  guest: 1,
});

export function isOrganizationRole(role: unknown): role is OrganizationRole {
  return typeof role === 'string' && (ORGANIZATION_ROLES as readonly string[]).includes(role);
}

/**
 * Returns numeric rank for an organization role.
 * owner (4) > admin (3) > member (2) > guest (1).
 */
export function roleRank(role: unknown): Result<number, ValidationError> {
  if (!isOrganizationRole(role)) {
    return err(new ValidationError({ field: 'role', reason: 'invalid_role' }));
  }
  return ok(ROLE_RANKS[role]);
}

/**
 * Validates whether an actor can assign a new role to a target member.
 * Rules according to FND-CORE-60:
 * 1. Actor must be owner or admin.
 * 3. Cannot change role of anyone with rank >= actor rank (except owner can change anyone except owner).
 * 2. Cannot assign role higher than own rank.
 * 4. Owner role cannot be assigned via this function (must use ownership transfer).
 * 5. Cannot assign the same role target already has.
 * 6. Invalid roles return ValidationError with the invalid field name and reason 'invalid_role'.
 */
export function canAssignRole(
  actorRole: unknown,
  targetCurrentRole: unknown,
  targetNewRole: unknown,
): Result<true, ValidationError> {
  if (!isOrganizationRole(actorRole)) {
    return err(new ValidationError({ field: 'actorRole', reason: 'invalid_role' }));
  }
  if (!isOrganizationRole(targetCurrentRole)) {
    return err(new ValidationError({ field: 'targetCurrentRole', reason: 'invalid_role' }));
  }
  if (!isOrganizationRole(targetNewRole)) {
    return err(new ValidationError({ field: 'targetNewRole', reason: 'invalid_role' }));
  }

  // 1. Only owner and admin are allowed to assign roles
  if (actorRole !== 'owner' && actorRole !== 'admin') {
    return err(new ValidationError({ field: 'actorRole', reason: 'not_allowed' }));
  }

  const actorRank = ROLE_RANKS[actorRole];
  const targetNewRank = ROLE_RANKS[targetNewRole];
  const targetCurrentRank = ROLE_RANKS[targetCurrentRole];

  // 3. Cannot change role of someone with higher or equal rank
  // (owner can change anyone except owner, i.e. targetCurrentRank >= actorRank works for both)
  if (targetCurrentRank >= actorRank) {
    return err(new ValidationError({ field: 'targetCurrentRole', reason: 'not_allowed' }));
  }

  // 2. Cannot assign a role higher than own rank (e.g. admin cannot assign owner)
  if (targetNewRank > actorRank) {
    return err(new ValidationError({ field: 'targetNewRole', reason: 'not_allowed' }));
  }

  // 4. Owner role cannot be assigned at all (must use ownership transfer)
  if (targetNewRole === 'owner') {
    return err(new ValidationError({ field: 'targetNewRole', reason: 'use_ownership_transfer' }));
  }

  // 5. Cannot assign the same role target already has
  if (targetNewRole === targetCurrentRole) {
    return err(new ValidationError({ field: 'targetNewRole', reason: 'same_role' }));
  }

  return ok(true);
}
