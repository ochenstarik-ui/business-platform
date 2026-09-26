import { ValidationError } from './errors.js';
import { fail } from './fail.js';
import { isValidDateString, isValidDateTimeString } from './field-date-string.js';
import { isValidFieldType } from './valid-field-type.js';
import { ok, type Result } from './result.js';

/** Maximum allowed regular expression pattern length to protect against ReDoS / AST attacks. */
export const MAX_PATTERN_LENGTH = 500;

const TEXT_ALLOWED_RULES = new Set(['min_length', 'max_length', 'pattern']);
const NUMERIC_ALLOWED_RULES = new Set(['min', 'max']);
const TEMPORAL_ALLOWED_RULES = new Set(['min', 'max']);

function parseBigIntBoundary(ruleVal: unknown): { ok: true; val: bigint } | { ok: false } {
  if (typeof ruleVal === 'bigint') {
    return { ok: true, val: ruleVal };
  }
  if (typeof ruleVal === 'number') {
    if (!Number.isFinite(ruleVal) || !Number.isInteger(ruleVal) || Object.is(ruleVal, -0)) {
      return { ok: false };
    }
    if (ruleVal < Number.MIN_SAFE_INTEGER || ruleVal > Number.MAX_SAFE_INTEGER) {
      return { ok: false };
    }
    return { ok: true, val: BigInt(ruleVal) };
  }
  if (typeof ruleVal === 'string') {
    if (!/^[+-]?(?:0|[1-9]\d*)$/.test(ruleVal)) {
      return { ok: false };
    }
    try {
      return { ok: true, val: BigInt(ruleVal) };
    } catch {
      return { ok: false };
    }
  }
  return { ok: false };
}

function parseTextLengthRule(ruleVal: unknown): { ok: true; val: bigint } | { ok: false } {
  if (typeof ruleVal === 'bigint') {
    if (ruleVal < 0n) {
      return { ok: false };
    }
    return { ok: true, val: ruleVal };
  }
  if (typeof ruleVal === 'number') {
    if (!Number.isFinite(ruleVal) || !Number.isInteger(ruleVal) || Object.is(ruleVal, -0) || ruleVal < 0) {
      return { ok: false };
    }
    return { ok: true, val: BigInt(ruleVal) };
  }
  return { ok: false };
}

/**
 * Validates a field value against definition validation rules.
 *
 * Value is expected to already be coerced to memory type (string, bigint, boolean, etc.).
 * Operates purely with bigint on integer and money paths (zero floating-point math).
 */
export function applyFieldValidationRules(
  value: unknown,
  type: unknown,
  rules: unknown,
): Result<true, ValidationError> {
  if (!isValidFieldType(type)) {
    return fail('type', 'unknown_type');
  }

  // 5. Empty or absent rules set is a success
  if (rules === undefined || rules === null) {
    return ok(true);
  }

  if (typeof rules !== 'object' || Array.isArray(rules)) {
    return fail('rules', 'invalid_rule');
  }

  const ruleObj = rules as Record<string, unknown>;
  const keys = Object.keys(ruleObj);

  if (keys.length === 0) {
    return ok(true);
  }

  // 4. boolean and json have no rules in this task; non-empty rules is unsupported_for_type
  if (type === 'boolean' || type === 'json') {
    return fail('rules', 'unsupported_for_type');
  }

  // 6. Check for unknown rule names
  let allowedRules: ReadonlySet<string>;
  switch (type) {
    case 'text':
      allowedRules = TEXT_ALLOWED_RULES;
      break;
    case 'integer':
    case 'money':
      allowedRules = NUMERIC_ALLOWED_RULES;
      break;
    case 'date':
    case 'datetime':
      allowedRules = TEMPORAL_ALLOWED_RULES;
      break;
    default:
      return fail('type', 'unknown_type');
  }

  for (const k of keys) {
    if (!allowedRules.has(k)) {
      return fail('rules', 'unknown_rule');
    }
  }

  switch (type) {
    case 'text': {
      let minLen: bigint | undefined;
      let maxLen: bigint | undefined;
      let regex: RegExp | undefined;

      if (Object.prototype.hasOwnProperty.call(ruleObj, 'min_length')) {
        const parsed = parseTextLengthRule(ruleObj.min_length);
        if (!parsed.ok) {
          return fail('rules', 'invalid_rule');
        }
        minLen = parsed.val;
      }

      if (Object.prototype.hasOwnProperty.call(ruleObj, 'max_length')) {
        const parsed = parseTextLengthRule(ruleObj.max_length);
        if (!parsed.ok) {
          return fail('rules', 'invalid_rule');
        }
        maxLen = parsed.val;
      }

      if (Object.prototype.hasOwnProperty.call(ruleObj, 'pattern')) {
        const pattern = ruleObj.pattern;
        if (typeof pattern !== 'string' || pattern.length > MAX_PATTERN_LENGTH) {
          return fail('rules', 'invalid_pattern');
        }
        try {
          regex = new RegExp(pattern, 'u');
        } catch {
          try {
            regex = new RegExp(pattern);
          } catch {
            return fail('rules', 'invalid_pattern');
          }
        }
      }

      if (typeof value !== 'string') {
        return fail('value', 'invalid_type');
      }

      // Code point length, not UTF-16 code units or bytes
      let codePointsCount = 0n;
      for (const _ of value) {
        codePointsCount++;
      }

      if (minLen !== undefined && codePointsCount < minLen) {
        return fail('value', 'rule_violated', { rule: 'min_length' });
      }

      if (maxLen !== undefined && codePointsCount > maxLen) {
        return fail('value', 'rule_violated', { rule: 'max_length' });
      }

      if (regex !== undefined && !regex.test(value)) {
        return fail('value', 'rule_violated', { rule: 'pattern' });
      }

      return ok(true);
    }

    case 'integer':
    case 'money': {
      let minBound: bigint | undefined;
      let maxBound: bigint | undefined;

      if (Object.prototype.hasOwnProperty.call(ruleObj, 'min')) {
        const parsed = parseBigIntBoundary(ruleObj.min);
        if (!parsed.ok) {
          return fail('rules', 'invalid_rule');
        }
        minBound = parsed.val;
      }

      if (Object.prototype.hasOwnProperty.call(ruleObj, 'max')) {
        const parsed = parseBigIntBoundary(ruleObj.max);
        if (!parsed.ok) {
          return fail('rules', 'invalid_rule');
        }
        maxBound = parsed.val;
      }

      if (typeof value !== 'bigint') {
        return fail('value', 'invalid_type');
      }

      if (minBound !== undefined && value < minBound) {
        return fail('value', 'rule_violated', { rule: 'min' });
      }

      if (maxBound !== undefined && value > maxBound) {
        return fail('value', 'rule_violated', { rule: 'max' });
      }

      return ok(true);
    }

    case 'date': {
      let minDate: string | undefined;
      let maxDate: string | undefined;

      if (Object.prototype.hasOwnProperty.call(ruleObj, 'min')) {
        const minVal = ruleObj.min;
        if (!isValidDateString(minVal)) {
          return fail('rules', 'invalid_rule');
        }
        minDate = minVal;
      }

      if (Object.prototype.hasOwnProperty.call(ruleObj, 'max')) {
        const maxVal = ruleObj.max;
        if (!isValidDateString(maxVal)) {
          return fail('rules', 'invalid_rule');
        }
        maxDate = maxVal;
      }

      if (typeof value !== 'string') {
        return fail('value', 'invalid_type');
      }
      if (!isValidDateString(value)) {
        return fail('value', 'invalid_value');
      }

      if (minDate !== undefined && value < minDate) {
        return fail('value', 'rule_violated', { rule: 'min' });
      }

      if (maxDate !== undefined && value > maxDate) {
        return fail('value', 'rule_violated', { rule: 'max' });
      }

      return ok(true);
    }

    case 'datetime': {
      let minDateTime: string | undefined;
      let maxDateTime: string | undefined;

      if (Object.prototype.hasOwnProperty.call(ruleObj, 'min')) {
        const minVal = ruleObj.min;
        if (!isValidDateTimeString(minVal)) {
          return fail('rules', 'invalid_rule');
        }
        minDateTime = minVal;
      }

      if (Object.prototype.hasOwnProperty.call(ruleObj, 'max')) {
        const maxVal = ruleObj.max;
        if (!isValidDateTimeString(maxVal)) {
          return fail('rules', 'invalid_rule');
        }
        maxDateTime = maxVal;
      }

      if (typeof value !== 'string') {
        return fail('value', 'invalid_type');
      }
      if (!isValidDateTimeString(value)) {
        return fail('value', 'invalid_value');
      }

      if (minDateTime !== undefined && value < minDateTime) {
        return fail('value', 'rule_violated', { rule: 'min' });
      }

      if (maxDateTime !== undefined && value > maxDateTime) {
        return fail('value', 'rule_violated', { rule: 'max' });
      }

      return ok(true);
    }

    default: {
      return fail('type', 'unknown_type');
    }
  }
}
