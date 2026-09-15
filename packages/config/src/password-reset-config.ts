/* eslint-disable boundaries/dependencies */
import { type Result, ValidationError } from '@krona/core';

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

export function readPasswordResetConfig(
  _env: Readonly<Record<string, string | undefined>>,
): Result<PasswordResetConfig, ValidationError> {
  throw new Error('не реализовано');
}
