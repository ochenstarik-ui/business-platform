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
 * Unlike normalizeEmail (CRM deduplication), this function preserves dots and plus-addressing
 * tags so the user can log in with the exact account identifier they registered.
 */
export function normalizeLoginEmail(_input: unknown): Result<string, ValidationError> {
  throw new Error('не реализовано');
}
