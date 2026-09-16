/* eslint-disable boundaries/dependencies */
import {
  type Result,
  ValidationError,
  err,
  ok,
} from '@krona/core';

export const PASSWORD_RESET_ENV: Readonly<{
  linkTtlMinutes: 'PASSWORD_RESET_LINK_TTL_MINUTES';
  resendCooldownSeconds: 'PASSWORD_RESET_RESEND_COOLDOWN_SECONDS';
  maxActiveLinks: 'PASSWORD_RESET_MAX_ACTIVE_LINKS';
}> = Object.freeze({
  linkTtlMinutes: 'PASSWORD_RESET_LINK_TTL_MINUTES',
  resendCooldownSeconds: 'PASSWORD_RESET_RESEND_COOLDOWN_SECONDS',
  maxActiveLinks: 'PASSWORD_RESET_MAX_ACTIVE_LINKS',
});

export type PasswordResetConfig = Readonly<{
  linkTtlMs: number;
  resendCooldownMs: number;
  maxActiveLinks: number;
}>;

const STRICT_INT_REGEX = /^\+?\d+$/;

function parseStrictInt(
  raw: unknown,
  fieldName: string,
  defaultValue: number,
  min: number,
  max: number,
): Result<number, ValidationError> {
  if (raw === undefined || raw === null || (typeof raw === 'string' && raw.trim() === '')) {
    return ok(defaultValue);
  }

  if (typeof raw !== 'string') {
    return err(new ValidationError({ field: fieldName, reason: 'invalid_value' }));
  }

  const trimmed = raw.trim();
  if (!STRICT_INT_REGEX.test(trimmed)) {
    return err(new ValidationError({ field: fieldName, reason: 'invalid_value' }));
  }

  const num = Number(trimmed);
  if (!Number.isSafeInteger(num) || num < min || num > max) {
    return err(new ValidationError({ field: fieldName, reason: 'invalid_value' }));
  }

  return ok(num);
}

export function readPasswordResetConfig(
  env: Readonly<Record<string, string | undefined>>,
): Result<PasswordResetConfig, ValidationError> {
  const ttlResult = parseStrictInt(
    env?.[PASSWORD_RESET_ENV.linkTtlMinutes],
    PASSWORD_RESET_ENV.linkTtlMinutes,
    60,
    5,
    1440,
  );
  if (!ttlResult.ok) {
    return ttlResult;
  }

  const cooldownResult = parseStrictInt(
    env?.[PASSWORD_RESET_ENV.resendCooldownSeconds],
    PASSWORD_RESET_ENV.resendCooldownSeconds,
    60,
    30,
    3600,
  );
  if (!cooldownResult.ok) {
    return cooldownResult;
  }

  const maxLinksResult = parseStrictInt(
    env?.[PASSWORD_RESET_ENV.maxActiveLinks],
    PASSWORD_RESET_ENV.maxActiveLinks,
    3,
    1,
    10,
  );
  if (!maxLinksResult.ok) {
    return maxLinksResult;
  }

  const linkTtlMs = ttlResult.value * 60 * 1000;
  const resendCooldownMs = cooldownResult.value * 1000;

  if (resendCooldownMs > linkTtlMs) {
    return err(
      new ValidationError({
        field: PASSWORD_RESET_ENV.resendCooldownSeconds,
        reason: 'invalid_value',
      }),
    );
  }

  return ok(
    Object.freeze({
      linkTtlMs,
      resendCooldownMs,
      maxActiveLinks: maxLinksResult.value,
    }),
  );
}
