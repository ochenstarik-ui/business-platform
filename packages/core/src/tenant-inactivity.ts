/**
 * Tenant inactivity lifecycle rules.
 * FND-CORE-34
 */

import { ValidationError } from './errors.js';
import { type Result } from './result.js';

export const INACTIVITY_LIMIT_UNPAID_MS = 30 * 24 * 60 * 60 * 1000;
export const INACTIVITY_LIMIT_PAID_MS = 90 * 24 * 60 * 60 * 1000;
export const INACTIVITY_WARNING_BEFORE_MS = 7 * 24 * 60 * 60 * 1000;

export type TenantLifecycleStatus =
  | { readonly status: 'active'; readonly deleteAt: Date }
  | { readonly status: 'warning'; readonly deleteAt: Date; readonly remainingMs: number }
  | { readonly status: 'due_for_deletion'; readonly deleteAt: Date };

/**
 * Resolves tenant inactivity lifecycle status according to FND-CORE-34.
 * due_for_deletion означает «пора удалять», а не «удалено»: сама чистка — дело вызывающего, и она обязана быть в одной транзакции с проверкой.
 */
export function resolveTenantLifecycle(input: {
  readonly lastActivityAt: unknown;
  readonly hasPaid: unknown;
  readonly now: unknown;
}): Result<TenantLifecycleStatus, ValidationError> {
  void input;
  throw new Error('не реализовано');
}
