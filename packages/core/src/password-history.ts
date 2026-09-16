import { ValidationError } from './errors.js';
import type { Result } from './result.js';

export const PASSWORD_HISTORY_DEPTH = 5;
export const PASSWORD_MIN_AGE_MS = 24 * 60 * 60 * 1000;

export type PasswordHistoryEntry = Readonly<{
  hash: string;
  changedAt: Date;
}>;

export type PasswordChangeRejection =
  | { readonly reason: 'reused'; readonly position: number }
  | { readonly reason: 'too_soon'; readonly retryAfterMs: number };

export function checkPasswordHistory(_input: {
  readonly history: unknown;
  readonly candidateHash: unknown;
  readonly now: unknown;
  readonly enforceMinAge: unknown;
}): Result<PasswordChangeRejection | null, ValidationError> {
  throw new Error('не реализовано');
}
