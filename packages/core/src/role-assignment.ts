/**
 * Role rank and assignment rules for organization members.
 * FND-CORE-60
 */

import { ValidationError } from './errors.js';
import { type Result } from './result.js';

export type OrganizationRole = 'owner' | 'admin' | 'member' | 'guest';

export function roleRank(_role: unknown): Result<number, ValidationError> {
  throw new Error('не реализовано');
}

export function canAssignRole(
  _actorRole: unknown,
  _targetCurrentRole: unknown,
  _targetNewRole: unknown,
): Result<true, ValidationError> {
  throw new Error('не реализовано');
}
