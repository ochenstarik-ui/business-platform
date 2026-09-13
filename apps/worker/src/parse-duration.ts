import { type Result, ValidationError, err, ok } from '@krona/core';

const UNIT_MULTIPLIERS: Readonly<Record<string, bigint>> = Object.freeze({
  ms: 1n,
  s: 1_000n,
  m: 60_000n,
  h: 3_600_000n,
  d: 86_400_000n,
});

const MAX_SAFE_INTEGER_BIGINT = BigInt(Number.MAX_SAFE_INTEGER);

/**
 * Parses a human-readable duration string (e.g. '500ms', '30s', '5m', '2h', '1d')
 * into milliseconds.
 *
 * Requirements:
 * 1. <целое><единица>, единицы ms|s|m|h|d:
 *    '500ms' -> 500, '30s' -> 30000, '5m' -> 300000, '2h' -> 7200000, '1d' -> 86400000.
 * 2. Case-insensitive unit ('5M', '2H'), trim whitespace ('  10s ').
 * 3. Positive integer only; 0, negative, fractional ('1.5h') -> err(ValidationError { field: 'duration', reason: 'invalid_value' }).
 * 4. Missing/unknown unit ('100', '5x') -> err(ValidationError { field: 'duration', reason: 'invalid_unit' }).
 * 5. Empty string, garbage, non-string input -> err(ValidationError { field: 'duration', reason: 'invalid_duration' }).
 * 6. Overflow protection: result > Number.MAX_SAFE_INTEGER -> err(ValidationError { field: 'duration', reason: 'overflow' }).
 * 7. Never throws; returns Result; error details contain only { field, reason } without raw input reflection.
 */
export function parseDuration(spec: string): Result<number, ValidationError> {
  try {
    if (typeof spec !== 'string') {
      return err(new ValidationError({ field: 'duration', reason: 'invalid_duration' }));
    }

    const trimmed = spec.trim();
    if (trimmed === '') {
      return err(new ValidationError({ field: 'duration', reason: 'invalid_duration' }));
    }

    // Malformed syntax: consecutive signs anywhere in the string
    if (trimmed.includes('--') || trimmed.includes('++') || trimmed.includes('+-') || trimmed.includes('-+')) {
      return err(new ValidationError({ field: 'duration', reason: 'invalid_duration' }));
    }

    const match = trimmed.match(/^([+-]?(?:\d+(?:[.,]\d+)?|[.,]\d+)(?:[eE][+-]?\d+)?)\s*(.*)$/);
    if (!match || match[1] === undefined || match[2] === undefined) {
      return err(new ValidationError({ field: 'duration', reason: 'invalid_duration' }));
    }

    const numStr = match[1];
    const unitPart = match[2];

    // Fractional check
    if (numStr.includes('.') || numStr.includes(',') || numStr.toLowerCase().includes('e')) {
      return err(new ValidationError({ field: 'duration', reason: 'invalid_value' }));
    }

    // Negative check
    if (numStr.startsWith('-')) {
      return err(new ValidationError({ field: 'duration', reason: 'invalid_value' }));
    }

    // Zero check
    const digitsOnly = numStr.startsWith('+') ? numStr.slice(1) : numStr;
    if (/^0+$/.test(digitsOnly)) {
      return err(new ValidationError({ field: 'duration', reason: 'invalid_value' }));
    }

    // Unit checks
    const unitTrimmed = unitPart.trim();
    if (unitTrimmed === '') {
      return err(new ValidationError({ field: 'duration', reason: 'invalid_unit' }));
    }

    const unitLower = unitTrimmed.toLowerCase();
    const multiplier = UNIT_MULTIPLIERS[unitLower];
    if (multiplier === undefined) {
      return err(new ValidationError({ field: 'duration', reason: 'invalid_unit' }));
    }

    // Positive integer value check
    let count: bigint;
    try {
      count = BigInt(digitsOnly);
    } catch {
      return err(new ValidationError({ field: 'duration', reason: 'invalid_value' }));
    }

    const totalMs = count * multiplier;

    if (totalMs > MAX_SAFE_INTEGER_BIGINT) {
      return err(new ValidationError({ field: 'duration', reason: 'overflow' }));
    }

    return ok(Number(totalMs));
  } catch {
    return err(new ValidationError({ field: 'duration', reason: 'invalid_duration' }));
  }
}
