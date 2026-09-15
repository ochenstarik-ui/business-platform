/**
 * One-time secret: issue, hash, and verify.
 * FND-CORE-26
 *
 * In production callers should provide crypto.randomBytes; Math.random is unsuitable as it is not cryptographically secure.
 * verifyOneTimeSecret does not mark the secret as consumed; the caller is responsible for updating the database in the same transaction.
 */

import { ValidationError } from './errors.js';
import type { Result } from './result.js';

export const ONE_TIME_SECRET_BYTES = 32;

export type RandomBytes = (size: number) => Uint8Array;

export type IssuedOneTimeSecret = {
  /** Отдаётся человеку (в ссылке) и больше нигде не хранится. */
  readonly secret: string;
  /** Пишется в базу. */
  readonly secretHash: string;
};

/**
 * Issues a new one-time secret.
 * In production callers should provide crypto.randomBytes; Math.random is unsuitable.
 */
export function issueOneTimeSecret(_randomBytes: RandomBytes): IssuedOneTimeSecret {
  throw new Error('не реализовано');
}

/**
 * Validates and hashes a one-time secret using SHA-256.
 */
export function hashOneTimeSecret(_secret: unknown): Result<string, ValidationError> {
  throw new Error('не реализовано');
}

/**
 * Verifies a presented secret against stored parameters in constant time.
 * Does not mark the secret as consumed; the caller must update the store in the same transaction.
 */
export function verifyOneTimeSecret(_input: {
  readonly presented: unknown;
  readonly storedHash: string;
  readonly expiresAt: Date;
  readonly consumedAt: Date | null;
  readonly now: Date;
}): Result<void, ValidationError> {
  throw new Error('не реализовано');
}
