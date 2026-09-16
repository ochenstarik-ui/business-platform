/* eslint-disable boundaries/dependencies */
import {
  type Result,
  ValidationError,
  err,
  ok,
} from '@krona/core';

export const LOGIN_THROTTLE_ENV: Readonly<{
  attemptThreshold: 'AUTH_ATTEMPT_THRESHOLD';
  attemptWindowMs: 'AUTH_ATTEMPT_WINDOW_MS';
  baseDelayMs: 'AUTH_BASE_DELAY_MS';
  maximumDelayMs: 'AUTH_MAX_DELAY_MS';
  minimumResponseMs: 'AUTH_MIN_RESPONSE_MS';
}> = Object.freeze({
  attemptThreshold: 'AUTH_ATTEMPT_THRESHOLD',
  attemptWindowMs: 'AUTH_ATTEMPT_WINDOW_MS',
  baseDelayMs: 'AUTH_BASE_DELAY_MS',
  maximumDelayMs: 'AUTH_MAX_DELAY_MS',
  minimumResponseMs: 'AUTH_MIN_RESPONSE_MS',
});

export type LoginThrottleConfig = Readonly<{
  attemptThreshold: number;
  attemptWindowMs: number;
  baseDelayMs: number;
  maximumDelayMs: number;
  minimumResponseMs: number;
}>;

export const DEFAULT_ATTEMPT_THRESHOLD = 5;
export const DEFAULT_ATTEMPT_WINDOW_MS = 900_000;
export const DEFAULT_BASE_DELAY_MS = 250;
export const DEFAULT_MAXIMUM_DELAY_MS = 8_000;
export const DEFAULT_MINIMUM_RESPONSE_MS = 250;

export const ATTEMPT_THRESHOLD_MIN = 3;
export const ATTEMPT_THRESHOLD_MAX = 100;

export const ATTEMPT_WINDOW_MS_MIN = 60_000;
export const ATTEMPT_WINDOW_MS_MAX = 86_400_000;

export const BASE_DELAY_MS_MIN = 0;
export const BASE_DELAY_MS_MAX = 60_000;

export const MAXIMUM_DELAY_MS_MIN = 0;
export const MAXIMUM_DELAY_MS_MAX = 600_000;

export const MINIMUM_RESPONSE_MS_MIN = 0;
export const MINIMUM_RESPONSE_MS_MAX = 60_000;

export const DEFAULT_LOGIN_THROTTLE_CONFIG: LoginThrottleConfig = Object.freeze({
  attemptThreshold: DEFAULT_ATTEMPT_THRESHOLD,
  attemptWindowMs: DEFAULT_ATTEMPT_WINDOW_MS,
  baseDelayMs: DEFAULT_BASE_DELAY_MS,
  maximumDelayMs: DEFAULT_MAXIMUM_DELAY_MS,
  minimumResponseMs: DEFAULT_MINIMUM_RESPONSE_MS,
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

export function readLoginThrottleConfig(
  env?: Readonly<Record<string, string | undefined>>,
): Result<LoginThrottleConfig, ValidationError> {
  const attemptThresholdResult = parseStrictInt(
    env?.[LOGIN_THROTTLE_ENV.attemptThreshold],
    LOGIN_THROTTLE_ENV.attemptThreshold,
    DEFAULT_ATTEMPT_THRESHOLD,
    ATTEMPT_THRESHOLD_MIN,
    ATTEMPT_THRESHOLD_MAX,
  );
  if (!attemptThresholdResult.ok) {
    return attemptThresholdResult;
  }

  const attemptWindowMsResult = parseStrictInt(
    env?.[LOGIN_THROTTLE_ENV.attemptWindowMs],
    LOGIN_THROTTLE_ENV.attemptWindowMs,
    DEFAULT_ATTEMPT_WINDOW_MS,
    ATTEMPT_WINDOW_MS_MIN,
    ATTEMPT_WINDOW_MS_MAX,
  );
  if (!attemptWindowMsResult.ok) {
    return attemptWindowMsResult;
  }

  const baseDelayMsResult = parseStrictInt(
    env?.[LOGIN_THROTTLE_ENV.baseDelayMs],
    LOGIN_THROTTLE_ENV.baseDelayMs,
    DEFAULT_BASE_DELAY_MS,
    BASE_DELAY_MS_MIN,
    BASE_DELAY_MS_MAX,
  );
  if (!baseDelayMsResult.ok) {
    return baseDelayMsResult;
  }

  const maximumDelayMsResult = parseStrictInt(
    env?.[LOGIN_THROTTLE_ENV.maximumDelayMs],
    LOGIN_THROTTLE_ENV.maximumDelayMs,
    DEFAULT_MAXIMUM_DELAY_MS,
    MAXIMUM_DELAY_MS_MIN,
    MAXIMUM_DELAY_MS_MAX,
  );
  if (!maximumDelayMsResult.ok) {
    return maximumDelayMsResult;
  }

  const minimumResponseMsResult = parseStrictInt(
    env?.[LOGIN_THROTTLE_ENV.minimumResponseMs],
    LOGIN_THROTTLE_ENV.minimumResponseMs,
    DEFAULT_MINIMUM_RESPONSE_MS,
    MINIMUM_RESPONSE_MS_MIN,
    MINIMUM_RESPONSE_MS_MAX,
  );
  if (!minimumResponseMsResult.ok) {
    return minimumResponseMsResult;
  }

  const attemptThreshold = attemptThresholdResult.value;
  const attemptWindowMs = attemptWindowMsResult.value;
  const baseDelayMs = baseDelayMsResult.value;
  const maximumDelayMs = maximumDelayMsResult.value;
  const minimumResponseMs = minimumResponseMsResult.value;

  if (baseDelayMs > maximumDelayMs) {
    return err(
      new ValidationError({
        field: LOGIN_THROTTLE_ENV.maximumDelayMs,
        reason: 'invalid_value',
      }),
    );
  }

  if (minimumResponseMs > maximumDelayMs) {
    return err(
      new ValidationError({
        field: LOGIN_THROTTLE_ENV.minimumResponseMs,
        reason: 'invalid_value',
      }),
    );
  }

  return ok(
    Object.freeze({
      attemptThreshold,
      attemptWindowMs,
      baseDelayMs,
      maximumDelayMs,
      minimumResponseMs,
    }),
  );
}
