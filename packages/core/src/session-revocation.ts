/**
 * Session revocation rules on password change, MFA change, user request, or account lock.
 * FND-CORE-38
 */

import { ValidationError } from './errors.js';
import type { Result } from './result.js';

export type RevocationCause =
  | 'password_changed'
  | 'mfa_disabled'
  | 'mfa_reset'
  | 'user_request'
  | 'account_locked';

export type RevocableSession = Readonly<{
  id: string;
  issuedAt: Date;
  lastSeenAt: Date;
  revokedAt: Date | null;
}>;

export type RevocationPlan = Readonly<{
  revokeIds: readonly string[];
  keptIds: readonly string[];
  effectiveAt: Date;
}>;

export function planSessionRevocation(_input: {
  readonly sessions: unknown;
  readonly cause: unknown;
  readonly changedAt: unknown;
  readonly keepSessionId: unknown;
}): Result<RevocationPlan, ValidationError> {
  throw new Error('не реализовано');
}

export function isSessionRevoked(_input: {
  readonly session: unknown;
  readonly plan: unknown;
}): Result<boolean, ValidationError> {
  throw new Error('не реализовано');
}
