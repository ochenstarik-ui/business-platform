/**
 * Session revocation rules on password change, MFA change, user request, or account lock.
 * FND-CORE-38
 */

import { ValidationError } from './errors.js';
import { err, ok, type Result } from './result.js';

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

const VALID_CAUSES: readonly RevocationCause[] = Object.freeze([
  'password_changed',
  'mfa_disabled',
  'mfa_reset',
  'user_request',
  'account_locked',
]);

function isValidDate(value: unknown): value is Date {
  return value instanceof Date && !Number.isNaN(value.getTime());
}

function isValidRevocableSession(value: unknown): value is RevocableSession {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    return false;
  }
  const obj = value as Record<string, unknown>;
  if (typeof obj.id !== 'string' || obj.id.length === 0) {
    return false;
  }
  if (!isValidDate(obj.issuedAt)) {
    return false;
  }
  if (!isValidDate(obj.lastSeenAt)) {
    return false;
  }
  if (obj.revokedAt !== null && !isValidDate(obj.revokedAt)) {
    return false;
  }
  return true;
}

function isValidPlan(value: unknown): value is { readonly revokeIds: readonly string[] } {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    return false;
  }
  const obj = value as Record<string, unknown>;
  if (!Array.isArray(obj.revokeIds)) {
    return false;
  }
  return obj.revokeIds.every((id) => typeof id === 'string');
}

/**
 * Plans session revocation based on cause, modification time, and current session.
 */
export function planSessionRevocation(input: {
  readonly sessions: unknown;
  readonly cause: unknown;
  readonly changedAt: unknown;
  readonly keepSessionId: unknown;
}): Result<RevocationPlan, ValidationError> {
  if (input === null || typeof input !== 'object' || Array.isArray(input)) {
    return err(new ValidationError({ field: 'sessions', reason: 'invalid_type' }));
  }

  // 1. sessions не массив — { field: 'sessions', reason: 'invalid_type' }
  if (!Array.isArray(input.sessions)) {
    return err(new ValidationError({ field: 'sessions', reason: 'invalid_type' }));
  }

  // 2. cause не одно из пяти допустимых значений — { field: 'cause', reason: 'invalid_value' }
  if (typeof input.cause !== 'string' || !VALID_CAUSES.includes(input.cause as RevocationCause)) {
    return err(new ValidationError({ field: 'cause', reason: 'invalid_value' }));
  }

  // 3. changedAt не Date либо Date с NaN — { field: 'changedAt', reason: 'invalid_type' }
  if (!isValidDate(input.changedAt)) {
    return err(new ValidationError({ field: 'changedAt', reason: 'invalid_type' }));
  }

  // 4. keepSessionId не строка и не null либо undefined — { field: 'keepSessionId', reason: 'invalid_type' }
  if (
    input.keepSessionId !== null &&
    input.keepSessionId !== undefined &&
    typeof input.keepSessionId !== 'string'
  ) {
    return err(new ValidationError({ field: 'keepSessionId', reason: 'invalid_type' }));
  }

  // 5. Любая запись неверной формы — { field: 'sessions', reason: 'invalid_type' }
  for (const item of input.sessions) {
    if (!isValidRevocableSession(item)) {
      return err(new ValidationError({ field: 'sessions', reason: 'invalid_type' }));
    }
  }

  const sessions = input.sessions as readonly RevocableSession[];
  const cause = input.cause as RevocationCause;
  const changedAt = input.changedAt;
  const changedAtMs = changedAt.getTime();
  const keepSessionId = typeof input.keepSessionId === 'string' ? input.keepSessionId : null;

  const revokeSet = new Set<string>();
  const keepSet = new Set<string>();

  for (const session of sessions) {
    // Уже отозванные сеансы (revokedAt не null) не попадают ни в один список
    if (session.revokedAt !== null) {
      continue;
    }

    // Причина account_locked отзывает всё, включая keepSessionId и выданные после изменения
    if (cause === 'account_locked') {
      revokeSet.add(session.id);
      continue;
    }

    // Сеансы, выданные ПОСЛЕ момента изменения (issuedAt строго позже changedAt), остаются
    if (session.issuedAt.getTime() > changedAtMs) {
      keepSet.add(session.id);
      continue;
    }

    // Причины password_changed, mfa_disabled, mfa_reset и user_request позволяют
    // сохранить текущий сеанс, если его опознаватель передан в keepSessionId и такой сеанс есть в списке и не отозван
    if (keepSessionId !== null && session.id === keepSessionId) {
      keepSet.add(session.id);
      continue;
    }

    // Все прочие сеансы отзываются
    revokeSet.add(session.id);
  }

  // Если сессия попала в keepSet, она не должна быть в revokeSet
  for (const id of keepSet) {
    revokeSet.delete(id);
  }

  // Сравнение строк без localeCompare, только по кодам знаков
  const compareAsc = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

  const revokeIds = Object.freeze(Array.from(revokeSet).sort(compareAsc));
  const keptIds = Object.freeze(Array.from(keepSet).sort(compareAsc));

  const plan: RevocationPlan = Object.freeze({
    revokeIds,
    keptIds,
    effectiveAt: changedAt,
  });

  return ok(plan);
}

/**
 * Checks whether a given session is marked for revocation by the plan.
 */
export function isSessionRevoked(input: {
  readonly session: unknown;
  readonly plan: unknown;
}): Result<boolean, ValidationError> {
  if (input === null || typeof input !== 'object' || Array.isArray(input)) {
    return err(new ValidationError({ field: 'session', reason: 'invalid_type' }));
  }

  // 1. session неверной формы — { field: 'session', reason: 'invalid_type' }
  if (!isValidRevocableSession(input.session)) {
    return err(new ValidationError({ field: 'session', reason: 'invalid_type' }));
  }

  // 2. plan не объект с массивом revokeIds — { field: 'plan', reason: 'invalid_type' }
  if (!isValidPlan(input.plan)) {
    return err(new ValidationError({ field: 'plan', reason: 'invalid_type' }));
  }

  const session = input.session as RevocableSession;
  const plan = input.plan as { readonly revokeIds: readonly string[] };

  const revoked = plan.revokeIds.includes(session.id);
  return ok(revoked);
}
