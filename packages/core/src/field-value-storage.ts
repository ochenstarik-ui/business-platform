/**
 * Conversion of Entity Engine field values to storage representation and back.
 * Pure functions: fieldValueToStorage and fieldValueFromStorage.
 *
 * Money uses minor units as string in storage and bigint in memory (no Number / parseFloat / toFixed).
 * Reversibility invariant: for valid values of all 7 types, fromStorage(toStorage(v)) === v.
 */

import { ValidationError } from './errors.js';
import { fail } from './fail.js';
import { isValidDateString, isValidDateTimeString } from './field-date-string.js';
import { isValidFieldType } from './valid-field-type.js';
import { ok, type Result } from './result.js';

const MONEY_STORAGE_RE = /^(?:0|-?[1-9]\d*)$/;
const MIN_SAFE_INTEGER_BIGINT = BigInt(Number.MIN_SAFE_INTEGER);
const MAX_SAFE_INTEGER_BIGINT = BigInt(Number.MAX_SAFE_INTEGER);

/**
 * Converts an in-memory entity field value to its storage representation.
 */
export function fieldValueToStorage(
  value: unknown,
  type: unknown,
): Result<string | number | boolean | null, ValidationError> {
  if (!isValidFieldType(type)) {
    return fail('type', 'invalid_field_type');
  }

  switch (type) {
    case 'text': {
      if (typeof value !== 'string') {
        return fail('value', 'invalid_type');
      }
      return ok(value);
    }

    case 'integer': {
      if (typeof value !== 'bigint') {
        return fail('value', 'invalid_type');
      }
      if (value < MIN_SAFE_INTEGER_BIGINT || value > MAX_SAFE_INTEGER_BIGINT) {
        return fail('value', 'invalid_value');
      }
      return ok(Number(value));
    }

    case 'boolean': {
      if (typeof value !== 'boolean') {
        return fail('value', 'invalid_type');
      }
      return ok(value);
    }

    case 'date': {
      if (typeof value !== 'string') {
        return fail('value', 'invalid_type');
      }
      if (!isValidDateString(value)) {
        return fail('value', 'invalid_value');
      }
      return ok(value);
    }

    case 'datetime': {
      if (typeof value !== 'string') {
        return fail('value', 'invalid_type');
      }
      if (!isValidDateTimeString(value)) {
        return fail('value', 'invalid_value');
      }
      return ok(value);
    }

    case 'money': {
      if (typeof value !== 'bigint') {
        return fail('value', 'invalid_type');
      }
      return ok(value.toString());
    }

    case 'json': {
      if (
        value === undefined ||
        typeof value === 'function' ||
        typeof value === 'symbol' ||
        typeof value === 'bigint'
      ) {
        return fail('value', 'invalid_type');
      }

      if (value === null) {
        return ok('null');
      }

      if (typeof value === 'string') {
        try {
          JSON.parse(value);
        } catch {
          return fail('value', 'invalid_value');
        }
        return ok(value);
      }

      if (typeof value === 'object') {
        let hasInvalidType = false;
        let hasInvalidValue = false;
        try {
          const jsonStr = JSON.stringify(value, (k, v) => {
            if (
              v === undefined ||
              typeof v === 'function' ||
              typeof v === 'symbol' ||
              typeof v === 'bigint'
            ) {
              hasInvalidType = true;
            }
            if (typeof v === 'number' && !Number.isFinite(v)) {
              hasInvalidValue = true;
            }
            return v;
          });
          if (hasInvalidType) return fail('value', 'invalid_type');
          if (hasInvalidValue) return fail('value', 'invalid_value');
          if (jsonStr === undefined) return fail('value', 'invalid_type');
          return ok(jsonStr);
        } catch {
          if (hasInvalidType) return fail('value', 'invalid_type');
          return fail('value', 'invalid_value');
        }
      }

      if (typeof value === 'number') {
        if (!Number.isFinite(value)) {
          return fail('value', 'invalid_value');
        }
        return ok(JSON.stringify(value));
      }

      if (typeof value === 'boolean') {
        return ok(JSON.stringify(value));
      }

      return fail('value', 'invalid_type');
    }

    default: {
      return fail('type', 'invalid_field_type');
    }
  }
}

/**
 * Converts a storage representation back to an in-memory typed field value.
 */
export function fieldValueFromStorage(
  raw: unknown,
  type: unknown,
): Result<string | bigint | boolean, ValidationError> {
  if (!isValidFieldType(type)) {
    return fail('type', 'invalid_field_type');
  }

  switch (type) {
    case 'text': {
      if (typeof raw !== 'string') {
        return fail('value', 'invalid_type');
      }
      return ok(raw);
    }

    case 'integer': {
      if (typeof raw !== 'number') {
        return fail('value', 'invalid_type');
      }
      if (!Number.isSafeInteger(raw) || Object.is(raw, -0)) {
        return fail('value', 'invalid_value');
      }
      return ok(BigInt(raw));
    }

    case 'boolean': {
      if (typeof raw !== 'boolean') {
        return fail('value', 'invalid_type');
      }
      return ok(raw);
    }

    case 'date': {
      if (typeof raw !== 'string') {
        return fail('value', 'invalid_type');
      }
      if (!isValidDateString(raw)) {
        return fail('value', 'invalid_value');
      }
      return ok(raw);
    }

    case 'datetime': {
      if (typeof raw !== 'string') {
        return fail('value', 'invalid_type');
      }
      if (!isValidDateTimeString(raw)) {
        return fail('value', 'invalid_value');
      }
      return ok(raw);
    }

    case 'money': {
      if (typeof raw !== 'string') {
        return fail('value', 'invalid_type');
      }
      if (!MONEY_STORAGE_RE.test(raw)) {
        return fail('value', 'invalid_value');
      }
      try {
        return ok(BigInt(raw));
      } catch {
        return fail('value', 'invalid_value');
      }
    }

    case 'json': {
      if (typeof raw !== 'string') {
        return fail('value', 'invalid_type');
      }
      try {
        JSON.parse(raw);
      } catch {
        return fail('value', 'invalid_value');
      }
      return ok(raw);
    }

    default: {
      return fail('type', 'invalid_field_type');
    }
  }
}
