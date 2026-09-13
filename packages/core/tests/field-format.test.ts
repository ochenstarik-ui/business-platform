import { describe, it, expect } from 'vitest';
import {
  formatFieldValue,
  coerceFieldValue,
  isOk,
  isErr,
  type CoreFieldType,
  ValidationError,
} from '../src/index';

function errorOf(value: unknown, type: unknown): { field?: string; reason?: string } | undefined {
  const r = formatFieldValue(value as string | bigint | boolean, type as CoreFieldType);
  if (r.ok) return undefined;
  const details = r.error.details;
  return {
    field: typeof details?.field === 'string' ? details.field : undefined,
    reason: typeof details?.reason === 'string' ? details.reason : undefined,
  };
}

describe('formatFieldValue', () => {
  describe('unknown type', () => {
    it('returns unknown_type when type is not in CoreFieldType', () => {
      const invalidTypes = ['float', 'decimal', 'object', '', 'number', 'int', 'array'];
      for (const t of invalidTypes) {
        const r = formatFieldValue('test', t as CoreFieldType);
        expect(isErr(r)).toBe(true);
        if (!r.ok) {
          expect(r.error.details?.field).toBe('type');
          expect(r.error.details?.reason).toBe('unknown_type');
        }
      }
    });

    it('does not leak value in error details for unknown type', () => {
      const secret = 'SUPER_SECRET_PAYLOAD_TYPE_123';
      const r = formatFieldValue(secret, 'unknown_type_xyz' as CoreFieldType);
      expect(isErr(r)).toBe(true);
      if (!r.ok) {
        const dumped = JSON.stringify(r.error);
        expect(dumped.includes(secret)).toBe(false);
      }
    });
  });

  describe('strict type matching (invalid_type)', () => {
    describe('money / integer require bigint', () => {
      it('rejects strings for money and integer', () => {
        expect(errorOf('100', 'money')).toEqual({ field: 'value', reason: 'invalid_type' });
        expect(errorOf('100', 'integer')).toEqual({ field: 'value', reason: 'invalid_type' });
        expect(errorOf('', 'money')).toEqual({ field: 'value', reason: 'invalid_type' });
        expect(errorOf('', 'integer')).toEqual({ field: 'value', reason: 'invalid_type' });
      });

      it('rejects booleans for money and integer', () => {
        expect(errorOf(true, 'money')).toEqual({ field: 'value', reason: 'invalid_type' });
        expect(errorOf(false, 'money')).toEqual({ field: 'value', reason: 'invalid_type' });
        expect(errorOf(true, 'integer')).toEqual({ field: 'value', reason: 'invalid_type' });
        expect(errorOf(false, 'integer')).toEqual({ field: 'value', reason: 'invalid_type' });
      });

      it('rejects numbers and other objects if passed at runtime', () => {
        expect(errorOf(42, 'money')).toEqual({ field: 'value', reason: 'invalid_type' });
        expect(errorOf(42, 'integer')).toEqual({ field: 'value', reason: 'invalid_type' });
        expect(errorOf({}, 'money')).toEqual({ field: 'value', reason: 'invalid_type' });
        expect(errorOf(null, 'integer')).toEqual({ field: 'value', reason: 'invalid_type' });
      });
    });

    describe('boolean requires boolean', () => {
      it('rejects strings for boolean', () => {
        expect(errorOf('true', 'boolean')).toEqual({ field: 'value', reason: 'invalid_type' });
        expect(errorOf('false', 'boolean')).toEqual({ field: 'value', reason: 'invalid_type' });
        expect(errorOf('1', 'boolean')).toEqual({ field: 'value', reason: 'invalid_type' });
        expect(errorOf('', 'boolean')).toEqual({ field: 'value', reason: 'invalid_type' });
      });

      it('rejects bigint for boolean', () => {
        expect(errorOf(1n, 'boolean')).toEqual({ field: 'value', reason: 'invalid_type' });
        expect(errorOf(0n, 'boolean')).toEqual({ field: 'value', reason: 'invalid_type' });
      });

      it('rejects numbers for boolean', () => {
        expect(errorOf(1, 'boolean')).toEqual({ field: 'value', reason: 'invalid_type' });
        expect(errorOf(0, 'boolean')).toEqual({ field: 'value', reason: 'invalid_type' });
      });
    });

    describe('text, date, datetime, json require string', () => {
      const stringTypes: CoreFieldType[] = ['text', 'date', 'datetime', 'json'];

      it('rejects boolean for string types', () => {
        for (const t of stringTypes) {
          expect(errorOf(true, t)).toEqual({ field: 'value', reason: 'invalid_type' });
          expect(errorOf(false, t)).toEqual({ field: 'value', reason: 'invalid_type' });
        }
      });

      it('rejects bigint for string types', () => {
        for (const t of stringTypes) {
          expect(errorOf(42n, t)).toEqual({ field: 'value', reason: 'invalid_type' });
          expect(errorOf(0n, t)).toEqual({ field: 'value', reason: 'invalid_type' });
        }
      });

      it('rejects objects, numbers, and null for string types', () => {
        for (const t of stringTypes) {
          expect(errorOf(123, t)).toEqual({ field: 'value', reason: 'invalid_type' });
          expect(errorOf({}, t)).toEqual({ field: 'value', reason: 'invalid_type' });
          expect(errorOf(null, t)).toEqual({ field: 'value', reason: 'invalid_type' });
        }
      });
    });

    it('does not leak value in error details for invalid_type', () => {
      const secret = 'SUPER_SECRET_PAYLOAD_VALUE_456';
      const r = formatFieldValue(secret, 'money');
      expect(isErr(r)).toBe(true);
      if (!r.ok) {
        const dumped = JSON.stringify(r.error);
        expect(dumped.includes(secret)).toBe(false);
      }
    });
  });

  describe('formatting', () => {
    describe('money', () => {
      it('formats positive and zero bigints to minor units string', () => {
        const r0 = formatFieldValue(0n, 'money');
        expect(isOk(r0)).toBe(true);
        if (r0.ok) expect(r0.value).toBe('0');

        const r1500 = formatFieldValue(1500n, 'money');
        expect(isOk(r1500)).toBe(true);
        if (r1500.ok) expect(r1500.value).toBe('1500');
      });

      it('preserves negative sign for negative amounts', () => {
        const rNeg = formatFieldValue(-99n, 'money');
        expect(isOk(rNeg)).toBe(true);
        if (rNeg.ok) expect(rNeg.value).toBe('-99');

        const rNeg1 = formatFieldValue(-1n, 'money');
        expect(isOk(rNeg1)).toBe(true);
        if (rNeg1.ok) expect(rNeg1.value).toBe('-1');
      });

      it('preserves full precision for bigints exceeding Number.MAX_SAFE_INTEGER', () => {
        const big = 9007199254740993n;
        const rBig = formatFieldValue(big, 'money');
        expect(isOk(rBig)).toBe(true);
        if (rBig.ok) expect(rBig.value).toBe('9007199254740993');

        const huge = 123456789012345678901234567890n;
        const rHuge = formatFieldValue(huge, 'money');
        expect(isOk(rHuge)).toBe(true);
        if (rHuge.ok) expect(rHuge.value).toBe('123456789012345678901234567890');

        const negHuge = -9007199254740995n;
        const rNegHuge = formatFieldValue(negHuge, 'money');
        expect(isOk(rNegHuge)).toBe(true);
        if (rNegHuge.ok) expect(rNegHuge.value).toBe('-9007199254740995');
      });
    });

    describe('integer', () => {
      it('formats bigints to string', () => {
        const r0 = formatFieldValue(0n, 'integer');
        expect(isOk(r0)).toBe(true);
        if (r0.ok) expect(r0.value).toBe('0');

        const r42 = formatFieldValue(42n, 'integer');
        expect(isOk(r42)).toBe(true);
        if (r42.ok) expect(r42.value).toBe('42');

        const rNeg7 = formatFieldValue(-7n, 'integer');
        expect(isOk(rNeg7)).toBe(true);
        if (rNeg7.ok) expect(rNeg7.value).toBe('-7');
      });

      it('preserves full precision for large bigints', () => {
        const big = 9007199254740993n;
        const r = formatFieldValue(big, 'integer');
        expect(isOk(r)).toBe(true);
        if (r.ok) expect(r.value).toBe('9007199254740993');
      });
    });

    describe('boolean', () => {
      it('formats true and false to lowercase string', () => {
        const rTrue = formatFieldValue(true, 'boolean');
        expect(isOk(rTrue)).toBe(true);
        if (rTrue.ok) expect(rTrue.value).toBe('true');

        const rFalse = formatFieldValue(false, 'boolean');
        expect(isOk(rFalse)).toBe(true);
        if (rFalse.ok) expect(rFalse.value).toBe('false');
      });
    });

    describe('text', () => {
      it('returns text string unchanged including empty and whitespace', () => {
        const rText = formatFieldValue('hello world', 'text');
        expect(isOk(rText)).toBe(true);
        if (rText.ok) expect(rText.value).toBe('hello world');

        const rEmpty = formatFieldValue('', 'text');
        expect(isOk(rEmpty)).toBe(true);
        if (rEmpty.ok) expect(rEmpty.value).toBe('');

        const complex = '  multi\nline\twith   spaces  ';
        const rComplex = formatFieldValue(complex, 'text');
        expect(isOk(rComplex)).toBe(true);
        if (rComplex.ok) expect(rComplex.value).toBe(complex);
      });
    });

    describe('date', () => {
      it('accepts valid YYYY-MM-DD and returns as-is', () => {
        const dates = ['2024-01-02', '2026-09-14', '1999-12-31'];
        for (const d of dates) {
          const r = formatFieldValue(d, 'date');
          expect(isOk(r)).toBe(true);
          if (r.ok) expect(r.value).toBe(d);
        }
      });

      it('rejects invalid date formats with invalid_date', () => {
        const invalidDates = [
          '2024-1-2',
          '02/01/2024',
          '2024-01-02T00:00:00Z',
          'not-a-date',
          '',
          '2024-01-02 extra',
          'prefix 2024-01-02',
          '2024-01-02\n',
          '24-01-02',
        ];
        for (const bad of invalidDates) {
          const r = formatFieldValue(bad, 'date');
          expect(isErr(r)).toBe(true);
          if (!r.ok) {
            expect(r.error.details?.field).toBe('value');
            expect(r.error.details?.reason).toBe('invalid_date');
          }
        }
      });

      it('does not leak invalid date input in error details', () => {
        const secret = 'SECRET_DATE_2026-99-99';
        const r = formatFieldValue(secret, 'date');
        expect(isErr(r)).toBe(true);
        if (!r.ok) {
          const dumped = JSON.stringify(r.error);
          expect(dumped.includes(secret)).toBe(false);
        }
      });
    });

    describe('datetime', () => {
      it('accepts valid ISO datetime forms', () => {
        const datetimes = [
          '2026-09-05T12:00:00.000Z',
          '2026-09-14T01:05:00Z',
          '2026-09-05T15:00:00+03:00',
        ];
        for (const dt of datetimes) {
          const r = formatFieldValue(dt, 'datetime');
          expect(isOk(r)).toBe(true);
          if (r.ok) expect(typeof r.value).toBe('string');
        }
      });

      it('rejects non-ISO datetimes with invalid_datetime', () => {
        const invalidDatetimes = [
          '2026-09-05',
          'not-a-datetime',
          '',
          '2026-09-05 12:00:00',
          '2026-09-05T25:00:00Z',
          '2026/09/05 12:00:00',
        ];
        for (const bad of invalidDatetimes) {
          const r = formatFieldValue(bad, 'datetime');
          expect(isErr(r)).toBe(true);
          if (!r.ok) {
            expect(r.error.details?.field).toBe('value');
            expect(r.error.details?.reason).toBe('invalid_datetime');
          }
        }
      });

      it('does not leak invalid datetime input in error details', () => {
        const secret = 'SECRET_DATETIME_INVALID';
        const r = formatFieldValue(secret, 'datetime');
        expect(isErr(r)).toBe(true);
        if (!r.ok) {
          const dumped = JSON.stringify(r.error);
          expect(dumped.includes(secret)).toBe(false);
        }
      });
    });

    describe('json', () => {
      it('accepts parseable JSON and returns the raw string without repackaging', () => {
        const rawObjects = [
          '{"a":1}',
          '{"z": 1, "a": 2, "nested": {"k": [1, 2, 3]}}',
          '[1, "two", null, true]',
          'null',
          'true',
          '123',
          '"hello"',
          '{\n  "b": 2,\n  "a": 1\n}',
        ];
        for (const raw of rawObjects) {
          const r = formatFieldValue(raw, 'json');
          expect(isOk(r)).toBe(true);
          if (r.ok) {
            expect(r.value).toBe(raw);
          }
        }
      });

      it('rejects invalid JSON with invalid_json', () => {
        const invalidJsons = ['{bad', '{a: 1}', '{"a": }', '', 'undefined', '{"foo": bar}'];
        for (const bad of invalidJsons) {
          const r = formatFieldValue(bad, 'json');
          expect(isErr(r)).toBe(true);
          if (!r.ok) {
            expect(r.error.details?.field).toBe('value');
            expect(r.error.details?.reason).toBe('invalid_json');
          }
        }
      });

      it('does not leak invalid json input in error details', () => {
        const secret = '{"secret": "LEAK_ME_IF_YOU_CAN';
        const r = formatFieldValue(secret, 'json');
        expect(isErr(r)).toBe(true);
        if (!r.ok) {
          const dumped = JSON.stringify(r.error);
          expect(dumped.includes('LEAK_ME_IF_YOU_CAN')).toBe(false);
        }
      });
    });
  });

  describe('round-trip invariant with coerceFieldValue', () => {
    it('satisfies formatFieldValue(coerceFieldValue(x, t).value, t).value === canonical(x) for money', () => {
      const moneyCases = [
        { input: '1500', canonical: '1500' },
        { input: '+1500', canonical: '1500' },
        { input: '-99', canonical: '-99' },
        { input: '0', canonical: '0' },
        { input: '9007199254740993', canonical: '9007199254740993' },
      ];
      for (const { input, canonical } of moneyCases) {
        const coerced = coerceFieldValue(input, 'money');
        expect(isOk(coerced)).toBe(true);
        if (coerced.ok) {
          const formatted = formatFieldValue(coerced.value, 'money');
          expect(isOk(formatted)).toBe(true);
          if (formatted.ok) {
            expect(formatted.value).toBe(canonical);
          }
        }
      }
    });

    it('satisfies round-trip invariant for integer', () => {
      const intCases = [
        { input: '42', canonical: '42' },
        { input: '+3', canonical: '3' },
        { input: '-7', canonical: '-7' },
        { input: '0', canonical: '0' },
        { input: '9007199254740993', canonical: '9007199254740993' },
      ];
      for (const { input, canonical } of intCases) {
        const coerced = coerceFieldValue(input, 'integer');
        expect(isOk(coerced)).toBe(true);
        if (coerced.ok) {
          const formatted = formatFieldValue(coerced.value, 'integer');
          expect(isOk(formatted)).toBe(true);
          if (formatted.ok) {
            expect(formatted.value).toBe(canonical);
          }
        }
      }
    });

    it('satisfies round-trip invariant for boolean', () => {
      const boolCases = [
        { input: 'true', canonical: 'true' },
        { input: 'TRUE', canonical: 'true' },
        { input: 'Yes', canonical: 'true' },
        { input: '1', canonical: 'true' },
        { input: 'on', canonical: 'true' },
        { input: 'false', canonical: 'false' },
        { input: 'FALSE', canonical: 'false' },
        { input: 'No', canonical: 'false' },
        { input: '0', canonical: 'false' },
        { input: 'OFF', canonical: 'false' },
      ];
      for (const { input, canonical } of boolCases) {
        const coerced = coerceFieldValue(input, 'boolean');
        expect(isOk(coerced)).toBe(true);
        if (coerced.ok) {
          const formatted = formatFieldValue(coerced.value, 'boolean');
          expect(isOk(formatted)).toBe(true);
          if (formatted.ok) {
            expect(formatted.value).toBe(canonical);
          }
        }
      }
    });

    it('satisfies round-trip invariant for date', () => {
      const dateCases = [
        { input: '2024-01-02', canonical: '2024-01-02' },
        { input: '2026-09-14', canonical: '2026-09-14' },
      ];
      for (const { input, canonical } of dateCases) {
        const coerced = coerceFieldValue(input, 'date');
        expect(isOk(coerced)).toBe(true);
        if (coerced.ok) {
          const formatted = formatFieldValue(coerced.value, 'date');
          expect(isOk(formatted)).toBe(true);
          if (formatted.ok) {
            expect(formatted.value).toBe(canonical);
          }
        }
      }
    });

    it('satisfies round-trip invariant for text', () => {
      const textCases = ['hello', '', 'some longer text with punctuation!'];
      for (const input of textCases) {
        const coerced = coerceFieldValue(input, 'text');
        expect(isOk(coerced)).toBe(true);
        if (coerced.ok) {
          const formatted = formatFieldValue(coerced.value, 'text');
          expect(isOk(formatted)).toBe(true);
          if (formatted.ok) {
            expect(formatted.value).toBe(input);
          }
        }
      }
    });

    it('satisfies round-trip invariant for json', () => {
      const jsonCases = ['{"a":1}', '[1,2,3]', '{"nested":{"val":true}}'];
      for (const input of jsonCases) {
        const coerced = coerceFieldValue(input, 'json');
        expect(isOk(coerced)).toBe(true);
        if (coerced.ok) {
          const formatted = formatFieldValue(coerced.value, 'json');
          expect(isOk(formatted)).toBe(true);
          if (formatted.ok) {
            expect(formatted.value).toBe(input);
          }
        }
      }
    });
  });

  describe('no throw and error structure contract', () => {
    it('never throws on invalid inputs and always returns ValidationError Result', () => {
      const badCalls: Array<[unknown, unknown]> = [
        [undefined, 'text'],
        [null, 'integer'],
        [123, 'boolean'],
        ['not-json', 'json'],
        ['not-date', 'date'],
        ['not-dt', 'datetime'],
        ['xyz', 'not-a-type'],
      ];

      for (const [val, typ] of badCalls) {
        let res: unknown;
        expect(() => {
          res = formatFieldValue(val as string | bigint | boolean, typ as CoreFieldType);
        }).not.toThrow();
        const errResult = res as ReturnType<typeof formatFieldValue>;
        expect(isErr(errResult)).toBe(true);
        if (!errResult.ok) {
          expect(errResult.error).toBeInstanceOf(ValidationError);
          expect(typeof errResult.error.details?.field).toBe('string');
          expect(typeof errResult.error.details?.reason).toBe('string');
        }
      }
    });
  });
});
