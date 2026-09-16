/* eslint-disable boundaries/dependencies */
import {
  type Result,
  ValidationError,
  err,
  ok,
} from '@krona/core';

export const REQUEST_RATE_LIMIT_ENV: Readonly<{
  enabled: 'RATE_LIMIT_ENABLED';
  maxRequests: 'RATE_LIMIT_MAX_REQUESTS';
  windowMs: 'RATE_LIMIT_WINDOW_MS';
  anonymousMaxRequests: 'RATE_LIMIT_ANONYMOUS_MAX_REQUESTS';
  penaltyMs: 'RATE_LIMIT_PENALTY_MS';
}> = Object.freeze({
  enabled: 'RATE_LIMIT_ENABLED',
  maxRequests: 'RATE_LIMIT_MAX_REQUESTS',
  windowMs: 'RATE_LIMIT_WINDOW_MS',
  anonymousMaxRequests: 'RATE_LIMIT_ANONYMOUS_MAX_REQUESTS',
  penaltyMs: 'RATE_LIMIT_PENALTY_MS',
});

export type RequestRateLimitConfig = Readonly<{
  enabled: boolean;
  maxRequests: number;
  windowMs: number;
  anonymousMaxRequests: number;
  penaltyMs: number;
}>;

export const DEFAULT_RATE_LIMIT_ENABLED = true;
export const DEFAULT_ENABLED = DEFAULT_RATE_LIMIT_ENABLED;

export const DEFAULT_RATE_LIMIT_MAX_REQUESTS = 600;
export const DEFAULT_MAX_REQUESTS = DEFAULT_RATE_LIMIT_MAX_REQUESTS;

export const DEFAULT_RATE_LIMIT_WINDOW_MS = 60_000;
export const DEFAULT_WINDOW_MS = DEFAULT_RATE_LIMIT_WINDOW_MS;

export const DEFAULT_RATE_LIMIT_ANONYMOUS_MAX_REQUESTS = 60;
export const DEFAULT_ANONYMOUS_MAX_REQUESTS = DEFAULT_RATE_LIMIT_ANONYMOUS_MAX_REQUESTS;

export const DEFAULT_RATE_LIMIT_PENALTY_MS = 0;
export const DEFAULT_PENALTY_MS = DEFAULT_RATE_LIMIT_PENALTY_MS;

export const RATE_LIMIT_MAX_REQUESTS_MIN = 1;
export const RATE_LIMIT_MAX_REQUESTS_MAX = 100_000;
export const MAX_REQUESTS_MIN = RATE_LIMIT_MAX_REQUESTS_MIN;
export const MAX_REQUESTS_MAX = RATE_LIMIT_MAX_REQUESTS_MAX;

export const RATE_LIMIT_WINDOW_MS_MIN = 1_000;
export const RATE_LIMIT_WINDOW_MS_MAX = 3_600_000;
export const WINDOW_MS_MIN = RATE_LIMIT_WINDOW_MS_MIN;
export const WINDOW_MS_MAX = RATE_LIMIT_WINDOW_MS_MAX;

export const RATE_LIMIT_ANONYMOUS_MAX_REQUESTS_MIN = 1;
export const RATE_LIMIT_ANONYMOUS_MAX_REQUESTS_MAX = 100_000;
export const ANONYMOUS_MAX_REQUESTS_MIN = RATE_LIMIT_ANONYMOUS_MAX_REQUESTS_MIN;
export const ANONYMOUS_MAX_REQUESTS_MAX = RATE_LIMIT_ANONYMOUS_MAX_REQUESTS_MAX;

export const RATE_LIMIT_PENALTY_MS_MIN = 0;
export const RATE_LIMIT_PENALTY_MS_MAX = 3_600_000;
export const PENALTY_MS_MIN = RATE_LIMIT_PENALTY_MS_MIN;
export const PENALTY_MS_MAX = RATE_LIMIT_PENALTY_MS_MAX;

export const DEFAULT_REQUEST_RATE_LIMIT_CONFIG: RequestRateLimitConfig = Object.freeze({
  enabled: DEFAULT_RATE_LIMIT_ENABLED,
  maxRequests: DEFAULT_RATE_LIMIT_MAX_REQUESTS,
  windowMs: DEFAULT_RATE_LIMIT_WINDOW_MS,
  anonymousMaxRequests: DEFAULT_RATE_LIMIT_ANONYMOUS_MAX_REQUESTS,
  penaltyMs: DEFAULT_RATE_LIMIT_PENALTY_MS,
});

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

function parseBoolean(
  raw: unknown,
  fieldName: string,
  defaultValue: boolean,
): Result<boolean, ValidationError> {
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

  const lower = trimmed.toLowerCase();
  if (lower === 'true' || lower === '1' || lower === 'yes' || lower === 'on') {
    return ok(true);
  }
  if (lower === 'false' || lower === '0' || lower === 'no' || lower === 'off') {
    return ok(false);
  }

  return err(new ValidationError({ field: fieldName, reason: 'invalid_value' }));
}

export function readRequestRateLimitConfig(
  env?: Readonly<Record<string, string | undefined>>,
): Result<RequestRateLimitConfig, ValidationError> {
  const enabledResult = parseBoolean(
    env?.[REQUEST_RATE_LIMIT_ENV.enabled],
    REQUEST_RATE_LIMIT_ENV.enabled,
    DEFAULT_RATE_LIMIT_ENABLED,
  );
  if (!enabledResult.ok) {
    return enabledResult;
  }

  const maxRequestsResult = parseStrictInt(
    env?.[REQUEST_RATE_LIMIT_ENV.maxRequests],
    REQUEST_RATE_LIMIT_ENV.maxRequests,
    DEFAULT_RATE_LIMIT_MAX_REQUESTS,
    RATE_LIMIT_MAX_REQUESTS_MIN,
    RATE_LIMIT_MAX_REQUESTS_MAX,
  );
  if (!maxRequestsResult.ok) {
    return maxRequestsResult;
  }

  const windowMsResult = parseStrictInt(
    env?.[REQUEST_RATE_LIMIT_ENV.windowMs],
    REQUEST_RATE_LIMIT_ENV.windowMs,
    DEFAULT_RATE_LIMIT_WINDOW_MS,
    RATE_LIMIT_WINDOW_MS_MIN,
    RATE_LIMIT_WINDOW_MS_MAX,
  );
  if (!windowMsResult.ok) {
    return windowMsResult;
  }

  const anonymousMaxRequestsResult = parseStrictInt(
    env?.[REQUEST_RATE_LIMIT_ENV.anonymousMaxRequests],
    REQUEST_RATE_LIMIT_ENV.anonymousMaxRequests,
    DEFAULT_RATE_LIMIT_ANONYMOUS_MAX_REQUESTS,
    RATE_LIMIT_ANONYMOUS_MAX_REQUESTS_MIN,
    RATE_LIMIT_ANONYMOUS_MAX_REQUESTS_MAX,
  );
  if (!anonymousMaxRequestsResult.ok) {
    return anonymousMaxRequestsResult;
  }

  const penaltyMsResult = parseStrictInt(
    env?.[REQUEST_RATE_LIMIT_ENV.penaltyMs],
    REQUEST_RATE_LIMIT_ENV.penaltyMs,
    DEFAULT_RATE_LIMIT_PENALTY_MS,
    RATE_LIMIT_PENALTY_MS_MIN,
    RATE_LIMIT_PENALTY_MS_MAX,
  );
  if (!penaltyMsResult.ok) {
    return penaltyMsResult;
  }

  const enabled = enabledResult.value;
  const maxRequests = maxRequestsResult.value;
  const windowMs = windowMsResult.value;
  const anonymousMaxRequests = anonymousMaxRequestsResult.value;
  const penaltyMs = penaltyMsResult.value;

  if (anonymousMaxRequests > maxRequests) {
    return err(
      new ValidationError({
        field: REQUEST_RATE_LIMIT_ENV.anonymousMaxRequests,
        reason: 'invalid_value',
      }),
    );
  }

  return ok(
    Object.freeze({
      enabled,
      maxRequests,
      windowMs,
      anonymousMaxRequests,
      penaltyMs,
    }),
  );
}
