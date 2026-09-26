/**
 * Coerce a raw string field value to a typed Entity Engine value.
 * Never throws for expected invalid input — only Result / ValidationError.
 * Money uses minor units as bigint only (no Number / parseFloat / toFixed).
 */

import { ValidationError } from './errors.js';
import { fail } from './fail.js';
import { isValidDateString, isValidDateTimeString } from './field-date-string.js';
import { ok, type Result } from './result.js';

/**
 * Единый реестр типов полей (docs/52-FIELD-TYPES-REFERENCE). И системные, и
 * пользовательские поля во всех блоках описываются этими типами — одинаково.
 */
export const KRONA_FIELD_TYPES = [
  'text',
  'integer',
  'boolean',
  'date',
  'datetime',
  'money',
  'select',
  'multiselect',
  'relation',
  'email',
  'phone',
  'url',
  'json',
] as const;

export type FieldType = (typeof KRONA_FIELD_TYPES)[number];

const NON_CORE_FIELD_TYPES = new Set<string>([
  'select',
  'multiselect',
  'relation',
  'email',
  'phone',
  'url',
]);

export type NonCoreFieldType =
  | 'select'
  | 'multiselect'
  | 'relation'
  | 'email'
  | 'phone'
  | 'url';

export type CoreFieldType = Exclude<FieldType, NonCoreFieldType>;

export const CORE_FIELD_TYPES: readonly CoreFieldType[] = KRONA_FIELD_TYPES.filter(
  (t): t is CoreFieldType => !NON_CORE_FIELD_TYPES.has(t),
);

export const KNOWN_TYPES: ReadonlySet<CoreFieldType> = new Set<CoreFieldType>(CORE_FIELD_TYPES);


const INTEGER_RE = /^[+-]?\d+$/;
const MONEY_RE = /^[+-]?\d+$/;

const TRUE_SET = new Set(['true', '1', 'yes', 'on']);
const FALSE_SET = new Set(['false', '0', 'no', 'off']);

function coerceDate(raw: string): Result<string | bigint | boolean, ValidationError> {
  if (!isValidDateString(raw)) {
    return fail('value', 'invalid_date');
  }
  return ok(raw);
}

function coerceDateTime(raw: string): Result<string | bigint | boolean, ValidationError> {
  if (!isValidDateTimeString(raw)) {
    return fail('value', 'invalid_datetime');
  }
  const ms = Date.parse(raw);
  return ok(new Date(ms).toISOString());
}

/**
 * Validate and coerce a string field value by Entity Engine field type.
 */
export function coerceFieldValue(
  raw: string,
  type: CoreFieldType,
): Result<string | bigint | boolean, ValidationError> {
  if (typeof raw !== 'string') {
    return fail('value', 'invalid_type');
  }
  if (typeof type !== 'string' || !KNOWN_TYPES.has(type)) {
    return fail('type', 'unknown_type');
  }

  if (type === 'text') {
    return ok(raw);
  }

  if (raw.length === 0) {
    return fail('value', 'empty');
  }

  switch (type) {
    case 'integer': {
      if (!INTEGER_RE.test(raw)) {
        return fail('value', 'invalid_integer');
      }
      try {
        return ok(BigInt(raw));
      } catch {
        return fail('value', 'invalid_integer');
      }
    }
    case 'boolean': {
      const key = raw.toLowerCase();
      if (TRUE_SET.has(key)) {
        return ok(true);
      }
      if (FALSE_SET.has(key)) {
        return ok(false);
      }
      return fail('value', 'invalid_boolean');
    }
    case 'date':
      return coerceDate(raw);
    case 'datetime':
      return coerceDateTime(raw);
    case 'money': {
      if (!MONEY_RE.test(raw)) {
        return fail('value', 'invalid_money');
      }
      try {
        return ok(BigInt(raw));
      } catch {
        return fail('value', 'invalid_money');
      }
    }
    case 'json': {
      try {
        JSON.parse(raw);
      } catch {
        return fail('value', 'invalid_json');
      }
      return ok(raw);
    }
    default: {
      // Exhaustiveness — unreachable if CoreFieldType stays in sync with KNOWN_TYPES.
      return fail('type', 'unknown_type');
    }
  }
}
