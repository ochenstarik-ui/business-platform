/**
 * One-time secret: issue, hash, and verify.
 * FND-CORE-26
 */

import { Buffer } from 'node:buffer';
import { createHash, timingSafeEqual } from 'node:crypto';

import { ValidationError } from './errors.js';
import { err, isErr, ok, type Result } from './result.js';

export const ONE_TIME_SECRET_BYTES = 32;

export type RandomBytes = (size: number) => Uint8Array;

export type IssuedOneTimeSecret = {
  /** Отдаётся человеку (в ссылке) и больше нигде не хранится. */
  readonly secret: string;
  /** Пишется в базу. */
  readonly secretHash: string;
};

const BASE64URL_43_REGEX = /^[A-Za-z0-9_-]{43}$/;

/**
 * Issues a new one-time secret using caller-provided randomness.
 * In production callers should provide crypto.randomBytes; Math.random is unsuitable as it is not cryptographically secure.
 */
export function issueOneTimeSecret(randomBytes: RandomBytes): IssuedOneTimeSecret {
  const bytes = randomBytes(ONE_TIME_SECRET_BYTES);
  if (!(bytes instanceof Uint8Array) || bytes.length !== ONE_TIME_SECRET_BYTES) {
    throw new Error('randomBytes must return exactly 32 bytes');
  }

  const secret = Buffer.from(bytes).toString('base64url');
  const secretHash = createHash('sha256').update(secret, 'utf8').digest('hex');

  return {
    secret,
    secretHash,
  };
}

/**
 * Validates and hashes a one-time secret using SHA-256 in lowercase hex.
 */
export function hashOneTimeSecret(secret: unknown): Result<string, ValidationError> {
  if (typeof secret !== 'string') {
    return err(new ValidationError({ field: 'secret', reason: 'invalid_type' }));
  }

  if (!BASE64URL_43_REGEX.test(secret)) {
    return err(new ValidationError({ field: 'secret', reason: 'invalid_format' }));
  }

  const secretHash = createHash('sha256').update(secret, 'utf8').digest('hex');
  return ok(secretHash);
}

/**
 * Verifies a presented secret against stored parameters in constant time.
 * verifyOneTimeSecret does not mark the secret as consumed; the caller is responsible for updating the database in the same transaction.
 */
export function verifyOneTimeSecret(input: {
  readonly presented: unknown;
  readonly storedHash: string;
  readonly expiresAt: Date;
  readonly consumedAt: Date | null;
  readonly now: Date;
}): Result<void, ValidationError> {
  // 1. presented does not pass hashOneTimeSecret -> return error as-is
  const hashResult = hashOneTimeSecret(input.presented);
  if (isErr(hashResult)) {
    return hashResult;
  }

  // 2. Hash does not match storedHash -> invalid (constant-time comparison)
  if (typeof input.storedHash !== 'string') {
    return err(new ValidationError({ field: 'secret', reason: 'invalid' }));
  }

  const computedBuf = Buffer.from(hashResult.value, 'utf8');
  const storedBuf = Buffer.from(input.storedHash, 'utf8');

  if (computedBuf.byteLength !== storedBuf.byteLength || !timingSafeEqual(computedBuf, storedBuf)) {
    return err(new ValidationError({ field: 'secret', reason: 'invalid' }));
  }

  // 3. consumedAt is not null -> already_used
  if (input.consumedAt !== null) {
    return err(new ValidationError({ field: 'secret', reason: 'already_used' }));
  }

  // 4. now is not before expiresAt (now >= expiresAt) -> expired
  if (input.now.getTime() >= input.expiresAt.getTime()) {
    return err(new ValidationError({ field: 'secret', reason: 'expired' }));
  }

  return ok(undefined);
}
