/* eslint-disable boundaries/dependencies */
import { type Result, ValidationError, err, ok } from '@krona/core';

const UNIT_MULTIPLIERS: Readonly<Record<string, bigint>> = Object.freeze({
  b: 1n,
  kb: 1_000n,
  mb: 1_000_000n,
  gb: 1_000_000_000n,
  kib: 1_024n,
  mib: 1_048_576n,
  gib: 1_073_741_824n,
});

const MAX_SAFE_INTEGER_BIGINT = BigInt(Number.MAX_SAFE_INTEGER);

/**
 * Parses a human-readable size string (e.g. '10MB', '1KiB') into a number of bytes.
 *
 * Requirements:
 * 1. <positive_integer><unit>, units (case-insensitive):
 *    - Decimal: B (1), KB (1,000), MB (1,000,000), GB (1,000,000,000)
 *    - Binary: KiB (1,024), MiB (1,048,576), GiB (1,073,741,824)
 * 2. Trims leading/trailing whitespace. Whitespace between number and unit is allowed.
 * 3. Positive integer only; 0, negative, fractional ('1.5MB') -> err(ValidationError { field: 'bytes', reason: 'invalid_value' }).
 * 4. Missing/unknown unit ('100', '5XB') -> err(ValidationError { field: 'bytes', reason: 'invalid_unit' }).
 * 5. Empty string, garbage, non-string input -> err(ValidationError { field: 'bytes', reason: 'invalid_size' }).
 * 6. Overflow (> Number.MAX_SAFE_INTEGER) -> err(ValidationError { field: 'bytes', reason: 'overflow' }).
 * 7. Never throws; returns Result; error details contain only field and reason without raw input reflection.
 */
export function parseBytes(spec: string): Result<number, ValidationError> {
  try {
    if (typeof spec !== 'string') {
      return err(new ValidationError({ field: 'bytes', reason: 'invalid_size' }));
    }

    const trimmed = spec.trim();
    if (trimmed === '') {
      return err(new ValidationError({ field: 'bytes', reason: 'invalid_size' }));
    }

    const match = trimmed.match(/^([+-]?(?:\d+(?:[.,]\d+)?|[.,]\d+)(?:[eE][+-]?\d+)?)\s*(.*)$/);
    if (!match || match[1] === undefined || match[2] === undefined) {
      return err(new ValidationError({ field: 'bytes', reason: 'invalid_size' }));
    }

    const numStr = match[1];
    const unitPart = match[2];

    // Fractional check
    if (numStr.includes('.') || numStr.includes(',') || numStr.toLowerCase().includes('e')) {
      return err(new ValidationError({ field: 'bytes', reason: 'invalid_value' }));
    }

    // Negative check
    if (numStr.startsWith('-')) {
      return err(new ValidationError({ field: 'bytes', reason: 'invalid_value' }));
    }

    // Zero check
    const digitsOnly = numStr.startsWith('+') ? numStr.slice(1) : numStr;
    if (/^0+$/.test(digitsOnly)) {
      return err(new ValidationError({ field: 'bytes', reason: 'invalid_value' }));
    }

    // Positive integer value check
    let count: bigint;
    try {
      count = BigInt(digitsOnly);
    } catch {
      return err(new ValidationError({ field: 'bytes', reason: 'invalid_value' }));
    }

    if (count <= 0n) {
      return err(new ValidationError({ field: 'bytes', reason: 'invalid_value' }));
    }

    // Unit checks
    const unitTrimmed = unitPart.trim();
    if (unitTrimmed === '') {
      return err(new ValidationError({ field: 'bytes', reason: 'invalid_unit' }));
    }

    const unitLower = unitTrimmed.toLowerCase();
    const multiplier = UNIT_MULTIPLIERS[unitLower];
    if (multiplier === undefined) {
      return err(new ValidationError({ field: 'bytes', reason: 'invalid_unit' }));
    }

    const totalBytes = count * multiplier;

    if (totalBytes > MAX_SAFE_INTEGER_BIGINT) {
      return err(new ValidationError({ field: 'bytes', reason: 'overflow' }));
    }

    return ok(Number(totalBytes));
  } catch {
    return err(new ValidationError({ field: 'bytes', reason: 'invalid_size' }));
  }
}

