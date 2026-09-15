/**
 * Login email normalization and validation rules.
 *
 * Unlike normalizeEmail in identity.ts (which strips dots and plus tags for CRM duplicate detection),
 * normalizeLoginEmail preserves dots and plus tags for account identification across all email providers.
 */

import { ValidationError } from './errors.js';
import { type Result } from './result.js';

export const LOGIN_EMAIL_MAX_LENGTH = 254;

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
 * 5. Any whitespace or Unicode category C character inside -> invalid_value (\s alone misses invisible formatting/control characters)
 * 6. Exactly one '@' with non-empty local and domain parts -> invalid_value if not met
 * 7. Entire address converted to lowercase via toLowerCase() (locale-independent)
 * 8. No provider-specific transformations (dots and +tags are preserved)
 */
export function normalizeLoginEmail(_input: unknown): Result<string, ValidationError> {
  throw new Error('не реализовано');
}

