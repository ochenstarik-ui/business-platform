/**
 * Mask login email for presentation screens (password reset, MFA challenge, admin view).
 * FND-CORE-32
 */

import { ValidationError } from './errors.js';
import { normalizeLoginEmail } from './login-email.js';
import { isErr, ok, type Result } from './result.js';

export const MASK_PLACEHOLDER = '***';

/**
 * Masks a login email for display on public or semi-public screens.
 * Uses normalizeLoginEmail for validation and normalization.
 * Returns masked email formatted as `<masked_local>@<domain>`.
 */
export function maskLoginEmail(input: unknown): Result<string, ValidationError> {
  const normalizedResult = normalizeLoginEmail(input);
  if (isErr(normalizedResult)) {
    return normalizedResult;
  }

  const normalized = normalizedResult.value;
  const atIndex = normalized.indexOf('@');
  const local = normalized.slice(0, atIndex);
  const domain = normalized.slice(atIndex + 1);

  const chars = Array.from(local);
  const maskedLocal = chars.length === 1 ? '*' : `${chars[0]}${MASK_PLACEHOLDER}`;

  return ok(`${maskedLocal}@${domain}`);
}
