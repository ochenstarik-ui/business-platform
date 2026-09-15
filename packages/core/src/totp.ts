/**
 * Time-based One-Time Password (TOTP) / HOTP implementation (RFC 6238 / RFC 4226).
 * FND-CORE-28
 */

import { Buffer } from 'node:buffer';
import { createHmac, timingSafeEqual } from 'node:crypto';

import { ValidationError } from './errors.js';
import type { RandomBytes } from './one-time-secret.js';
import { err, isErr, ok, type Result } from './result.js';

export const TOTP_SECRET_BYTES = 20;
export const TOTP_DIGITS = 6;
export const TOTP_PERIOD_SECONDS = 30;

export type { RandomBytes };

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const BASE32_SECRET_REGEX = /^[A-Z2-7]{32}$/;
const CODE_REGEX = /^[0-9]{6}$/;

function encodeBase32(bytes: Uint8Array): string {
  let bits = 0;
  let value = 0;
  let output = '';

  for (let i = 0; i < bytes.length; i++) {
    value = (value << 8) | bytes[i]!;
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }

  if (bits > 0) {
    output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }

  return output;
}

function decodeBase32(secret: string): Uint8Array {
  const bytes = new Uint8Array(TOTP_SECRET_BYTES);
  let bits = 0;
  let value = 0;
  let index = 0;

  for (let i = 0; i < secret.length; i++) {
    const charCode = secret.charCodeAt(i);
    let val: number;
    if (charCode >= 65 && charCode <= 90) {
      // 'A' - 'Z'
      val = charCode - 65;
    } else {
      // '2' - '7'
      val = charCode - 50 + 26;
    }

    value = (value << 5) | val;
    bits += 5;

    if (bits >= 8) {
      bytes[index++] = (value >>> (bits - 8)) & 0xff;
      bits -= 8;
    }
  }

  return bytes;
}

/**
 * Generates a 32-character Base32 TOTP secret from 20 random bytes.
 * В рабочем коде передаётся crypto.randomBytes, Math.random непригоден.
 */
export function generateTotpSecret(randomBytes: RandomBytes): string {
  const bytes = randomBytes(TOTP_SECRET_BYTES);
  if (!(bytes instanceof Uint8Array) || bytes.length !== TOTP_SECRET_BYTES) {
    throw new Error('randomBytes must return exactly 20 bytes');
  }

  return encodeBase32(bytes);
}

/**
 * Decodes a 32-character uppercase Base32 TOTP secret into 20 bytes.
 */
export function decodeTotpSecret(secret: unknown): Result<Uint8Array, ValidationError> {
  if (typeof secret !== 'string') {
    return err(new ValidationError({ field: 'secret', reason: 'invalid_type' }));
  }

  if (!BASE32_SECRET_REGEX.test(secret)) {
    return err(new ValidationError({ field: 'secret', reason: 'invalid_format' }));
  }

  return ok(decodeBase32(secret));
}

/**
 * Computes an HMAC-SHA1 HOTP code for a given key and counter (RFC 4226).
 */
export function computeHotp(key: Uint8Array, counter: number): string {
  const counterBuf = Buffer.alloc(8);
  counterBuf.writeBigInt64BE(BigInt(Math.floor(counter)), 0);

  const hmac = createHmac('sha1', key).update(counterBuf).digest();
  const offset = hmac[hmac.length - 1]! & 0x0f;
  const binary =
    ((hmac[offset]! & 0x7f) << 24) |
    ((hmac[offset + 1]! & 0xff) << 16) |
    ((hmac[offset + 2]! & 0xff) << 8) |
    (hmac[offset + 3]! & 0xff);

  const otp = binary % 1_000_000;
  return otp.toString().padStart(TOTP_DIGITS, '0');
}

/**
 * Computes the TOTP step counter for a given instant.
 */
export function totpStep(now: Date): number {
  return Math.floor(now.getTime() / 1000 / TOTP_PERIOD_SECONDS);
}

/**
 * Verifies a presented TOTP code against secret, checking steps [step - 1, step, step + 1] in constant time.
 * Вызывающий сохранит его как новый lastUsedStep в той же транзакции.
 */
export function verifyTotp(input: {
  readonly code: unknown;
  readonly secret: string;
  readonly now: Date;
  readonly lastUsedStep: number | null;
}): Result<{ readonly step: number }, ValidationError> {
  // 1. code is not string -> invalid_type; not exactly 6 ASCII digits -> invalid_format
  if (typeof input.code !== 'string') {
    return err(new ValidationError({ field: 'code', reason: 'invalid_type' }));
  }
  if (!CODE_REGEX.test(input.code)) {
    return err(new ValidationError({ field: 'code', reason: 'invalid_format' }));
  }

  // 2. secret fails decodeTotpSecret -> return its error as-is
  const secretResult = decodeTotpSecret(input.secret);
  if (isErr(secretResult)) {
    return secretResult;
  }
  const key = secretResult.value;

  // 3. Compare with codes for current - 1, current, current + 1 in constant time (all three tested)
  const currentStep = totpStep(input.now);
  const steps = [currentStep - 1, currentStep, currentStep + 1] as const;
  const codeBuf = Buffer.from(input.code, 'utf8');

  let matchedStep: number | null = null;
  for (const step of steps) {
    const candidateCode = computeHotp(key, step);
    const candidateBuf = Buffer.from(candidateCode, 'utf8');
    if (timingSafeEqual(codeBuf, candidateBuf)) {
      matchedStep = step;
    }
  }

  // 4. None matched -> invalid
  if (matchedStep === null) {
    return err(new ValidationError({ field: 'code', reason: 'invalid' }));
  }

  // 5. Matched step is not greater than lastUsedStep -> replayed
  if (input.lastUsedStep !== null && matchedStep <= input.lastUsedStep) {
    return err(new ValidationError({ field: 'code', reason: 'replayed' }));
  }

  // 6. Success -> return step
  return ok({ step: matchedStep });
}

/**
 * Builds an otpauth:// URI for authenticator applications.
 */
export function buildTotpUri(input: {
  readonly issuer: string;
  readonly account: string;
  readonly secret: string;
}): string {
  const issuer = encodeURIComponent(input.issuer);
  const account = encodeURIComponent(input.account);
  const secret = encodeURIComponent(input.secret);

  return `otpauth://totp/${issuer}:${account}?secret=${secret}&issuer=${issuer}&algorithm=SHA1&digits=${TOTP_DIGITS}&period=${TOTP_PERIOD_SECONDS}`;
}
