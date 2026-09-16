/* eslint-disable boundaries/dependencies */
import { type Result, ValidationError } from '@krona/core';

export const RESET_LINK_PATH = '/reset-password';
export const RESET_LINK_TOKEN_PARAM = 'token';

export function buildPasswordResetLink(_input: {
  readonly tenantDomain: string;
  readonly baseDomain: string;
  readonly secret: string;
}): Result<string, ValidationError> {
  throw new Error('не реализовано');
}

export function parsePasswordResetLink(
  _link: unknown,
  _baseDomain: string,
): Result<{ readonly tenantDomain: string; readonly secret: string }, ValidationError> {
  throw new Error('не реализовано');
}
