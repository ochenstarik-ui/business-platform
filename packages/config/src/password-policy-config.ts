import {
  DEFAULT_PASSWORD_POLICY,
  type PasswordPolicy,
  type Result,
  ValidationError,
  err,
  ok,
  resolvePasswordPolicy,
} from '@krona/core';
import { parseStrictInt } from './strict-int.js';

export const PASSWORD_POLICY_ENV: Readonly<{
  minLength: 'PASSWORD_MIN_LENGTH';
  maxLength: 'PASSWORD_MAX_LENGTH';
}> = Object.freeze({
  minLength: 'PASSWORD_MIN_LENGTH',
  maxLength: 'PASSWORD_MAX_LENGTH',
});

const MIN_LENGTH_LOWER_BOUND = 8;
const MIN_LENGTH_UPPER_BOUND = 128;

const MAX_LENGTH_LOWER_BOUND = 16;
const MAX_LENGTH_UPPER_BOUND = 1024;

export function readPasswordPolicyConfig(
  env: Readonly<Record<string, string | undefined>>,
): Result<PasswordPolicy, ValidationError> {
  const minLengthResult = parseStrictInt(
    env?.[PASSWORD_POLICY_ENV.minLength],
    PASSWORD_POLICY_ENV.minLength,
    DEFAULT_PASSWORD_POLICY.minLength,
    MIN_LENGTH_LOWER_BOUND,
    MIN_LENGTH_UPPER_BOUND,
  );
  if (!minLengthResult.ok) {
    return minLengthResult;
  }

  const maxLengthResult = parseStrictInt(
    env?.[PASSWORD_POLICY_ENV.maxLength],
    PASSWORD_POLICY_ENV.maxLength,
    DEFAULT_PASSWORD_POLICY.maxLength,
    MAX_LENGTH_LOWER_BOUND,
    MAX_LENGTH_UPPER_BOUND,
  );
  if (!maxLengthResult.ok) {
    return maxLengthResult;
  }

  const minLength = minLengthResult.value;
  const maxLength = maxLengthResult.value;

  if (minLength > maxLength) {
    return err(
      new ValidationError({
        field: PASSWORD_POLICY_ENV.maxLength,
        reason: 'invalid_value',
      }),
    );
  }

  return ok(resolvePasswordPolicy({ minLength, maxLength }));
}
