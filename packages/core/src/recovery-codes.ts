/**
 * Recovery codes for two-factor authentication: issuance, normalization, hashing, and verification.
 * FND-CORE-30
 */

import { ValidationError } from './errors.js';
import type { RandomBytes } from './one-time-secret.js';
import type { Result } from './result.js';

export const RECOVERY_CODE_COUNT = 10;
export const RECOVERY_CODE_BYTES = 5;

export type IssuedRecoveryCodes = Readonly<{
  /** Показываются человеку один раз: 'ABCD-EFGH'. */
  readonly codes: readonly string[];
  /** Пишутся в базу, в том же порядке. */
  readonly hashes: readonly string[];
}>;

/**
 * Generates 10 one-time recovery codes and their SHA-256 hashes.
 * В рабочем коде передаётся crypto.randomBytes, Math.random непригоден.
 */
export function generateRecoveryCodes(_randomBytes: RandomBytes): IssuedRecoveryCodes {
  throw new Error('не реализовано');
}

/**
 * Normalizes a user-entered recovery code: removes whitespace and hyphens, converts to uppercase without locale.
 */
export function normalizeRecoveryCode(_input: unknown): Result<string, ValidationError> {
  throw new Error('не реализовано');
}

/**
 * Normalizes and computes SHA-256 hash in lowercase hex for a recovery code.
 */
export function hashRecoveryCode(_code: unknown): Result<string, ValidationError> {
  throw new Error('не реализовано');
}

/**
 * Verifies a presented recovery code against stored and used hashes in constant time.
 * Вызывающий пометит этот хеш использованным в той же транзакции.
 */
export function verifyRecoveryCode(_input: {
  readonly presented: unknown;
  readonly storedHashes: readonly string[];
  readonly usedHashes: readonly string[];
}): Result<{ readonly index: number; readonly hash: string }, ValidationError> {
  throw new Error('не реализовано');
}
