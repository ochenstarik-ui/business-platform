/**
 * Canonical string formatting for Entity Engine field values.
 * Reverse operation of coerceFieldValue.
 * Never throws — returns Result / ValidationError.
 * Money/integer formatted as minor unit string directly from bigint
 * (no Number / parseFloat / toFixed / division on monetary path).
 */

import { ValidationError } from './errors.js';
import type { CoreFieldType } from './field-coerce.js';
import { err, ok, type Result } from './result.js';

const KNOWN_TYPES: ReadonlySet<CoreFieldType> = new Set([
  'text',
  'integer',
  'boolean',
  'date',
  'datetime',
  'money',
  'json',
]);

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** ISO-8601 / RFC-3339 absolute instant with timezone (Z or ±HH:MM). */
const DATETIME_RE =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?(?:Z|[+-]\d{2}:\d{2})$/;

function fail(field: string, reason: string): Result<string, ValidationError> {
  return err(new ValidationError({ field, reason }));
}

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
      const m = DATE_RE.exec(value);
      if (!m) {
        return fail('value', 'invalid_date');
      }
      const year = Number(m[1]);
      const month = Number(m[2]);
      const day = Number(m[3]);
      const probe = new Date(0);
      probe.setUTCFullYear(year, month - 1, day);
      if (
        probe.getUTCFullYear() !== year ||
        probe.getUTCMonth() !== month - 1 ||
        probe.getUTCDate() !== day
      ) {
        return fail('value', 'invalid_date');
      }
      return ok(value);
    }

    case 'datetime': {
      if (typeof value !== 'string') {
        return fail('value', 'invalid_type');
      }
      if (!DATETIME_RE.test(value)) {
        return fail('value', 'invalid_datetime');
      }
      const ms = Date.parse(value);
      if (Number.isNaN(ms)) {
        return fail('value', 'invalid_datetime');
      }
      const datePart = value.slice(0, 10);
      const dm = DATE_RE.exec(datePart);
      if (dm) {
        const year = Number(dm[1]);
        const month = Number(dm[2]);
        const day = Number(dm[3]);
        const probe = new Date(0);
        probe.setUTCFullYear(year, month - 1, day);
        if (
          probe.getUTCFullYear() !== year ||
          probe.getUTCMonth() !== month - 1 ||
          probe.getUTCDate() !== day
        ) {
          return fail('value', 'invalid_datetime');
        }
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
