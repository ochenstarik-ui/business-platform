/**
 * Tenant inactivity lifecycle rules.
 * FND-CORE-34
 */

import { ValidationError } from './errors.js';
import { err, ok, type Result } from './result.js';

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
  // 1. input не объект — { field: 'input', reason: 'invalid_type' }
  if (input === null || typeof input !== 'object' || Array.isArray(input)) {
    return err(new ValidationError({ field: 'input', reason: 'invalid_type' }));
  }

  // 2. hasPaid не boolean — invalid_type
  if (typeof input.hasPaid !== 'boolean') {
    return err(new ValidationError({ field: 'hasPaid', reason: 'invalid_type' }));
  }

  // 3. lastActivityAt не Date или Date с NaN — invalid_type
  if (
    !(input.lastActivityAt instanceof Date) ||
    Number.isNaN(input.lastActivityAt.getTime())
  ) {
    return err(new ValidationError({ field: 'lastActivityAt', reason: 'invalid_type' }));
  }

  // 4. now не Date или Date с NaN — invalid_type
  if (
    !(input.now instanceof Date) ||
    Number.isNaN(input.now.getTime())
  ) {
    return err(new ValidationError({ field: 'now', reason: 'invalid_type' }));
  }

  const limitMs = input.hasPaid ? INACTIVITY_LIMIT_PAID_MS : INACTIVITY_LIMIT_UNPAID_MS;
  const lastActivityMs = input.lastActivityAt.getTime();
  const deleteAtMs = lastActivityMs + limitMs;
  const deleteAt = Object.freeze(new Date(deleteAtMs));
  const nowMs = input.now.getTime();

  if (nowMs >= deleteAtMs) {
    return Object.freeze(
      ok(
        Object.freeze({
          status: 'due_for_deletion' as const,
          deleteAt,
        }),
      ),
    );
  }

  const warningThresholdMs = deleteAtMs - INACTIVITY_WARNING_BEFORE_MS;
  if (nowMs >= warningThresholdMs) {
    return Object.freeze(
      ok(
        Object.freeze({
          status: 'warning' as const,
          deleteAt,
          remainingMs: deleteAtMs - nowMs,
        }),
      ),
    );
  }

  return Object.freeze(
    ok(
      Object.freeze({
        status: 'active' as const,
        deleteAt,
      }),
    ),
  );
}
