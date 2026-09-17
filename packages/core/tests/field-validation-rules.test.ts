import { describe, it, expect } from 'vitest';
import {
  applyFieldValidationRules,
  ValidationError,
  type Result,
} from '../src/index.js';

function expectError(
  result: Result<true, ValidationError>,
  expectedDetails: Record<string, unknown>,
): void {
  expect(result.ok).toBe(false);
  if (result.ok) {
    throw new Error('Expected validation error, but got success');
  }
  expect(result.error).toBeInstanceOf(ValidationError);
  expect(result.error.details).toEqual(expectedDetails);
}

function expectSuccess(result: Result<true, ValidationError>): void {
  expect(result.ok).toBe(true);
  if (!result.ok) {
    throw new Error(`Expected success, got error: ${JSON.stringify(result.error.details)}`);
  }
  expect(result.value).toBe(true);
}

describe('applyFieldValidationRules (FND-CORE-65)', () => {
  describe('Requirement 5: Empty or absent rule sets', () => {
    const types: readonly string[] = [
      'text',
      'integer',
      'boolean',
      'date',
      'datetime',
      'money',
      'json',
    ];

    const sampleValues: Record<string, unknown> = {
      text: 'hello',
      integer: 42n,
      boolean: true,
      date: '2026-09-17',
      datetime: '2026-09-17T10:00:00Z',
      money: 10000n,
      json: '{"ok":true}',
    };

    it('succeeds for undefined rules across all core types', () => {
      for (const t of types) {
        expectSuccess(applyFieldValidationRules(sampleValues[t], t, undefined));
      }
    });

    it('succeeds for null rules across all core types', () => {
      for (const t of types) {
        expectSuccess(applyFieldValidationRules(sampleValues[t], t, null));
      }
    });

    it('succeeds for empty object rules across all core types', () => {
      for (const t of types) {
        expectSuccess(applyFieldValidationRules(sampleValues[t], t, {}));
      }
    });

    it('succeeds for empty Object.create(null) rules across all core types', () => {
      for (const t of types) {
        expectSuccess(applyFieldValidationRules(sampleValues[t], t, Object.create(null)));
      }
    });
  });

  describe('Requirement 1: Text validation rules (text)', () => {
    describe('min_length', () => {
      it('succeeds when length in code points >= min_length', () => {
        expectSuccess(applyFieldValidationRules('abcde', 'text', { min_length: 5 }));
        expectSuccess(applyFieldValidationRules('abcdef', 'text', { min_length: 5 }));
      });

      it('fails with rule_violated when length in code points < min_length', () => {
        expectError(
          applyFieldValidationRules('abcd', 'text', { min_length: 5 }),
          { field: 'value', reason: 'rule_violated', rule: 'min_length' },
        );
        expectError(
          applyFieldValidationRules('', 'text', { min_length: 1 }),
          { field: 'value', reason: 'rule_violated', rule: 'min_length' },
        );
      });

      it('rejects invalid min_length rule values with invalid_rule', () => {
        expectError(
          applyFieldValidationRules('hello', 'text', { min_length: -1 }),
          { field: 'rules', reason: 'invalid_rule' },
        );
        expectError(
          applyFieldValidationRules('hello', 'text', { min_length: 2.5 }),
          { field: 'rules', reason: 'invalid_rule' },
        );
        expectError(
          applyFieldValidationRules('hello', 'text', { min_length: '5' }),
          { field: 'rules', reason: 'invalid_rule' },
        );
      });
    });

    describe('max_length', () => {
      it('succeeds when length in code points <= max_length', () => {
        expectSuccess(applyFieldValidationRules('abc', 'text', { max_length: 3 }));
        expectSuccess(applyFieldValidationRules('ab', 'text', { max_length: 3 }));
        expectSuccess(applyFieldValidationRules('', 'text', { max_length: 0 }));
      });

      it('fails with rule_violated when length in code points > max_length', () => {
        expectError(
          applyFieldValidationRules('abcd', 'text', { max_length: 3 }),
          { field: 'value', reason: 'rule_violated', rule: 'max_length' },
        );
        expectError(
          applyFieldValidationRules('a', 'text', { max_length: 0 }),
          { field: 'value', reason: 'rule_violated', rule: 'max_length' },
        );
      });

      it('rejects invalid max_length rule values with invalid_rule', () => {
        expectError(
          applyFieldValidationRules('hello', 'text', { max_length: -1 }),
          { field: 'rules', reason: 'invalid_rule' },
        );
        expectError(
          applyFieldValidationRules('hello', 'text', { max_length: 3.14 }),
          { field: 'rules', reason: 'invalid_rule' },
        );
        expectError(
          applyFieldValidationRules('hello', 'text', { max_length: '10' }),
          { field: 'rules', reason: 'invalid_rule' },
        );
      });
    });

    describe('code points vs UTF-8 bytes and UTF-16 code units (mutation coverage)', () => {
      // '🚀' (U+1F680): 1 code point, 2 UTF-16 code units, 4 UTF-8 bytes
      it('counts single surrogate pair emoji as 1 code point, failing min_length: 2', () => {
        expectError(
          applyFieldValidationRules('🚀', 'text', { min_length: 2 }),
          { field: 'value', reason: 'rule_violated', rule: 'min_length' },
        );
      });

      it('counts single surrogate pair emoji as 1 code point, passing max_length: 1', () => {
        expectSuccess(applyFieldValidationRules('🚀', 'text', { max_length: 1 }));
      });

      it('counts two emojis as 2 code points for exact boundary [2, 2]', () => {
        expectSuccess(applyFieldValidationRules('🚀🌟', 'text', { min_length: 2, max_length: 2 }));
        expectError(
          applyFieldValidationRules('🚀🌟', 'text', { min_length: 3 }),
          { field: 'value', reason: 'rule_violated', rule: 'min_length' },
        );
        expectError(
          applyFieldValidationRules('🚀🌟', 'text', { max_length: 1 }),
          { field: 'value', reason: 'rule_violated', rule: 'max_length' },
        );
      });

      // 'Привет': 6 code points, 6 UTF-16 code units, 12 UTF-8 bytes
      it('counts Cyrillic characters as code points not bytes (max_length: 8 passes 6 code points)', () => {
        expectSuccess(applyFieldValidationRules('Привет', 'text', { max_length: 8 }));
      });

      it('counts Cyrillic characters as code points not bytes (min_length: 10 fails 6 code points)', () => {
        expectError(
          applyFieldValidationRules('Привет', 'text', { min_length: 10 }),
          { field: 'value', reason: 'rule_violated', rule: 'min_length' },
        );
      });

      // '𠮷野家': U+20BB7 (4 bytes / 2 UTF-16), '野' (3 bytes), '家' (3 bytes) => 3 code points, 4 UTF-16, 10 bytes
      it('counts CJK surrogate pair properly as 3 code points', () => {
        expectSuccess(applyFieldValidationRules('𠮷野家', 'text', { min_length: 3, max_length: 3 }));
      });
    });

    describe('pattern', () => {
      it('succeeds when value matches the regular expression pattern', () => {
        expectSuccess(applyFieldValidationRules('INV-2026-001', 'text', { pattern: '^INV-\\d{4}-\\d{3}$' }));
        expectSuccess(applyFieldValidationRules('abc', 'text', { pattern: '^[a-z]+$' }));
      });

      it('fails with rule_violated when value does not match pattern', () => {
        expectError(
          applyFieldValidationRules('bad-format', 'text', { pattern: '^INV-\\d{4}-\\d{3}$' }),
          { field: 'value', reason: 'rule_violated', rule: 'pattern' },
        );
        expectError(
          applyFieldValidationRules('ABC123', 'text', { pattern: '^[a-z]+$' }),
          { field: 'value', reason: 'rule_violated', rule: 'pattern' },
        );
      });

      it('safely rejects syntactically invalid pattern without throwing exception', () => {
        const invalidPatterns: string[] = [
          '[a-',
          '*abc',
          '(?<',
          '(',
          '++',
          '\\',
        ];

        for (const p of invalidPatterns) {
          expectError(
            applyFieldValidationRules('test', 'text', { pattern: p }),
            { field: 'rules', reason: 'invalid_pattern' },
          );
        }
      });

      it('rejects non-string pattern with invalid_pattern', () => {
        expectError(
          applyFieldValidationRules('test', 'text', { pattern: 123 }),
          { field: 'rules', reason: 'invalid_pattern' },
        );
        expectError(
          applyFieldValidationRules('test', 'text', { pattern: null }),
          { field: 'rules', reason: 'invalid_pattern' },
        );
        expectError(
          applyFieldValidationRules('test', 'text', { pattern: {} }),
          { field: 'rules', reason: 'invalid_pattern' },
        );
      });

      it('rejects excessively long pattern with invalid_pattern (mandatory security check)', () => {
        const excessivelyLongPattern = 'a'.repeat(5000);
        expectError(
          applyFieldValidationRules('test', 'text', { pattern: excessivelyLongPattern }),
          { field: 'rules', reason: 'invalid_pattern' },
        );

        const ultraLongPattern = '^([a-z0-9_]{1,10})*$' + 'x'.repeat(10000);
        expectError(
          applyFieldValidationRules('test', 'text', { pattern: ultraLongPattern }),
          { field: 'rules', reason: 'invalid_pattern' },
        );
      });
    });

    describe('combined text rules', () => {
      it('succeeds when value satisfies min_length, max_length, and pattern', () => {
        expectSuccess(
          applyFieldValidationRules('order_123', 'text', {
            min_length: 5,
            max_length: 15,
            pattern: '^order_\\d+$',
          }),
        );
      });

      it('fails with appropriate rule in details when one constraint is violated', () => {
        expectError(
          applyFieldValidationRules('ord_1', 'text', {
            min_length: 6,
            max_length: 15,
            pattern: '^order_\\d+$',
          }),
          { field: 'value', reason: 'rule_violated', rule: 'min_length' },
        );
        expectError(
          applyFieldValidationRules('order_1234567890', 'text', {
            min_length: 5,
            max_length: 10,
            pattern: '^order_\\d+$',
          }),
          { field: 'value', reason: 'rule_violated', rule: 'max_length' },
        );
        expectError(
          applyFieldValidationRules('cust_1234', 'text', {
            min_length: 5,
            max_length: 15,
            pattern: '^order_\\d+$',
          }),
          { field: 'value', reason: 'rule_violated', rule: 'pattern' },
        );
      });
    });
  });

  describe('Requirement 2: Integer validation rules (integer)', () => {
    it('succeeds when bigint value satisfies min and max boundaries', () => {
      expectSuccess(applyFieldValidationRules(10n, 'integer', { min: 5n, max: 15n }));
      expectSuccess(applyFieldValidationRules(5n, 'integer', { min: 5n, max: 15n }));
      expectSuccess(applyFieldValidationRules(15n, 'integer', { min: 5n, max: 15n }));
      expectSuccess(applyFieldValidationRules(0n, 'integer', { min: -10n, max: 10n }));
    });

    it('succeeds when rule bounds are provided as integer numbers or bigints', () => {
      expectSuccess(applyFieldValidationRules(10n, 'integer', { min: 10 }));
      expectSuccess(applyFieldValidationRules(10n, 'integer', { max: 10 }));
    });

    it('fails with rule_violated when value < min', () => {
      expectError(
        applyFieldValidationRules(4n, 'integer', { min: 5n }),
        { field: 'value', reason: 'rule_violated', rule: 'min' },
      );
      expectError(
        applyFieldValidationRules(-11n, 'integer', { min: -10n }),
        { field: 'value', reason: 'rule_violated', rule: 'min' },
      );
    });

    it('fails with rule_violated when value > max', () => {
      expectError(
        applyFieldValidationRules(16n, 'integer', { max: 15n }),
        { field: 'value', reason: 'rule_violated', rule: 'max' },
      );
      expectError(
        applyFieldValidationRules(1n, 'integer', { max: 0n }),
        { field: 'value', reason: 'rule_violated', rule: 'max' },
      );
    });

    it('rejects rules specified with floating-point numbers with invalid_rule', () => {
      expectError(
        applyFieldValidationRules(10n, 'integer', { min: 5.5 }),
        { field: 'rules', reason: 'invalid_rule' },
      );
      expectError(
        applyFieldValidationRules(10n, 'integer', { max: 15.1 }),
        { field: 'rules', reason: 'invalid_rule' },
      );
      expectError(
        applyFieldValidationRules(10n, 'integer', { min: 0.1 }),
        { field: 'rules', reason: 'invalid_rule' },
      );
      expectError(
        applyFieldValidationRules(10n, 'integer', { min: NaN }),
        { field: 'rules', reason: 'invalid_rule' },
      );
      expectError(
        applyFieldValidationRules(10n, 'integer', { max: Infinity }),
        { field: 'rules', reason: 'invalid_rule' },
      );
      expectError(
        applyFieldValidationRules(10n, 'integer', { min: '5.5' }),
        { field: 'rules', reason: 'invalid_rule' },
      );
    });

    it('mandatory check: boundary exceeding Number.MAX_SAFE_INTEGER operates with exact precision', () => {
      // 9007199254740991n is Number.MAX_SAFE_INTEGER
      // In JS IEEE 754: Number(9007199254740993n) === Number(9007199254740992n) => true (precision lost)
      // BigInt must maintain exact distinction!
      const minBound = 9007199254740993n;
      const valBelow = 9007199254740992n;
      const valExact = 9007199254740993n;

      expectError(
        applyFieldValidationRules(valBelow, 'integer', { min: minBound }),
        { field: 'value', reason: 'rule_violated', rule: 'min' },
      );
      expectSuccess(applyFieldValidationRules(valExact, 'integer', { min: minBound }));

      const maxBound = 9007199254740993n;
      const valAbove = 9007199254740994n;

      expectError(
        applyFieldValidationRules(valAbove, 'integer', { max: maxBound }),
        { field: 'value', reason: 'rule_violated', rule: 'max' },
      );
      expectSuccess(applyFieldValidationRules(valExact, 'integer', { max: maxBound }));

      // Large 128-bit integers
      const hugeMin = 123456789012345678901234567890n;
      expectError(
        applyFieldValidationRules(123456789012345678901234567889n, 'integer', { min: hugeMin }),
        { field: 'value', reason: 'rule_violated', rule: 'min' },
      );
      expectSuccess(applyFieldValidationRules(hugeMin, 'integer', { min: hugeMin }));
    });
  });

  describe('Requirement 2: Money validation rules (money)', () => {
    it('succeeds when money amount in minor units (bigint) satisfies min and max', () => {
      expectSuccess(applyFieldValidationRules(1000n, 'money', { min: 500n, max: 2000n }));
      expectSuccess(applyFieldValidationRules(500n, 'money', { min: 500n, max: 2000n }));
      expectSuccess(applyFieldValidationRules(2000n, 'money', { min: 500n, max: 2000n }));
      expectSuccess(applyFieldValidationRules(0n, 'money', { min: 0n }));
    });

    it('fails with rule_violated when money amount < min', () => {
      expectError(
        applyFieldValidationRules(499n, 'money', { min: 500n }),
        { field: 'value', reason: 'rule_violated', rule: 'min' },
      );
    });

    it('fails with rule_violated when money amount > max', () => {
      expectError(
        applyFieldValidationRules(2001n, 'money', { max: 2000n }),
        { field: 'value', reason: 'rule_violated', rule: 'max' },
      );
    });

    it('rejects floating-point rules for money with invalid_rule', () => {
      expectError(
        applyFieldValidationRules(1000n, 'money', { min: 10.5 }),
        { field: 'rules', reason: 'invalid_rule' },
      );
      expectError(
        applyFieldValidationRules(1000n, 'money', { max: 99.99 }),
        { field: 'rules', reason: 'invalid_rule' },
      );
      expectError(
        applyFieldValidationRules(1000n, 'money', { min: '10.5' }),
        { field: 'rules', reason: 'invalid_rule' },
      );
      expectError(
        applyFieldValidationRules(1000n, 'money', { min: NaN }),
        { field: 'rules', reason: 'invalid_rule' },
      );
    });

    it('mandatory check: money amounts exceeding Number.MAX_SAFE_INTEGER operate with exact precision', () => {
      const minBound = 9007199254740993n;
      const valBelow = 9007199254740992n;
      const valExact = 9007199254740993n;

      expectError(
        applyFieldValidationRules(valBelow, 'money', { min: minBound }),
        { field: 'value', reason: 'rule_violated', rule: 'min' },
      );
      expectSuccess(applyFieldValidationRules(valExact, 'money', { min: minBound }));

      const maxBound = 9007199254740993n;
      const valAbove = 9007199254740994n;

      expectError(
        applyFieldValidationRules(valAbove, 'money', { max: maxBound }),
        { field: 'value', reason: 'rule_violated', rule: 'max' },
      );
      expectSuccess(applyFieldValidationRules(valExact, 'money', { max: maxBound }));
    });
  });

  describe('Requirement 3: Date and Datetime validation rules (date, datetime)', () => {
    describe('date (YYYY-MM-DD)', () => {
      it('succeeds when date string is within lexicographic bounds [min, max]', () => {
        expectSuccess(
          applyFieldValidationRules('2026-06-15', 'date', {
            min: '2026-01-01',
            max: '2026-12-31',
          }),
        );
        expectSuccess(applyFieldValidationRules('2026-01-01', 'date', { min: '2026-01-01' }));
        expectSuccess(applyFieldValidationRules('2026-12-31', 'date', { max: '2026-12-31' }));
      });

      it('fails with rule_violated when date < min', () => {
        expectError(
          applyFieldValidationRules('2025-12-31', 'date', { min: '2026-01-01' }),
          { field: 'value', reason: 'rule_violated', rule: 'min' },
        );
      });

      it('fails with rule_violated when date > max', () => {
        expectError(
          applyFieldValidationRules('2027-01-01', 'date', { max: '2026-12-31' }),
          { field: 'value', reason: 'rule_violated', rule: 'max' },
        );
      });

      it('rejects non-string date rule with invalid_rule', () => {
        expectError(
          applyFieldValidationRules('2026-06-15', 'date', { min: 20260101 }),
          { field: 'rules', reason: 'invalid_rule' },
        );
        expectError(
          applyFieldValidationRules('2026-06-15', 'date', { max: true }),
          { field: 'rules', reason: 'invalid_rule' },
        );
      });
    });

    describe('datetime (ISO-8601 with timezone)', () => {
      it('succeeds when datetime string is within lexicographic bounds [min, max]', () => {
        expectSuccess(
          applyFieldValidationRules('2026-06-15T12:00:00Z', 'datetime', {
            min: '2026-01-01T00:00:00Z',
            max: '2026-12-31T23:59:59Z',
          }),
        );
        expectSuccess(
          applyFieldValidationRules('2026-01-01T00:00:00Z', 'datetime', {
            min: '2026-01-01T00:00:00Z',
          }),
        );
        expectSuccess(
          applyFieldValidationRules('2026-12-31T23:59:59Z', 'datetime', {
            max: '2026-12-31T23:59:59Z',
          }),
        );
      });

      it('fails with rule_violated when datetime < min', () => {
        expectError(
          applyFieldValidationRules('2025-12-31T23:59:59Z', 'datetime', { min: '2026-01-01T00:00:00Z' }),
          { field: 'value', reason: 'rule_violated', rule: 'min' },
        );
      });

      it('fails with rule_violated when datetime > max', () => {
        expectError(
          applyFieldValidationRules('2027-01-01T00:00:00Z', 'datetime', { max: '2026-12-31T23:59:59Z' }),
          { field: 'value', reason: 'rule_violated', rule: 'max' },
        );
      });

      it('rejects non-string datetime rule with invalid_rule', () => {
        expectError(
          applyFieldValidationRules('2026-06-15T12:00:00Z', 'datetime', { min: 12345 }),
          { field: 'rules', reason: 'invalid_rule' },
        );
      });
    });
  });

  describe('Requirement 4: Boolean and JSON have no supported rules (boolean, json)', () => {
    it('succeeds for boolean when rules are absent or empty', () => {
      expectSuccess(applyFieldValidationRules(true, 'boolean', undefined));
      expectSuccess(applyFieldValidationRules(false, 'boolean', null));
      expectSuccess(applyFieldValidationRules(true, 'boolean', {}));
    });

    it('fails with unsupported_for_type when boolean has non-empty rules', () => {
      expectError(
        applyFieldValidationRules(true, 'boolean', { required: true }),
        { field: 'rules', reason: 'unsupported_for_type' },
      );
      expectError(
        applyFieldValidationRules(false, 'boolean', { min: 0 }),
        { field: 'rules', reason: 'unsupported_for_type' },
      );
      expectError(
        applyFieldValidationRules(true, 'boolean', { pattern: 'true' }),
        { field: 'rules', reason: 'unsupported_for_type' },
      );
    });

    it('succeeds for json when rules are absent or empty', () => {
      expectSuccess(applyFieldValidationRules('{"ok":true}', 'json', undefined));
      expectSuccess(applyFieldValidationRules('{}', 'json', null));
      expectSuccess(applyFieldValidationRules('[]', 'json', {}));
    });

    it('fails with unsupported_for_type when json has non-empty rules', () => {
      expectError(
        applyFieldValidationRules('{"ok":true}', 'json', { max_length: 100 }),
        { field: 'rules', reason: 'unsupported_for_type' },
      );
      expectError(
        applyFieldValidationRules('{}', 'json', { schema: 'any' }),
        { field: 'rules', reason: 'unsupported_for_type' },
      );
      expectError(
        applyFieldValidationRules('[]', 'json', { min: 1 }),
        { field: 'rules', reason: 'unsupported_for_type' },
      );
    });
  });

  describe('Requirement 6: Unknown rule names', () => {
    it('fails with unknown_rule when text has unknown rule names or typos', () => {
      expectError(
        applyFieldValidationRules('hello', 'text', { min_lenght: 5 }),
        { field: 'rules', reason: 'unknown_rule' },
      );
      expectError(
        applyFieldValidationRules('hello', 'text', { min: 5 }),
        { field: 'rules', reason: 'unknown_rule' },
      );
      expectError(
        applyFieldValidationRules('hello', 'text', { regex: '^[a-z]+$' }),
        { field: 'rules', reason: 'unknown_rule' },
      );
      expectError(
        applyFieldValidationRules('hello', 'text', { disallowed: true }),
        { field: 'rules', reason: 'unknown_rule' },
      );
    });

    it('fails with unknown_rule when integer has unknown rule names or typos', () => {
      expectError(
        applyFieldValidationRules(10n, 'integer', { min_length: 5 }),
        { field: 'rules', reason: 'unknown_rule' },
      );
      expectError(
        applyFieldValidationRules(10n, 'integer', { pattern: '^\\d+$' }),
        { field: 'rules', reason: 'unknown_rule' },
      );
      expectError(
        applyFieldValidationRules(10n, 'integer', { minimum: 5 }),
        { field: 'rules', reason: 'unknown_rule' },
      );
    });

    it('fails with unknown_rule when money has unknown rule names', () => {
      expectError(
        applyFieldValidationRules(1000n, 'money', { min_amount: 500 }),
        { field: 'rules', reason: 'unknown_rule' },
      );
      expectError(
        applyFieldValidationRules(1000n, 'money', { pattern: '.*' }),
        { field: 'rules', reason: 'unknown_rule' },
      );
      expectError(
        applyFieldValidationRules(1000n, 'money', { currency: 'USD' }),
        { field: 'rules', reason: 'unknown_rule' },
      );
    });

    it('fails with unknown_rule when date has unknown rule names', () => {
      expectError(
        applyFieldValidationRules('2026-09-17', 'date', { min_date: '2026-01-01' }),
        { field: 'rules', reason: 'unknown_rule' },
      );
      expectError(
        applyFieldValidationRules('2026-09-17', 'date', { pattern: '.*' }),
        { field: 'rules', reason: 'unknown_rule' },
      );
    });

    it('fails with unknown_rule when datetime has unknown rule names', () => {
      expectError(
        applyFieldValidationRules('2026-09-17T10:00:00Z', 'datetime', { min_datetime: '2026-01-01' }),
        { field: 'rules', reason: 'unknown_rule' },
      );
      expectError(
        applyFieldValidationRules('2026-09-17T10:00:00Z', 'datetime', { format: 'iso' }),
        { field: 'rules', reason: 'unknown_rule' },
      );
    });
  });

  describe('Invalid rules container types', () => {
    it('rejects non-object rules containers with invalid_rule', () => {
      expectError(
        applyFieldValidationRules('hello', 'text', 'min_length: 5'),
        { field: 'rules', reason: 'invalid_rule' },
      );
      expectError(
        applyFieldValidationRules('hello', 'text', 123),
        { field: 'rules', reason: 'invalid_rule' },
      );
      expectError(
        applyFieldValidationRules('hello', 'text', true),
        { field: 'rules', reason: 'invalid_rule' },
      );
      expectError(
        applyFieldValidationRules('hello', 'text', ['min_length']),
        { field: 'rules', reason: 'invalid_rule' },
      );
    });
  });

  describe('Prototype pollution and safe property access', () => {
    it('does not treat inherited prototype properties as validation rules for empty object', () => {
      const emptyRules = {};
      expectSuccess(applyFieldValidationRules('test', 'text', emptyRules));
    });

    it('rejects own prototype-poisoning keys as unknown_rule', () => {
      const pollutedRules = JSON.parse('{"__proto__": {"polluted": true}}');
      expectError(
        applyFieldValidationRules('test', 'text', pollutedRules),
        { field: 'rules', reason: 'unknown_rule' },
      );
    });

    it('works correctly with Object.create(null) containing valid rules', () => {
      const safeRules = Object.create(null) as Record<string, unknown>;
      safeRules.min_length = 2;
      safeRules.max_length = 5;

      expectSuccess(applyFieldValidationRules('test', 'text', safeRules));
      expectError(
        applyFieldValidationRules('t', 'text', safeRules),
        { field: 'value', reason: 'rule_violated', rule: 'min_length' },
      );
    });
  });
});
