/**
 * Evaluates the MFA requirement status for a user at the current instant.
 * FND-CORE-29
 *
 * `enrollment_required` indicates the user must be prompted to enroll MFA immediately upon login, not that login is forbidden.
 * Administrator reset is represented as `userMfaEnabled: false` by the caller; there is no separate state for it.
 */

import { ValidationError } from './errors.js';
import { err, ok, type Result } from './result.js';

export const MFA_GRACE_PERIOD_MS = 7 * 24 * 60 * 60 * 1000;

export type MfaRequirement =
  | { readonly status: 'enabled' }
  | { readonly status: 'optional' }
  | { readonly status: 'grace'; readonly deadline: Date; readonly remainingMs: number }
  | { readonly status: 'enrollment_required'; readonly deadline: Date };

/**
 * Evaluates whether MFA is enabled, optional, in grace period, or required to be enrolled.
 */
export function resolveMfaRequirement(input: {
  readonly tenantMfaRequired: unknown;
  readonly tenantMfaRequiredSince: unknown;
  readonly userMfaEnabled: unknown;
  readonly now: unknown;
}): Result<MfaRequirement, ValidationError> {
  if (input === null || typeof input !== 'object' || Array.isArray(input)) {
    return err(new ValidationError({ field: 'input', reason: 'invalid_type' }));
  }

  if (typeof input.tenantMfaRequired !== 'boolean') {
    return err(new ValidationError({ field: 'tenantMfaRequired', reason: 'invalid_type' }));
  }

  if (typeof input.userMfaEnabled !== 'boolean') {
    return err(new ValidationError({ field: 'userMfaEnabled', reason: 'invalid_type' }));
  }

  if (!(input.now instanceof Date) || Number.isNaN(input.now.getTime())) {
    return err(new ValidationError({ field: 'now', reason: 'invalid_type' }));
  }

  if (
    input.tenantMfaRequiredSince !== null &&
    (!(input.tenantMfaRequiredSince instanceof Date) ||
      Number.isNaN(input.tenantMfaRequiredSince.getTime()))
  ) {
    return err(new ValidationError({ field: 'tenantMfaRequiredSince', reason: 'invalid_type' }));
  }

  if (input.tenantMfaRequired && input.tenantMfaRequiredSince === null) {
    return err(new ValidationError({ field: 'tenantMfaRequiredSince', reason: 'required' }));
  }

  if (input.userMfaEnabled) {
    return Object.freeze(ok(Object.freeze({ status: 'enabled' as const })));
  }

  if (!input.tenantMfaRequired) {
    return Object.freeze(ok(Object.freeze({ status: 'optional' as const })));
  }

  const sinceMs = (input.tenantMfaRequiredSince as Date).getTime();
  const nowMs = (input.now as Date).getTime();
  const deadlineMs = sinceMs + MFA_GRACE_PERIOD_MS;
  const deadline = new Date(deadlineMs);

  if (nowMs < deadlineMs) {
    const remainingMs = deadlineMs - nowMs;
    return Object.freeze(
      ok(
        Object.freeze({
          status: 'grace' as const,
          deadline,
          remainingMs,
        }),
      ),
    );
  }

  return Object.freeze(
    ok(
      Object.freeze({
        status: 'enrollment_required' as const,
        deadline,
      }),
    ),
  );
}
