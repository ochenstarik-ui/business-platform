/* eslint-disable boundaries/dependencies */
import {
  type Result,
  type ValidationError,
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

export function readSessionTtlConfig(
  _env: Readonly<Record<string, string | undefined>>,
): Result<SessionTtlConfig, ValidationError> {
  throw new Error('не реализовано');
}
