/**
 * Login email change request lifecycle rules.
 * FND-CORE-36
 */

import { Buffer } from 'node:buffer';
import { timingSafeEqual } from 'node:crypto';

import { ValidationError } from './errors.js';
import { normalizeLoginEmail } from './login-email.js';
import { err, isErr, ok, type Result } from './result.js';

export const LOGIN_EMAIL_CHANGE_TTL_MS = 24 * 60 * 60 * 1000;

export type LoginEmailChangeRequest = Readonly<{
  currentEmail: string; // уже нормализованная
  newEmail: string; // уже нормализованная
  secretHash: string; // отпечаток одноразового секрета
  requestedAt: Date;
  confirmedAt: Date | null;
}>;

export type LoginEmailChangeState = 'pending' | 'confirmed' | 'expired';

const SECRET_HASH_REGEX = /^[0-9a-f]{64}$/;

function isValidDate(value: unknown): value is Date {
  return value instanceof Date && !Number.isNaN(value.getTime());
}

function mapEmailError(error: ValidationError, field: 'currentEmail' | 'newEmail'): ValidationError {
  const rawReason = error.details?.reason;
  const reason = rawReason === 'invalid_value' ? 'invalid_format' : rawReason;
  return new ValidationError({ ...error.details, field, reason });
}

/**
 * Creates a login email change request according to FND-CORE-36.
 */
export function requestLoginEmailChange(input: {
  readonly currentEmail: unknown;
  readonly newEmail: unknown;
  readonly secretHash: unknown;
  readonly now: unknown;
}): Result<LoginEmailChangeRequest, ValidationError> {
  // 1. currentEmail — прогнать через normalizeLoginEmail; при ошибке вернуть её как есть, но с полем currentEmail
  const currentResult = normalizeLoginEmail(input?.currentEmail);
  if (isErr(currentResult)) {
    return err(mapEmailError(currentResult.error, 'currentEmail'));
  }

  // 2. newEmail — то же самое, поле newEmail
  const newResult = normalizeLoginEmail(input?.newEmail);
  if (isErr(newResult)) {
    return err(mapEmailError(newResult.error, 'newEmail'));
  }

  // 3. Если нормализованные адреса совпали — { field: 'newEmail', reason: 'same_as_current' }
  if (currentResult.value === newResult.value) {
    return err(new ValidationError({ field: 'newEmail', reason: 'same_as_current' }));
  }

  // 4. secretHash — строка ровно из 64 знаков [0-9a-f], иначе { field: 'secretHash', reason: 'invalid_type' }
  if (typeof input?.secretHash !== 'string' || !SECRET_HASH_REGEX.test(input.secretHash)) {
    return err(new ValidationError({ field: 'secretHash', reason: 'invalid_type' }));
  }

  // 5. now — Date без NaN, иначе { field: 'now', reason: 'invalid_type' }
  if (!isValidDate(input?.now)) {
    return err(new ValidationError({ field: 'now', reason: 'invalid_type' }));
  }

  const request: LoginEmailChangeRequest = Object.freeze({
    currentEmail: currentResult.value,
    newEmail: newResult.value,
    secretHash: input.secretHash,
    requestedAt: input.now,
    confirmedAt: null,
  });

  return ok(request);
}

/**
 * Resolves state of a login email change request according to FND-CORE-36.
 */
export function resolveLoginEmailChangeState(input: {
  readonly request: unknown;
  readonly now: unknown;
}): Result<LoginEmailChangeState, ValidationError> {
  if (input === null || typeof input !== 'object' || Array.isArray(input)) {
    return err(new ValidationError({ field: 'input', reason: 'invalid_type' }));
  }

  if (input.request === null || typeof input.request !== 'object' || Array.isArray(input.request)) {
    return err(new ValidationError({ field: 'request', reason: 'invalid_type' }));
  }

  const req = input.request as Record<string, unknown>;
  if (!isValidDate(req.requestedAt)) {
    return err(new ValidationError({ field: 'request', reason: 'invalid_type' }));
  }

  if (req.confirmedAt !== null && !isValidDate(req.confirmedAt)) {
    return err(new ValidationError({ field: 'request', reason: 'invalid_type' }));
  }

  if (!isValidDate(input.now)) {
    return err(new ValidationError({ field: 'now', reason: 'invalid_type' }));
  }

  // Приоритет:
  // 1. если confirmedAt не null — confirmed
  if (req.confirmedAt !== null) {
    return ok('confirmed');
  }

  // 2. иначе если now не раньше requestedAt + LOGIN_EMAIL_CHANGE_TTL_MS — expired (граница: ровно в момент истечения уже просрочен)
  const expiresAtMs = req.requestedAt.getTime() + LOGIN_EMAIL_CHANGE_TTL_MS;
  if (input.now.getTime() >= expiresAtMs) {
    return ok('expired');
  }

  // 3. иначе pending
  return ok('pending');
}

/**
 * Confirms a login email change request according to FND-CORE-36.
 */
export function confirmLoginEmailChange(input: {
  readonly request: unknown;
  readonly secretHash: unknown;
  readonly now: unknown;
}): Result<LoginEmailChangeRequest, ValidationError> {
  if (input === null || typeof input !== 'object' || Array.isArray(input)) {
    return err(new ValidationError({ field: 'input', reason: 'invalid_type' }));
  }

  if (input.request === null || typeof input.request !== 'object' || Array.isArray(input.request)) {
    return err(new ValidationError({ field: 'request', reason: 'invalid_type' }));
  }

  const req = input.request as Record<string, unknown>;
  if (
    typeof req.currentEmail !== 'string' ||
    typeof req.newEmail !== 'string' ||
    typeof req.secretHash !== 'string' ||
    !SECRET_HASH_REGEX.test(req.secretHash) ||
    !isValidDate(req.requestedAt) ||
    (req.confirmedAt !== null && !isValidDate(req.confirmedAt))
  ) {
    return err(new ValidationError({ field: 'request', reason: 'invalid_type' }));
  }

  if (!isValidDate(input.now)) {
    return err(new ValidationError({ field: 'now', reason: 'invalid_type' }));
  }

  const stateResult = resolveLoginEmailChangeState({ request: input.request, now: input.now });
  if (isErr(stateResult)) {
    return stateResult;
  }

  if (stateResult.value === 'confirmed') {
    return err(new ValidationError({ field: 'request', reason: 'already_confirmed' }));
  }

  if (stateResult.value === 'expired') {
    return err(new ValidationError({ field: 'request', reason: 'expired' }));
  }

  // state === 'pending': проверка secretHash
  const isString = typeof input.secretHash === 'string';
  const presentedStr = isString && input.secretHash.length === 64 ? input.secretHash : '0'.repeat(64);
  const storedStr = typeof req.secretHash === 'string' && req.secretHash.length === 64 ? req.secretHash : '1'.repeat(64);

  const presentedBuf = Buffer.from(presentedStr, 'utf8');
  const storedBuf = Buffer.from(storedStr, 'utf8');

  const match = timingSafeEqual(presentedBuf, storedBuf);

  if (!isString || input.secretHash.length !== 64 || !match) {
    return err(new ValidationError({ field: 'secretHash', reason: 'mismatch' }));
  }

  const confirmedRequest: LoginEmailChangeRequest = Object.freeze({
    currentEmail: req.currentEmail,
    newEmail: req.newEmail,
    secretHash: req.secretHash,
    requestedAt: req.requestedAt,
    confirmedAt: input.now,
  });

  return ok(confirmedRequest);
}
