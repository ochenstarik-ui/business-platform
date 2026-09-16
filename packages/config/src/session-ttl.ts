/* eslint-disable boundaries/dependencies */
import {
  type Result,
  ValidationError,
  err,
  ok,
} from '@krona/core';

export const SESSION_TTL_ENV: Readonly<{
  accessSeconds: 'SESSION_ACCESS_TTL_SECONDS';
  refreshSeconds: 'SESSION_REFRESH_TTL_SECONDS';
}> = Object.freeze({
  accessSeconds: 'SESSION_ACCESS_TTL_SECONDS',
  refreshSeconds: 'SESSION_REFRESH_TTL_SECONDS',
});

export type SessionTtlConfig = Readonly<{
  accessTtlMs: number;
  refreshTtlMs: number;
}>;

const STRICT_INT_REGEX = /^\+?\d+$/;

const ACCESS_TTL_DEFAULT_SECONDS = 900;
const ACCESS_TTL_MIN_SECONDS = 60;
const ACCESS_TTL_MAX_SECONDS = 3600;

const REFRESH_TTL_DEFAULT_SECONDS = 2592000;
const REFRESH_TTL_MIN_SECONDS = 3600;
const REFRESH_TTL_MAX_SECONDS = 7776000;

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

export function readSessionTtlConfig(
  env: Readonly<Record<string, string | undefined>>,
): Result<SessionTtlConfig, ValidationError> {
  const accessResult = parseStrictInt(
    env?.[SESSION_TTL_ENV.accessSeconds],
    SESSION_TTL_ENV.accessSeconds,
    ACCESS_TTL_DEFAULT_SECONDS,
    ACCESS_TTL_MIN_SECONDS,
    ACCESS_TTL_MAX_SECONDS,
  );
  if (!accessResult.ok) {
    return accessResult;
  }

  const refreshResult = parseStrictInt(
    env?.[SESSION_TTL_ENV.refreshSeconds],
    SESSION_TTL_ENV.refreshSeconds,
    REFRESH_TTL_DEFAULT_SECONDS,
    REFRESH_TTL_MIN_SECONDS,
    REFRESH_TTL_MAX_SECONDS,
  );
  if (!refreshResult.ok) {
    return refreshResult;
  }

  const accessSeconds = accessResult.value;
  const refreshSeconds = refreshResult.value;

  if (accessSeconds > refreshSeconds) {
    return err(
      new ValidationError({
        field: SESSION_TTL_ENV.refreshSeconds,
        reason: 'invalid_value',
      }),
    );
  }

  const accessTtlMs = accessSeconds * 1000;
  const refreshTtlMs = refreshSeconds * 1000;

  return ok(
    Object.freeze({
      accessTtlMs,
      refreshTtlMs,
    }),
  );
}
