/* eslint-disable boundaries/dependencies */
import {
  type Result,
  type ValidationError,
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
export const DEFAULT_RATE_LIMIT_MAX_REQUESTS = 600;
export const DEFAULT_RATE_LIMIT_WINDOW_MS = 60_000;
export const DEFAULT_RATE_LIMIT_ANONYMOUS_MAX_REQUESTS = 60;
export const DEFAULT_RATE_LIMIT_PENALTY_MS = 0;

export const RATE_LIMIT_MAX_REQUESTS_MIN = 1;
export const RATE_LIMIT_MAX_REQUESTS_MAX = 100_000;

export const RATE_LIMIT_WINDOW_MS_MIN = 1_000;
export const RATE_LIMIT_WINDOW_MS_MAX = 3_600_000;

export const RATE_LIMIT_ANONYMOUS_MAX_REQUESTS_MIN = 1;
export const RATE_LIMIT_ANONYMOUS_MAX_REQUESTS_MAX = 100_000;

export const RATE_LIMIT_PENALTY_MS_MIN = 0;
export const RATE_LIMIT_PENALTY_MS_MAX = 3_600_000;

export const DEFAULT_REQUEST_RATE_LIMIT_CONFIG: RequestRateLimitConfig = Object.freeze({
  enabled: DEFAULT_RATE_LIMIT_ENABLED,
  maxRequests: DEFAULT_RATE_LIMIT_MAX_REQUESTS,
  windowMs: DEFAULT_RATE_LIMIT_WINDOW_MS,
  anonymousMaxRequests: DEFAULT_RATE_LIMIT_ANONYMOUS_MAX_REQUESTS,
  penaltyMs: DEFAULT_RATE_LIMIT_PENALTY_MS,
});

export function readRequestRateLimitConfig(
  env?: Readonly<Record<string, string | undefined>>,
): Result<RequestRateLimitConfig, ValidationError> {
  void env;
  throw new Error('не реализовано');
}
