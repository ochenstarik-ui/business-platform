/**
 * Login email normalization and validation rules.
 *
 * Unlike normalizeEmail in identity.ts (which strips dots and plus tags for CRM duplicate detection),
 * normalizeLoginEmail preserves dots and plus tags for account identification across all email providers.
 */

import { ValidationError } from './errors.js';
import { err, ok, type Result } from './result.js';

export const LOGIN_EMAIL_MAX_LENGTH = 254;

/** Matches whitespace or Unicode category C characters (control, formatting, unassigned, surrogate, private-use). */
const DISALLOWED_CHAR_REGEX = /[\s\p{C}]/u;

/**
 * Normalizes and validates an email address for user login and account identity.
 *
 * Unlike normalizeEmail in identity.ts (which strips dots and plus tags for CRM duplicate detection),
 * normalizeLoginEmail preserves dots and plus tags for account identification across all email providers.
 *
 * Rules in application order:
 * 1. Non-string -> invalid_type
 * 2. Trim leading and trailing whitespace
 * 3. Empty string after trimming -> required
 * 4. Length > LOGIN_EMAIL_MAX_LENGTH -> too_long
 * 5. Any whitespace or Unicode category C character inside -> invalid_value (\s alone misses invisible formatting and control characters)
 * 6. Exactly one '@' with non-empty local and domain parts -> invalid_value if not met
 * 7. Entire address converted to lowercase via toLowerCase() (locale-independent)
 * 8. No provider-specific transformations (dots and +tags are preserved)
 */
export function normalizeLoginEmail(input: unknown): Result<string, ValidationError> {
  // 1. Not a string
  if (typeof input !== 'string') {
    return err(new ValidationError({ field: 'email', reason: 'invalid_type' }));
  }

  // 2. Trim whitespace at both ends
  const trimmed = input.trim();

  // 3. Empty after trimming
  if (trimmed.length === 0) {
    return err(new ValidationError({ field: 'email', reason: 'required' }));
  }

  // 4. Exceeds max length
  if (trimmed.length > LOGIN_EMAIL_MAX_LENGTH) {
    return err(new ValidationError({ field: 'email', reason: 'too_long' }));
  }

  // 5. Any whitespace or Unicode category C character inside
  if (DISALLOWED_CHAR_REGEX.test(trimmed)) {
    return err(new ValidationError({ field: 'email', reason: 'invalid_value' }));
  }

  // 6. Exactly one '@', non-empty local and domain parts
  const parts = trimmed.split('@');
  if (parts.length !== 2 || parts[0]!.length === 0 || parts[1]!.length === 0) {
    return err(new ValidationError({ field: 'email', reason: 'invalid_value' }));
  }

  // 7. Lowercase without locale
  // 8. No provider rules: dots and +tags are preserved
  return ok(trimmed.toLowerCase());
}

