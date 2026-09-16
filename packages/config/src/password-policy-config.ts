/* eslint-disable boundaries/dependencies */
import {
  type PasswordPolicy,
  type Result,
  type ValidationError,
} from '@krona/core';

export const PASSWORD_POLICY_ENV: Readonly<{
  minLength: 'PASSWORD_MIN_LENGTH';
  maxLength: 'PASSWORD_MAX_LENGTH';
}> = Object.freeze({
  minLength: 'PASSWORD_MIN_LENGTH',
  maxLength: 'PASSWORD_MAX_LENGTH',
});

export function readPasswordPolicyConfig(
  _env: Readonly<Record<string, string | undefined>>,
): Result<PasswordPolicy, ValidationError> {
  throw new Error('не реализовано');
}
