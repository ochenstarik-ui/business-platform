/* eslint-disable boundaries/dependencies */
import {
  type Result,
  type ValidationError,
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

export function readLoginThrottleConfig(
  env?: Readonly<Record<string, string | undefined>>,
): Result<LoginThrottleConfig, ValidationError> {
  void env;
  throw new Error('не реализовано');
}
