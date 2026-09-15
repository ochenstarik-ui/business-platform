/**
 * Evaluates the MFA requirement status for a user at the current instant.
 * FND-CORE-29
 *
 * `enrollment_required` indicates the user must be prompted to enroll MFA immediately upon login, not that login is forbidden.
 * Administrator reset is represented as `userMfaEnabled: false` by the caller; there is no separate state for it.
 */

import { ValidationError } from './errors.js';
import type { Result } from './result.js';

export const MFA_GRACE_PERIOD_MS = 7 * 24 * 60 * 60 * 1000;

export type MfaRequirement =
  | { readonly status: 'enabled' }
  | { readonly status: 'optional' }
  | { readonly status: 'grace'; readonly deadline: Date; readonly remainingMs: number }
  | { readonly status: 'enrollment_required'; readonly deadline: Date };

/**
 * Evaluates whether MFA is enabled, optional, in grace period, or required to be enrolled.
 */
export function resolveMfaRequirement(_input: {
  readonly tenantMfaRequired: unknown;
  readonly tenantMfaRequiredSince: unknown;
  readonly userMfaEnabled: unknown;
  readonly now: unknown;
}): Result<MfaRequirement, ValidationError> {
  throw new Error('не реализовано');
}
