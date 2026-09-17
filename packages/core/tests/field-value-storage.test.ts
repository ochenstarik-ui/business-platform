import { describe, it, expect, vi } from 'vitest';
import * as fieldDefinitionModule from '../src/field-definition.js';
import {
  fieldValueToStorage,
  fieldValueFromStorage,
  type CoreFieldType,
  ValidationError,
  type Result,
  ok,
  err,
} from '../src/index';

function errorDetailsOf(r: Result<unknown, ValidationError>): { field?: string; reason?: string } | undefined {
  expect(r.ok).toBe(false);
  if (r.ok) throw new Error('Expected an error Result, but got ok');
  expect(r.error).toBeInstanceOf(ValidationError);
  const details = r.error.details;
  return {
    field: typeof details?.field === 'string' ? details.field : undefined,
    reason: typeof details?.reason === 'string' ? details.reason : undefined,
  };
}

describe('field-value-storage (FND-CORE-64)', () => {
  describe('Requirement 1: Field type validation (CoreFieldType)', () => {
    const invalidTypes: unknown[] = [
      'float',
      'decimal',
      'number',
      'string',
      'bigint',
      'array',
      'object',
      'custom',
      'TEXT',
      'Integer',
      'Boolean',
      'Money',
      '',
      ' ',
      null,
      undefined,
      123,
      true,
      false,
      {},
      [],
      Symbol('test'),
    ];

    it('fieldValueToStorage rejects invalid field types with type/invalid_field_type', () => {
      for (const t of invalidTypes) {
        const r = fieldValueToStorage('test', t);
        expect(errorDetailsOf(r)).toEqual({
          field: 'type',
          reason: 'invalid_field_type',
        });
      }
    });

    it('fieldValueFromStorage rejects invalid field types with type/invalid_field_type', () => {
      for (const t of invalidTypes) {
        const r = fieldValueFromStorage('test', t);
        expect(errorDetailsOf(r)).toEqual({
          field: 'type',
          reason: 'invalid_field_type',
        });
      }
    });

    it('does not leak value in error details for invalid field type', () => {
      const secret = 'TOP_SECRET_PAYLOAD_TYPE_123';
      const r = fieldValueToStorage(secret, 'unknown_type');
      expect(errorDetailsOf(r)).toEqual({
        field: 'type',
        reason: 'invalid_field_type',
      });
      const dumped = JSON.stringify(r);
      expect(dumped.includes(secret)).toBe(false);
    });

    it('discriminating: verifies fieldValueToStorage delegates type guard to validateFieldDefinition from core', () => {
      const spy = vi.spyOn(fieldDefinitionModule, 'validateFieldDefinition');
      try {
        const r = fieldValueToStorage('test', 'custom_nonexistent_type');
        expect(spy).toHaveBeenCalled();
        expect(spy).toHaveBeenCalledWith(
          expect.objectContaining({
            type: 'custom_nonexistent_type',
          }),
        );
        expect(errorDetailsOf(r)).toEqual({
          field: 'type',
          reason: 'invalid_field_type',
        });
      } finally {
        spy.mockRestore();
      }
    });

    it('discriminating: verifies fieldValueFromStorage delegates type guard to validateFieldDefinition from core', () => {
      const spy = vi.spyOn(fieldDefinitionModule, 'validateFieldDefinition');
      try {
        const r = fieldValueFromStorage('test', 'custom_nonexistent_type');
        expect(spy).toHaveBeenCalled();
        expect(spy).toHaveBeenCalledWith(
          expect.objectContaining({
            type: 'custom_nonexistent_type',
          }),
        );
        expect(errorDetailsOf(r)).toEqual({
          field: 'type',
          reason: 'invalid_field_type',
        });
      } finally {
        spy.mockRestore();
      }
    });

    it('discriminating: rejects type if validateFieldDefinition rejects type even when switch case matches (ensures guard is not bypassed)', () => {
      const spy = vi.spyOn(fieldDefinitionModule, 'validateFieldDefinition').mockReturnValueOnce(
        err(new ValidationError({ field: 'type', reason: 'unknown_type' })),
      );
      try {
        const r = fieldValueToStorage('hello', 'text');
        expect(errorDetailsOf(r)).toEqual({
          field: 'type',
          reason: 'invalid_field_type',
        });
      } finally {
        spy.mockRestore();
      }
    });

    it('discriminating: rejects type in fieldValueFromStorage if validateFieldDefinition rejects type even when switch case matches', () => {
      const spy = vi.spyOn(fieldDefinitionModule, 'validateFieldDefinition').mockReturnValueOnce(
        err(new ValidationError({ field: 'type', reason: 'unknown_type' })),
      );
      try {
        const r = fieldValueFromStorage('hello', 'text');
        expect(errorDetailsOf(r)).toEqual({
          field: 'type',
          reason: 'invalid_field_type',
        });
      } finally {
        spy.mockRestore();
      }
    });

    it('discriminating: halts at type guard before value parsing when type is invalid and value would cause a value error', () => {
      const badCombinations: Array<{ value: unknown; type: unknown }> = [
        { value: undefined, type: 'bad_type_1' },
        { value: () => {}, type: 'bad_type_2' },
        { value: Symbol('fail'), type: 'bad_type_3' },
        { value: NaN, type: 'bad_type_4' },
        { value: 12345, type: 'bad_type_5' },
        { value: 'not_a_bigint', type: 'bad_type_6' },
      ];

      for (const { value, type } of badCombinations) {
        const rTo = fieldValueToStorage(value, type);
        expect(errorDetailsOf(rTo)).toEqual({
          field: 'type',
          reason: 'invalid_field_type',
        });

        const rFrom = fieldValueFromStorage(value, type);
        expect(errorDetailsOf(rFrom)).toEqual({
          field: 'type',
          reason: 'invalid_field_type',
        });
      }
    });
  });

  describe('Requirement 8: Value type mismatch (invalid_type)', () => {
    describe('fieldValueToStorage rejects wrong runtime types', () => {
      it('rejects non-bigint for money with value/invalid_type', () => {
        const nonBigints: unknown[] = ['100', 100, true, false, null, undefined, {}, []];
        for (const v of nonBigints) {
          expect(errorDetailsOf(fieldValueToStorage(v, 'money'))).toEqual({
            field: 'value',
            reason: 'invalid_type',
          });
        }
      });

      it('rejects non-bigint for integer with value/invalid_type', () => {
        const nonBigints: unknown[] = ['42', 42, true, false, null, undefined, {}, []];
        for (const v of nonBigints) {
          expect(errorDetailsOf(fieldValueToStorage(v, 'integer'))).toEqual({
            field: 'value',
            reason: 'invalid_type',
          });
        }
      });

      it('rejects non-string for text with value/invalid_type', () => {
        const nonStrings: unknown[] = [123, 10n, true, false, null, undefined, {}, []];
        for (const v of nonStrings) {
          expect(errorDetailsOf(fieldValueToStorage(v, 'text'))).toEqual({
            field: 'value',
            reason: 'invalid_type',
          });
        }
      });

      it('rejects non-boolean for boolean with value/invalid_type', () => {
        const nonBooleans: unknown[] = ['true', 'false', 1, 0, 10n, null, undefined, {}, []];
        for (const v of nonBooleans) {
          expect(errorDetailsOf(fieldValueToStorage(v, 'boolean'))).toEqual({
            field: 'value',
            reason: 'invalid_type',
          });
        }
      });

      it('rejects non-string for date with value/invalid_type', () => {
        const nonStrings: unknown[] = [123, 10n, true, false, null, undefined, {}, [], new Date()];
        for (const v of nonStrings) {
          expect(errorDetailsOf(fieldValueToStorage(v, 'date'))).toEqual({
            field: 'value',
            reason: 'invalid_type',
          });
        }
      });

      it('rejects non-string for datetime with value/invalid_type', () => {
        const nonStrings: unknown[] = [123, 10n, true, false, null, undefined, {}, [], new Date()];
        for (const v of nonStrings) {
          expect(errorDetailsOf(fieldValueToStorage(v, 'datetime'))).toEqual({
            field: 'value',
            reason: 'invalid_type',
          });
        }
      });
    });

    describe('fieldValueFromStorage rejects wrong raw types', () => {
      it('rejects non-string for money with value/invalid_type', () => {
        const nonStrings: unknown[] = [100, 100n, true, false, null, undefined, {}, []];
        for (const v of nonStrings) {
          expect(errorDetailsOf(fieldValueFromStorage(v, 'money'))).toEqual({
            field: 'value',
            reason: 'invalid_type',
          });
        }
      });

      it('rejects non-string for text with value/invalid_type', () => {
        const nonStrings: unknown[] = [123, 10n, true, false, null, undefined, {}, []];
        for (const v of nonStrings) {
          expect(errorDetailsOf(fieldValueFromStorage(v, 'text'))).toEqual({
            field: 'value',
            reason: 'invalid_type',
          });
        }
      });

      it('rejects non-boolean for boolean with value/invalid_type', () => {
        const nonBooleans: unknown[] = ['true', 'false', 1, 0, 10n, null, undefined, {}, []];
        for (const v of nonBooleans) {
          expect(errorDetailsOf(fieldValueFromStorage(v, 'boolean'))).toEqual({
            field: 'value',
            reason: 'invalid_type',
          });
        }
      });

      it('rejects non-string for date with value/invalid_type', () => {
        const nonStrings: unknown[] = [123, 10n, true, false, null, undefined, {}, []];
        for (const v of nonStrings) {
          expect(errorDetailsOf(fieldValueFromStorage(v, 'date'))).toEqual({
            field: 'value',
            reason: 'invalid_type',
          });
        }
      });

      it('rejects non-string for datetime with value/invalid_type', () => {
        const nonStrings: unknown[] = [123, 10n, true, false, null, undefined, {}, []];
        for (const v of nonStrings) {
          expect(errorDetailsOf(fieldValueFromStorage(v, 'datetime'))).toEqual({
            field: 'value',
            reason: 'invalid_type',
          });
        }
      });
    });

    it('does not leak value in error details for invalid_type', () => {
      const secret = 'SECRET_MISMATCHED_VALUE_999';
      const r = fieldValueToStorage(secret, 'money');
      expect(errorDetailsOf(r)).toEqual({
        field: 'value',
        reason: 'invalid_type',
      });
      const dumped = JSON.stringify(r);
      expect(dumped.includes(secret)).toBe(false);
    });
  });

  describe('Requirement 2: Money handling (string of decimal digits with sign, bigint in memory)', () => {
    it('translates bigint to string in stored format, never number', () => {
      const positive = fieldValueToStorage(1500n, 'money');
      expect(positive.ok).toBe(true);
      if (positive.ok) {
        expect(typeof positive.value).toBe('string');
        expect(positive.value).toBe('1500');
      }

      const zero = fieldValueToStorage(0n, 'money');
      expect(zero.ok).toBe(true);
      if (zero.ok) {
        expect(typeof zero.value).toBe('string');
        expect(zero.value).toBe('0');
      }

      const negative = fieldValueToStorage(-99n, 'money');
      expect(negative.ok).toBe(true);
      if (negative.ok) {
        expect(typeof negative.value).toBe('string');
        expect(negative.value).toBe('-99');
      }
    });

    it('parses stored string back to bigint without precision loss', () => {
      expect(fieldValueFromStorage('1500', 'money')).toEqual(ok(1500n));
      expect(fieldValueFromStorage('0', 'money')).toEqual(ok(0n));
      expect(fieldValueFromStorage('-99', 'money')).toEqual(ok(-99n));
    });

    it('mandatory huge number test: preserves precision beyond Number.MAX_SAFE_INTEGER', () => {
      const hugeValues = [
        9007199254740991n,
        9007199254740992n,
        9007199254740993n,
        -9007199254740995n,
        123456789012345678901234567890n,
        -123456789012345678901234567890n,
      ];

      for (const huge of hugeValues) {
        const stored = fieldValueToStorage(huge, 'money');
        expect(stored.ok).toBe(true);
        if (stored.ok) {
          expect(typeof stored.value).toBe('string');
          expect(stored.value).toBe(huge.toString());
          const back = fieldValueFromStorage(stored.value, 'money');
          expect(back).toEqual(ok(huge));
        }
      }
    });

    it('rejects invalid money strings from storage with value/invalid_value', () => {
      const badStrings = ['abc', '12.34', '1e5', '', '  ', '100a', '0x10', '++100', '--100', '+1500'];
      for (const raw of badStrings) {
        expect(errorDetailsOf(fieldValueFromStorage(raw, 'money'))).toEqual({
          field: 'value',
          reason: 'invalid_value',
        });
      }
    });
  });

  describe('Requirement 3: Integer handling (bigint in memory, number or string in storage)', () => {
    it('converts bigint integer to stored format (number or string) and back to bigint', () => {
      const testCases = [0n, 1n, -1n, 42n, -100n, 1000000n, -999999n];

      for (const val of testCases) {
        const stored = fieldValueToStorage(val, 'integer');
        expect(stored.ok).toBe(true);
        if (stored.ok) {
          expect(['number', 'string']).toContain(typeof stored.value);
          const back = fieldValueFromStorage(stored.value, 'integer');
          expect(back).toEqual(ok(val));
        }
      }
    });

    it('rejects invalid integer values from storage with proper error kind', () => {
      const probe = fieldValueToStorage(1n, 'integer');
      expect(probe.ok).toBe(true);
      if (probe.ok) {
        const storageType = typeof probe.value;
        if (storageType === 'number') {
          for (const badType of ['abc', '12', true, false, null, undefined, {}, []]) {
            expect(errorDetailsOf(fieldValueFromStorage(badType, 'integer'))).toEqual({
              field: 'value',
              reason: 'invalid_type',
            });
          }
          for (const badVal of [42.5, -3.14, NaN, Infinity, -Infinity]) {
            expect(errorDetailsOf(fieldValueFromStorage(badVal, 'integer'))).toEqual({
              field: 'value',
              reason: 'invalid_value',
            });
          }
        } else {
          for (const badType of [42, true, false, null, undefined, {}, []]) {
            expect(errorDetailsOf(fieldValueFromStorage(badType, 'integer'))).toEqual({
              field: 'value',
              reason: 'invalid_type',
            });
          }
          for (const badVal of ['abc', '12.34', '', '1e5']) {
            expect(errorDetailsOf(fieldValueFromStorage(badVal, 'integer'))).toEqual({
              field: 'value',
              reason: 'invalid_value',
            });
          }
        }
      }
    });

    it('mandatory safe integer boundary test: reversibly converts boundary safe integers without loss', () => {
      const safeBoundaries = [
        BigInt(Number.MIN_SAFE_INTEGER),
        BigInt(Number.MAX_SAFE_INTEGER),
      ];

      for (const val of safeBoundaries) {
        const stored = fieldValueToStorage(val, 'integer');
        expect(stored.ok).toBe(true);
        if (stored.ok) {
          expect(stored.value).toBe(Number(val));
          const back = fieldValueFromStorage(stored.value, 'integer');
          expect(back).toEqual(ok(val));
        }
      }
    });

    it('mandatory huge integer test: rejects integer values beyond safe integer range with value/invalid_value', () => {
      const hugeValues = [
        9007199254740992n,
        9007199254740993n,
        -9007199254740992n,
        -9007199254740993n,
        123456789012345678901234567890n,
        -123456789012345678901234567890n,
      ];

      for (const val of hugeValues) {
        const res = fieldValueToStorage(val, 'integer');
        expect(errorDetailsOf(res)).toEqual({
          field: 'value',
          reason: 'invalid_value',
        });
      }
    });

    it('fieldValueFromStorage rejects raw numbers beyond safe integer range or -0 with value/invalid_value', () => {
      const unsafeRawNumbers = [
        9007199254740992,
        -9007199254740992,
        1e20,
        -1e20,
        Number.MAX_VALUE,
        -Number.MAX_VALUE,
        -0,
      ];

      for (const raw of unsafeRawNumbers) {
        const res = fieldValueFromStorage(raw, 'integer');
        expect(errorDetailsOf(res)).toEqual({
          field: 'value',
          reason: 'invalid_value',
        });
      }
    });
  });

  describe('Requirement 4: Date and Datetime handling (strings in storage, reversible)', () => {
    describe('date', () => {
      it('reversibly converts date strings to storage and back', () => {
        const dates = ['2026-09-17', '2000-01-01', '1999-12-31', '2024-02-29'];
        for (const d of dates) {
          const stored = fieldValueToStorage(d, 'date');
          expect(stored.ok).toBe(true);
          if (stored.ok) {
            expect(typeof stored.value).toBe('string');
            const back = fieldValueFromStorage(stored.value, 'date');
            expect(back).toEqual(ok(d));
          }
        }
      });

      it('rejects invalid date strings with value/invalid_value', () => {
        const invalidDates = ['2024-02-30', 'not-a-date', '', '2026-13-01', '2026-00-10'];
        for (const bad of invalidDates) {
          expect(errorDetailsOf(fieldValueToStorage(bad, 'date'))).toEqual({
            field: 'value',
            reason: 'invalid_value',
          });
          expect(errorDetailsOf(fieldValueFromStorage(bad, 'date'))).toEqual({
            field: 'value',
            reason: 'invalid_value',
          });
        }
      });
    });

    describe('datetime', () => {
      it('reversibly converts datetime strings to storage and back', () => {
        const datetimes = [
          '2026-09-17T07:05:10.000Z',
          '2000-01-01T00:00:00.000Z',
          '2024-02-29T23:59:59.999Z',
        ];
        for (const dt of datetimes) {
          const stored = fieldValueToStorage(dt, 'datetime');
          expect(stored.ok).toBe(true);
          if (stored.ok) {
            expect(typeof stored.value).toBe('string');
            const back = fieldValueFromStorage(stored.value, 'datetime');
            expect(back).toEqual(ok(dt));
          }
        }
      });

      it('rejects invalid datetime strings with value/invalid_value', () => {
        const invalidDatetimes = ['not-a-datetime', '', '2026-09-17', '2026-09-17 12:00:00'];
        for (const bad of invalidDatetimes) {
          expect(errorDetailsOf(fieldValueToStorage(bad, 'datetime'))).toEqual({
            field: 'value',
            reason: 'invalid_value',
          });
          expect(errorDetailsOf(fieldValueFromStorage(bad, 'datetime'))).toEqual({
            field: 'value',
            reason: 'invalid_value',
          });
        }
      });
    });
  });

  describe('Requirement 5: Boolean handling (direct boolean transformation)', () => {
    it('converts booleans to storage and back without modification', () => {
      for (const b of [true, false]) {
        const stored = fieldValueToStorage(b, 'boolean');
        expect(stored).toEqual(ok(b));
        if (stored.ok) {
          const back = fieldValueFromStorage(stored.value, 'boolean');
          expect(back).toEqual(ok(b));
        }
      }
    });
  });

  describe('Requirement 6: JSON handling (safe serialization / validation)', () => {
    it('accepts valid JSON strings and preserves them reversibly', () => {
      const jsonCases = [
        '{"foo":"bar"}',
        '[1,2,3]',
        'true',
        '123',
        '"simple string"',
        '{"nested":{"level":2,"array":[true,false,null]}}',
      ];

      for (const j of jsonCases) {
        const stored = fieldValueToStorage(j, 'json');
        expect(stored.ok).toBe(true);
        if (stored.ok) {
          const back = fieldValueFromStorage(stored.value, 'json');
          expect(back.ok).toBe(true);
        }
      }
    });

    it('rejects circular references instead of throwing', () => {
      const circular: Record<string, unknown> = {};
      circular.self = circular;

      let res: Result<unknown, ValidationError> | undefined;
      expect(() => {
        res = fieldValueToStorage(circular, 'json');
      }).not.toThrow();

      expect(res).toBeDefined();
      if (res) {
        expect(res.ok).toBe(false);
        if (!res.ok) {
          expect(res.error).toBeInstanceOf(ValidationError);
          expect(res.error.details?.field).toBe('value');
          expect(['invalid_value', 'invalid_type']).toContain(res.error.details?.reason);
        }
      }
    });

    it('rejects undefined, functions and malformed json', () => {
      expect(errorDetailsOf(fieldValueToStorage(undefined, 'json'))?.field).toBe('value');
      expect(errorDetailsOf(fieldValueToStorage(() => {}, 'json'))?.field).toBe('value');
      expect(errorDetailsOf(fieldValueToStorage('{malformed', 'json'))).toEqual({
        field: 'value',
        reason: 'invalid_value',
      });
      expect(errorDetailsOf(fieldValueFromStorage('{malformed', 'json'))).toEqual({
        field: 'value',
        reason: 'invalid_value',
      });
    });
  });

  describe('Requirement 7: Reversibility across all 7 core types', () => {
    const roundtripCases: Array<{ type: CoreFieldType; value: unknown }> = [
      { type: 'text', value: 'hello world' },
      { type: 'text', value: '' },
      { type: 'text', value: 'multi\nline\ttext' },
      { type: 'integer', value: 0n },
      { type: 'integer', value: 42n },
      { type: 'integer', value: -100n },
      { type: 'boolean', value: true },
      { type: 'boolean', value: false },
      { type: 'date', value: '2026-09-17' },
      { type: 'datetime', value: '2026-09-17T07:05:10.000Z' },
      { type: 'money', value: 0n },
      { type: 'money', value: 1500n },
      { type: 'money', value: -50n },
      { type: 'money', value: 9007199254740991000123n },
      { type: 'json', value: '{"key":"value"}' },
    ];

    for (const { type, value } of roundtripCases) {
      it(`reversibly preserves value for type "${type}"`, () => {
        const stored = fieldValueToStorage(value, type);
        expect(stored.ok).toBe(true);
        if (stored.ok) {
          const back = fieldValueFromStorage(stored.value, type);
          expect(back).toEqual(ok(value));
        }
      });
    }
  });

  describe('Robustness and no-throw contract', () => {
    it('never throws on arbitrary malformed inputs and returns a Result', () => {
      const weirdInputs: unknown[] = [
        null,
        undefined,
        NaN,
        Infinity,
        -Infinity,
        {},
        [],
        () => {},
        Symbol('test'),
        new Date(),
        /regex/,
      ];

      for (const val of weirdInputs) {
        for (const t of ['text', 'money', 'integer', 'date', 'datetime', 'boolean', 'json', 'unknown']) {
          let toRes: unknown;
          expect(() => {
            toRes = fieldValueToStorage(val, t);
          }).not.toThrow();
          expect((toRes as Result<unknown, ValidationError>).ok === false || (toRes as Result<unknown, ValidationError>).ok === true).toBe(true);

          let fromRes: unknown;
          expect(() => {
            fromRes = fieldValueFromStorage(val, t);
          }).not.toThrow();
          expect((fromRes as Result<unknown, ValidationError>).ok === false || (fromRes as Result<unknown, ValidationError>).ok === true).toBe(true);
        }
      }
    });
  });
});
