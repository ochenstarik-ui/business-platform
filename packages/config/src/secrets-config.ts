/* eslint-disable boundaries/dependencies */
import { Buffer } from 'node:buffer';
import {
  type Result,
  ValidationError,
  err,
  ok,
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

function parseSecret(
  raw: unknown,
  fieldName: string,
): Result<string, ValidationError> {
  if (raw === undefined || raw === null || typeof raw !== 'string' || raw.trim() === '') {
    return err(new ValidationError({ field: fieldName, reason: 'missing' }));
  }

  if (Buffer.byteLength(raw, 'utf8') < MIN_SECRET_BYTES) {
    return err(new ValidationError({ field: fieldName, reason: 'too_short' }));
  }

  return ok(raw);
}

function parseRedisHost(
  raw: unknown,
  fieldName: string,
  defaultValue: string,
): Result<string, ValidationError> {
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

  return ok(trimmed);
}

export function readSecretsConfig(
  env?: Readonly<Record<string, string | undefined>>,
): Result<SecretsConfig, ValidationError> {
  const sessionSigningResult = parseSecret(
    env?.[SECRETS_ENV.sessionSigningSecret],
    SECRETS_ENV.sessionSigningSecret,
  );
  if (!sessionSigningResult.ok) {
    return sessionSigningResult;
  }

  const contactCursorResult = parseSecret(
    env?.[SECRETS_ENV.contactCursorSecret],
    SECRETS_ENV.contactCursorSecret,
  );
  if (!contactCursorResult.ok) {
    return contactCursorResult;
  }

  const companyCursorResult = parseSecret(
    env?.[SECRETS_ENV.companyCursorSecret],
    SECRETS_ENV.companyCursorSecret,
  );
  if (!companyCursorResult.ok) {
    return companyCursorResult;
  }

  const dashboardCursorResult = parseSecret(
    env?.[SECRETS_ENV.dashboardCursorSecret],
    SECRETS_ENV.dashboardCursorSecret,
  );
  if (!dashboardCursorResult.ok) {
    return dashboardCursorResult;
  }

  const orderCursorResult = parseSecret(
    env?.[SECRETS_ENV.orderCursorSecret],
    SECRETS_ENV.orderCursorSecret,
  );
  if (!orderCursorResult.ok) {
    return orderCursorResult;
  }

  const historyCursorResult = parseSecret(
    env?.[SECRETS_ENV.historyCursorSecret],
    SECRETS_ENV.historyCursorSecret,
  );
  if (!historyCursorResult.ok) {
    return historyCursorResult;
  }

  const mfaSecretEncryptionKeyResult = parseSecret(
    env?.[SECRETS_ENV.mfaSecretEncryptionKey],
    SECRETS_ENV.mfaSecretEncryptionKey,
  );
  if (!mfaSecretEncryptionKeyResult.ok) {
    return mfaSecretEncryptionKeyResult;
  }

  const sessionSigningSecret = sessionSigningResult.value;
  const contactCursorSecret = contactCursorResult.value;
  const companyCursorSecret = companyCursorResult.value;
  const dashboardCursorSecret = dashboardCursorResult.value;
  const orderCursorSecret = orderCursorResult.value;
  const historyCursorSecret = historyCursorResult.value;
  const mfaSecretEncryptionKey = mfaSecretEncryptionKeyResult.value;

  const secretsInOrder = [
    { field: SECRETS_ENV.sessionSigningSecret, value: sessionSigningSecret },
    { field: SECRETS_ENV.contactCursorSecret, value: contactCursorSecret },
    { field: SECRETS_ENV.companyCursorSecret, value: companyCursorSecret },
    { field: SECRETS_ENV.dashboardCursorSecret, value: dashboardCursorSecret },
    { field: SECRETS_ENV.orderCursorSecret, value: orderCursorSecret },
    { field: SECRETS_ENV.historyCursorSecret, value: historyCursorSecret },
    { field: SECRETS_ENV.mfaSecretEncryptionKey, value: mfaSecretEncryptionKey },
  ] as const;

  for (let i = 0; i < secretsInOrder.length; i++) {
    const current = secretsInOrder[i];
    if (!current) {
      continue;
    }
    for (let j = 0; j < i; j++) {
      const prev = secretsInOrder[j];
      if (!prev) {
        continue;
      }
      if (current.value === prev.value) {
        return err(
          new ValidationError({
            field: current.field,
            reason: 'reused',
          }),
        );
      }
    }
  }

  const hostResult = parseRedisHost(
    env?.[SECRETS_ENV.redisHost],
    SECRETS_ENV.redisHost,
    DEFAULT_REDIS_HOST,
  );
  if (!hostResult.ok) {
    return hostResult;
  }

  const portResult = parseStrictInt(
    env?.[SECRETS_ENV.redisPort],
    SECRETS_ENV.redisPort,
    DEFAULT_REDIS_PORT,
    REDIS_PORT_MIN,
    REDIS_PORT_MAX,
  );
  if (!portResult.ok) {
    return portResult;
  }

  return ok(
    Object.freeze({
      sessionSigningSecret,
      contactCursorSecret,
      companyCursorSecret,
      dashboardCursorSecret,
      orderCursorSecret,
      historyCursorSecret,
      mfaSecretEncryptionKey,
      redisHost: hostResult.value,
      redisPort: portResult.value,
    }),
  );
}
