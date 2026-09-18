/* eslint-disable boundaries/dependencies */
import {
  type Result,
  ValidationError,
  err,
  ok,
} from '@krona/core';

export interface ModuleCallLimits {
  readonly timeoutMs: number;
  readonly maxResponseBytes: number;
  readonly maxAttempts: number;
}

const DEFAULT_TIMEOUT_MS = 10_000;
const TIMEOUT_MS_MIN = 100;
const TIMEOUT_MS_MAX = 120_000;

const DEFAULT_MAX_RESPONSE_BYTES = 1_048_576;
const MAX_RESPONSE_BYTES_MIN = 1024;
const MAX_RESPONSE_BYTES_MAX = 67_108_864;

const DEFAULT_MAX_ATTEMPTS = 5;
const MAX_ATTEMPTS_MIN = 1;
const MAX_ATTEMPTS_MAX = 20;

const STRICT_INT_REGEX = /^\+?\d+$/;

function parseStrictInt(
  raw: unknown,
  fieldName: string,
  defaultValue: number,
  min: number,
  max: number,
): Result<number, ValidationError> {
  if (raw === undefined || raw === null) {
    return ok(defaultValue);
  }

  if (typeof raw === 'number') {
    if (!Number.isSafeInteger(raw) || raw < min || raw > max) {
      return err(new ValidationError({ field: fieldName, reason: 'invalid_value' }));
    }
    return ok(raw);
  }

  if (typeof raw !== 'string') {
    return err(new ValidationError({ field: fieldName, reason: 'invalid_value' }));
  }

  const trimmed = raw.trim();
  if (trimmed === '') {
    return ok(defaultValue);
  }

  if (!STRICT_INT_REGEX.test(trimmed)) {
    return err(new ValidationError({ field: fieldName, reason: 'invalid_value' }));
  }

  const num = Number(trimmed);
  if (!Number.isSafeInteger(num) || num < min || num > max) {
    return err(new ValidationError({ field: fieldName, reason: 'invalid_value' }));
  }

  return ok(num);
}

/**
 * Parses module call limits from environment variables.
 *
 * Environment variables:
 * - KRONA_MODULE_TIMEOUT_MS: 100..120000, default 10000
 * - KRONA_MODULE_MAX_RESPONSE_BYTES: 1024..67108864, default 1048576
 * - KRONA_MODULE_MAX_ATTEMPTS: 1..20, default 5
 *
 * @param env - Environment variables record or object
 * @returns Result with frozen ModuleCallLimits or ValidationError
 */
export function parseModuleCallLimits(env?: unknown): Result<ModuleCallLimits, ValidationError> {
  const envObj =
    env !== null && typeof env === 'object' && !Array.isArray(env)
      ? (env as Record<string, unknown>)
      : undefined;

  const timeoutMsResult = parseStrictInt(
    envObj?.['KRONA_MODULE_TIMEOUT_MS'],
    'KRONA_MODULE_TIMEOUT_MS',
    DEFAULT_TIMEOUT_MS,
    TIMEOUT_MS_MIN,
    TIMEOUT_MS_MAX,
  );
  if (!timeoutMsResult.ok) {
    return timeoutMsResult;
  }

  const maxResponseBytesResult = parseStrictInt(
    envObj?.['KRONA_MODULE_MAX_RESPONSE_BYTES'],
    'KRONA_MODULE_MAX_RESPONSE_BYTES',
    DEFAULT_MAX_RESPONSE_BYTES,
    MAX_RESPONSE_BYTES_MIN,
    MAX_RESPONSE_BYTES_MAX,
  );
  if (!maxResponseBytesResult.ok) {
    return maxResponseBytesResult;
  }

  const maxAttemptsResult = parseStrictInt(
    envObj?.['KRONA_MODULE_MAX_ATTEMPTS'],
    'KRONA_MODULE_MAX_ATTEMPTS',
    DEFAULT_MAX_ATTEMPTS,
    MAX_ATTEMPTS_MIN,
    MAX_ATTEMPTS_MAX,
  );
  if (!maxAttemptsResult.ok) {
    return maxAttemptsResult;
  }

  return ok(
    Object.freeze({
      timeoutMs: timeoutMsResult.value,
      maxResponseBytes: maxResponseBytesResult.value,
      maxAttempts: maxAttemptsResult.value,
    }),
  );
}
