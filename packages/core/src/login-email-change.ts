/**
 * Login email change request lifecycle rules.
 * FND-CORE-36
 */

import { ValidationError } from './errors.js';
import { type Result } from './result.js';

export const LOGIN_EMAIL_CHANGE_TTL_MS = 24 * 60 * 60 * 1000;

export type LoginEmailChangeRequest = Readonly<{
  currentEmail: string;
  newEmail: string;
  secretHash: string;
  requestedAt: Date;
  confirmedAt: Date | null;
}>;

export type LoginEmailChangeState = 'pending' | 'confirmed' | 'expired';

export function requestLoginEmailChange(input: {
  readonly currentEmail: unknown;
  readonly newEmail: unknown;
  readonly secretHash: unknown;
  readonly now: unknown;
}): Result<LoginEmailChangeRequest, ValidationError> {
  void input;
  throw new Error('не реализовано');
}

export function resolveLoginEmailChangeState(input: {
  readonly request: unknown;
  readonly now: unknown;
}): Result<LoginEmailChangeState, ValidationError> {
  void input;
  throw new Error('не реализовано');
}

export function confirmLoginEmailChange(input: {
  readonly request: unknown;
  readonly secretHash: unknown;
  readonly now: unknown;
}): Result<LoginEmailChangeRequest, ValidationError> {
  void input;
  throw new Error('не реализовано');
}
