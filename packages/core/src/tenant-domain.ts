/**
 * Tenant domain validation and normalization rules.
 */

import { ValidationError } from './errors.js';
import { err, ok, type Result } from './result.js';

export const TENANT_DOMAIN_MIN_LENGTH = 3;
export const TENANT_DOMAIN_MAX_LENGTH = 63;

export const RESERVED_TENANT_DOMAINS: readonly string[] = Object.freeze([
  'www',
  'api',
  'app',
  'admin',
  'auth',
  'login',
  'mail',
  'smtp',
  'ftp',
  'cdn',
  'static',
  'assets',
  'status',
  'help',
  'support',
  'docs',
  'blog',
  'dev',
  'test',
  'stage',
  'staging',
  'demo',
  'root',
  'system',
  'krona',
]);

const RESERVED_SET: ReadonlySet<string> = new Set(RESERVED_TENANT_DOMAINS);
const VALID_DOMAIN_CHARS_REGEX = /^[a-z0-9-]+$/;

/**
 * Normalizes and validates a tenant domain label according to FND-CORE-22.
 *
 * Rules in application order:
 * 1. Non-string -> invalid_type
 * 2. Trim whitespace, convert to ASCII lowercase (toLowerCase without locale)
 * 3. Empty string after trimming -> too_short
 * 4. Only [a-z0-9-] allowed -> invalid_character
 * 5. Length < TENANT_DOMAIN_MIN_LENGTH -> too_short; length > TENANT_DOMAIN_MAX_LENGTH -> too_long
 * 6. Leading hyphen, trailing hyphen, or two consecutive hyphens -> invalid_hyphen
 * 7. Matches reserved list -> reserved
 */
export function normalizeTenantDomain(input: unknown): Result<string, ValidationError> {
  // 1. Not a string
  if (typeof input !== 'string') {
    return err(new ValidationError({ field: 'domain', reason: 'invalid_type' }));
  }

  // 2. Trim whitespace and normalize case (ASCII lowercase without locale)
  const normalized = input.trim().toLowerCase();

  // 3. Empty string after trim
  if (normalized.length === 0) {
    return err(new ValidationError({ field: 'domain', reason: 'too_short' }));
  }

  // 4. Allowed characters: only a-z, 0-9, and hyphen
  if (!VALID_DOMAIN_CHARS_REGEX.test(normalized)) {
    return err(new ValidationError({ field: 'domain', reason: 'invalid_character' }));
  }

  // 5. Length constraints: [TENANT_DOMAIN_MIN_LENGTH, TENANT_DOMAIN_MAX_LENGTH]
  if (normalized.length < TENANT_DOMAIN_MIN_LENGTH) {
    return err(new ValidationError({ field: 'domain', reason: 'too_short' }));
  }
  if (normalized.length > TENANT_DOMAIN_MAX_LENGTH) {
    return err(new ValidationError({ field: 'domain', reason: 'too_long' }));
  }

  // 6. Hyphen placement: leading, trailing, or double hyphen
  if (normalized.startsWith('-') || normalized.endsWith('-') || normalized.includes('--')) {
    return err(new ValidationError({ field: 'domain', reason: 'invalid_hyphen' }));
  }

  // 7. Reserved domains
  if (RESERVED_SET.has(normalized)) {
    return err(new ValidationError({ field: 'domain', reason: 'reserved' }));
  }

  return ok(normalized);
}
