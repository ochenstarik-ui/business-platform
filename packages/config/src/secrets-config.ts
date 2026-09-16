/* eslint-disable boundaries/dependencies */
import {
  type Result,
  type ValidationError,
} from '@krona/core';

export const SECRETS_ENV: Readonly<{
  sessionSigningSecret: 'SESSION_SIGNING_SECRET';
  contactCursorSecret: 'CONTACT_CURSOR_SECRET';
  companyCursorSecret: 'COMPANY_CURSOR_SECRET';
  dashboardCursorSecret: 'DASHBOARD_CURSOR_SECRET';
  orderCursorSecret: 'ORDER_CURSOR_SECRET';
  historyCursorSecret: 'HISTORY_CURSOR_SECRET';
  mfaSecretEncryptionKey: 'MFA_SECRET_ENCRYPTION_KEY';
  redisHost: 'REDIS_HOST';
  redisPort: 'REDIS_PORT';
}> = Object.freeze({
  sessionSigningSecret: 'SESSION_SIGNING_SECRET',
  contactCursorSecret: 'CONTACT_CURSOR_SECRET',
  companyCursorSecret: 'COMPANY_CURSOR_SECRET',
  dashboardCursorSecret: 'DASHBOARD_CURSOR_SECRET',
  orderCursorSecret: 'ORDER_CURSOR_SECRET',
  historyCursorSecret: 'HISTORY_CURSOR_SECRET',
  mfaSecretEncryptionKey: 'MFA_SECRET_ENCRYPTION_KEY',
  redisHost: 'REDIS_HOST',
  redisPort: 'REDIS_PORT',
});

export const SECRETS_CONFIG_ENV = SECRETS_ENV;

export const DEFAULT_REDIS_HOST = 'redis';
export const DEFAULT_REDIS_PORT = 6379;
export const REDIS_PORT_MIN = 1;
export const REDIS_PORT_MAX = 65535;
export const MIN_SECRET_BYTES = 32;
export const MIN_SECRET_LENGTH_BYTES = MIN_SECRET_BYTES;

export type SecretsConfig = Readonly<{
  sessionSigningSecret: string;
  contactCursorSecret: string;
  companyCursorSecret: string;
  dashboardCursorSecret: string;
  orderCursorSecret: string;
  historyCursorSecret: string;
  mfaSecretEncryptionKey: string;
  redisHost: string;
  redisPort: number;
}>;

export function readSecretsConfig(
  _env?: Readonly<Record<string, string | undefined>>,
): Result<SecretsConfig, ValidationError> {
  throw new Error('не реализовано');
}
