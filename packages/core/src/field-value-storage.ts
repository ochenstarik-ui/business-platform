/**
 * Conversion of Entity Engine field values to storage representation and back.
 * Pure functions: fieldValueToStorage and fieldValueFromStorage.
 *
 * Money uses minor units as string in storage and bigint in memory (no Number / parseFloat / toFixed).
 * Reversibility invariant: for valid values of all 7 types, fromStorage(toStorage(v)) === v.
 */

import { ValidationError } from './errors.js';
import type { CoreFieldType } from './field-coerce.js';
import { validateFieldDefinition } from './field-definition.js';
import { err, ok, type Result } from './result.js';

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const DATETIME_RE =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?(?:Z|[+-]\d{2}:\d{2})$/;
const MONEY_STORAGE_RE = /^[+-]?\d+$/;
const INTEGER_STORAGE_RE = /^[+-]?\d+$/;

function fail(field: string, reason: string): Result<never, ValidationError> {
  return err(new ValidationError({ field, reason }));
}

function isValidFieldType(type: unknown): type is CoreFieldType {
  if (typeof type !== 'string') {
    return false;
  }
  const testRes = validateFieldDefinition({
    key: 'dummy',
    type,
    label: 'dummy',
  });
  return testRes.ok;
}

function isValidDateString(val: string): boolean {
  const m = DATE_RE.exec(val);
  if (!m) {
    return false;
  }
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) {
    return false;
  }
  const probe = new Date(Date.UTC(year, month - 1, day, 12, 0, 0));
  probe.setUTCFullYear(year);
  return (
    probe.getUTCFullYear() === year &&
    probe.getUTCMonth() === month - 1 &&
    probe.getUTCDate() === day
  );
}

function isValidDateTimeString(val: string): boolean {
  if (!DATETIME_RE.test(val)) {
    return false;
  }
  const ms = Date.parse(val);
  if (Number.isNaN(ms)) {
    return false;
  }
  const datePart = val.slice(0, 10);
  const timePart = val.slice(11, 19);

  const h = Number(timePart.slice(0, 2));
  const m = Number(timePart.slice(3, 5));
  const s = Number(timePart.slice(6, 8));
  if (h > 23 || m > 59 || s > 59) {
    return false;
  }

  const dm = DATE_RE.exec(datePart);
  if (dm) {
    const year = Number(dm[1]);
    const month = Number(dm[2]);
    const day = Number(dm[3]);
    if (month < 1 || month > 12 || day < 1 || day > 31) {
      return false;
    }
    const probe = new Date(Date.UTC(year, month - 1, day, 12, 0, 0));
    probe.setUTCFullYear(year);
    if (
      probe.getUTCFullYear() !== year ||
      probe.getUTCMonth() !== month - 1 ||
      probe.getUTCDate() !== day
    ) {
      return false;
    }
  }
  return true;
}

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
      if (typeof raw !== 'number' && typeof raw !== 'string') {
        return fail('value', 'invalid_type');
      }
      if (typeof raw === 'number') {
        if (!Number.isFinite(raw) || !Number.isInteger(raw)) {
          return fail('value', 'invalid_value');
        }
        return ok(BigInt(raw));
      }
      if (!INTEGER_STORAGE_RE.test(raw)) {
        return fail('value', 'invalid_value');
      }
      try {
        return ok(BigInt(raw));
      } catch {
        return fail('value', 'invalid_value');
      }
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
