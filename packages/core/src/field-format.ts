/**
 * Canonical string formatting for Entity Engine field values.
 * Reverse operation of coerceFieldValue.
 * Never throws — returns Result / ValidationError.
 * Money/integer formatted as minor unit string directly from bigint
 * (no Number / parseFloat / toFixed / division on monetary path).
 */

import { ValidationError } from './errors.js';
import { fail } from './fail.js';
import { KNOWN_TYPES, type CoreFieldType } from './field-coerce.js';
import { isValidDateString, isValidDateTimeString } from './field-date-string.js';
import { ok, type Result } from './result.js';

export function formatFieldValue(
  value: string | bigint | boolean,
  type: CoreFieldType,
): Result<string, ValidationError> {
  if (typeof type !== 'string' || !KNOWN_TYPES.has(type as CoreFieldType)) {
    return fail('type', 'unknown_type');
  }

  switch (type) {
    case 'money':
    case 'integer': {
      if (typeof value !== 'bigint') {
        return fail('value', 'invalid_type');
      }
      return ok(String(value));
    }

    case 'boolean': {
      if (typeof value !== 'boolean') {
        return fail('value', 'invalid_type');
      }
      return ok(value ? 'true' : 'false');
    }

    case 'text': {
      if (typeof value !== 'string') {
        return fail('value', 'invalid_type');
      }
      return ok(value);
    }

    case 'date': {
      if (typeof value !== 'string') {
        return fail('value', 'invalid_type');
      }
      if (!isValidDateString(value)) {
        return fail('value', 'invalid_date');
      }
      return ok(value);
    }

    case 'datetime': {
      if (typeof value !== 'string') {
        return fail('value', 'invalid_type');
      }
      if (!isValidDateTimeString(value)) {
        return fail('value', 'invalid_datetime');
      }
      return ok(value);
    }

    case 'json': {
      if (typeof value !== 'string') {
        return fail('value', 'invalid_type');
      }
      try {
        JSON.parse(value);
      } catch {
        return fail('value', 'invalid_json');
      }
      return ok(value);
    }

    default: {
      return fail('type', 'unknown_type');
    }
  }
}
