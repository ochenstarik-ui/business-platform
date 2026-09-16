/**
 * Recovery codes for two-factor authentication: issuance, normalization, hashing, and verification.
 * FND-CORE-30
 */

import { Buffer } from 'node:buffer';
import { createHash, timingSafeEqual } from 'node:crypto';

import { ValidationError } from './errors.js';
import type { RandomBytes } from './one-time-secret.js';
import { err, isErr, ok, type Result } from './result.js';

export const RECOVERY_CODE_COUNT = 10;
export const RECOVERY_CODE_BYTES = 5;

export type IssuedRecoveryCodes = Readonly<{
  /** Показываются человеку один раз: 'ABCD-EFGH'. */
  readonly codes: readonly string[];
  /** Пишутся в базу, в том же порядке. */
  readonly hashes: readonly string[];
}>;

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const BASE32_CODE_REGEX = /^[A-Z2-7]{8}$/;

function encodeBase32Chunk(bytes: Uint8Array): string {
  let bits = 0;
  let value = 0;
  let output = '';

  for (let i = 0; i < bytes.length; i++) {
    value = (value << 8) | bytes[i]!;
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
      value &= (1 << bits) - 1;
    }
  }

  if (bits > 0) {
    output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }

  return output;
}

/**
 * В рабочем коде передаётся crypto.randomBytes, Math.random непригоден.
 */
export function generateRecoveryCodes(randomBytes: RandomBytes): IssuedRecoveryCodes {
  const totalBytes = RECOVERY_CODE_COUNT * RECOVERY_CODE_BYTES;
  const bytes = randomBytes(totalBytes);
  if (!(bytes instanceof Uint8Array) || bytes.length !== totalBytes) {
    throw new Error(`randomBytes must return exactly ${totalBytes} bytes`);
  }

  const codes: string[] = [];
  const hashes: string[] = [];

  for (let i = 0; i < RECOVERY_CODE_COUNT; i++) {
    const chunk = bytes.subarray(i * RECOVERY_CODE_BYTES, (i + 1) * RECOVERY_CODE_BYTES);
    const raw = encodeBase32Chunk(chunk);
    const formatted = `${raw.slice(0, 4)}-${raw.slice(4)}`;
    const hash = createHash('sha256').update(raw, 'utf8').digest('hex');

    codes.push(formatted);
    hashes.push(hash);
  }

  return Object.freeze({
    codes: Object.freeze(codes),
    hashes: Object.freeze(hashes),
  });
}

/**
 * Normalizes a user-entered recovery code: removes whitespace and hyphens, converts to uppercase without locale.
 */
export function normalizeRecoveryCode(input: unknown): Result<string, ValidationError> {
  if (typeof input !== 'string') {
    return err(new ValidationError({ field: 'code', reason: 'invalid_type' }));
  }

  const stripped = input.replace(/[\s-]/g, '').toUpperCase();
  if (!BASE32_CODE_REGEX.test(stripped)) {
    return err(new ValidationError({ field: 'code', reason: 'invalid_format' }));
  }

  return ok(stripped);
}

/**
 * Normalizes and computes SHA-256 hash in lowercase hex for a recovery code.
 */
export function hashRecoveryCode(code: unknown): Result<string, ValidationError> {
  const normResult = normalizeRecoveryCode(code);
  if (isErr(normResult)) {
    return normResult;
  }

  const hash = createHash('sha256').update(normResult.value, 'utf8').digest('hex');
  return ok(hash);
}

/**
 * Вызывающий пометит этот хеш использованным в той же транзакции.
 */
export function verifyRecoveryCode(input: {
  readonly presented: unknown;
  readonly storedHashes: readonly string[];
  readonly usedHashes: readonly string[];
}): Result<{ readonly index: number; readonly hash: string }, ValidationError> {
  // 1. presented does not pass normalization -> return its error as is
  const hashResult = hashRecoveryCode(input.presented);
  if (isErr(hashResult)) {
    return hashResult;
  }
  const presentedHash = hashResult.value;
  const presentedBuf = Buffer.from(presentedHash, 'utf8');

  // 2. Compare presented hash with each of storedHashes in constant time without early exit
  let matchedIndex = -1;
  let matchedHash: string | null = null;

  for (let i = 0; i < input.storedHashes.length; i++) {
    const stored = input.storedHashes[i]!;
    const storedBuf = Buffer.from(stored, 'utf8');
    if (storedBuf.byteLength === presentedBuf.byteLength) {
      if (timingSafeEqual(presentedBuf, storedBuf)) {
        if (matchedIndex === -1) {
          matchedIndex = i;
          matchedHash = stored;
        }
      }
    }
  }

  // 3. No match -> invalid
  if (matchedIndex === -1 || matchedHash === null) {
    return err(new ValidationError({ field: 'code', reason: 'invalid' }));
  }

  // 4. Matched hash is in usedHashes -> already_used
  let isUsed = false;
  for (let j = 0; j < input.usedHashes.length; j++) {
    const used = input.usedHashes[j]!;
    const usedBuf = Buffer.from(used, 'utf8');
    if (usedBuf.byteLength === presentedBuf.byteLength) {
      if (timingSafeEqual(presentedBuf, usedBuf)) {
        isUsed = true;
      }
    }
  }

  if (isUsed) {
    return err(new ValidationError({ field: 'code', reason: 'already_used' }));
  }

  // 5. Success -> return index and hash
  return ok(
    Object.freeze({
      index: matchedIndex,
      hash: matchedHash,
    }),
  );
}
