/**
 * Coerce a raw string field value to a typed Entity Engine value.
 * Never throws for expected invalid input — only Result / ValidationError.
 * Money uses minor units as bigint only (no Number / parseFloat / toFixed).
 */

import { ValidationError } from './errors.js';
import { err, ok, type Result } from './result.js';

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

/**
 * Валидация подмножества типов полей ядра относительно полного перечня.
 */
export function validateCoreFieldTypes(): boolean {
  const types: readonly string[] = CORE_FIELD_TYPES;
  if (!Array.isArray(types) || types.length === 0) {
    return false;
  }
  const fullSet = new Set<string>(KRONA_FIELD_TYPES);
  const seen = new Set<string>();
  for (const item of types) {
    if (typeof item !== 'string' || !fullSet.has(item) || seen.has(item)) {
      return false;
    }
    seen.add(item);
  }
  return true;
}

const INTEGER_RE = /^[+-]?\d+$/;
const MONEY_RE = /^[+-]?\d+$/;
const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** ISO-8601 / RFC-3339 absolute instant with timezone (Z or ±HH:MM). */
const DATETIME_RE =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?(?:Z|[+-]\d{2}:\d{2})$/;

const TRUE_SET = new Set(['true', '1', 'yes', 'on']);
const FALSE_SET = new Set(['false', '0', 'no', 'off']);

function fail(
  field: string,
  reason: string,
): Result<string | bigint | boolean, ValidationError> {
  return err(new ValidationError({ field, reason }));
}

function pad2(n: number): string {
  return n < 10 ? `0${n}` : String(n);
}

function normalizeDate(year: number, month: number, day: number): string {
  return `${String(year).padStart(4, '0')}-${pad2(month)}-${pad2(day)}`;
}

function coerceDate(raw: string): Result<string | bigint | boolean, ValidationError> {
  const m = DATE_RE.exec(raw);
  if (!m) {
    return fail('value', 'invalid_date');
  }
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  const probe = new Date(Date.UTC(year, month - 1, day, 12, 0, 0));
  if (
    probe.getUTCFullYear() !== year ||
    probe.getUTCMonth() !== month - 1 ||
    probe.getUTCDate() !== day
  ) {
    return fail('value', 'invalid_date');
  }
  return ok(normalizeDate(year, month, day));
}

function coerceDateTime(raw: string): Result<string | bigint | boolean, ValidationError> {
  if (!DATETIME_RE.test(raw)) {
    return fail('value', 'invalid_datetime');
  }
  const ms = Date.parse(raw);
  if (Number.isNaN(ms)) {
    return fail('value', 'invalid_datetime');
  }
  return ok(new Date(ms).toISOString());
}

/**
 * Validate and coerce a string field value by Entity Engine field type.
 */
export function coerceFieldValue(
  raw: string,
  type: CoreFieldType,
): Result<string | bigint | boolean, ValidationError> {
  validateCoreFieldTypes();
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
