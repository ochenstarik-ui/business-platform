/**
 * Time-based One-Time Password (TOTP) / HOTP implementation (RFC 6238 / RFC 4226).
 * FND-CORE-28
 *
 * In production callers should provide crypto.randomBytes; Math.random is unsuitable as it is not cryptographically secure.
 * verifyTotp does not mark the step as consumed; the caller is responsible for updating lastUsedStep in the database in the same transaction.
 */

import { ValidationError } from './errors.js';
import type { RandomBytes } from './one-time-secret.js';
import type { Result } from './result.js';

export const TOTP_SECRET_BYTES = 20;
export const TOTP_DIGITS = 6;
export const TOTP_PERIOD_SECONDS = 30;

export type { RandomBytes };

/**
 * Generates a 32-character Base32 TOTP secret from 20 random bytes.
 * In production callers should provide crypto.randomBytes; Math.random is unsuitable as it is not cryptographically secure.
 */
export function generateTotpSecret(_randomBytes: RandomBytes): string {
  throw new Error('не реализовано');
}

/**
 * Decodes a 32-character uppercase Base32 TOTP secret into 20 bytes.
 */
export function decodeTotpSecret(_secret: unknown): Result<Uint8Array, ValidationError> {
  throw new Error('не реализовано');
}

/**
 * Computes an HMAC-SHA1 HOTP code for a given key and counter (RFC 4226).
 */
export function computeHotp(_key: Uint8Array, _counter: number): string {
  throw new Error('не реализовано');
}

/**
 * Computes the TOTP step counter for a given instant.
 */
export function totpStep(_now: Date): number {
  throw new Error('не реализовано');
}

/**
 * Verifies a presented TOTP code against secret, checking steps [step - 1, step, step + 1] in constant time.
 * verifyTotp does not persist lastUsedStep; the caller must record the returned step in the database in the same transaction.
 */
export function verifyTotp(_input: {
  readonly code: unknown;
  readonly secret: string;
  readonly now: Date;
  readonly lastUsedStep: number | null;
}): Result<{ readonly step: number }, ValidationError> {
  throw new Error('не реализовано');
}

/**
 * Builds an otpauth:// URI for authenticator applications.
 */
export function buildTotpUri(_input: {
  readonly issuer: string;
  readonly account: string;
  readonly secret: string;
}): string {
  throw new Error('не реализовано');
}
