import { describe, it, expect } from 'vitest';
import {
  coerceFieldValue,
  isOk,
  isErr,
  type CoreFieldType,
} from '../src/index';

function reasonOf(type: CoreFieldType, raw: string): string | undefined {
  const r = coerceFieldValue(raw, type);
  if (r.ok) return undefined;
  const details = r.error.details;
  return typeof details?.reason === 'string' ? details.reason : undefined;
}

describe('coerceFieldValue', () => {
  describe('text', () => {
    it('returns raw unchanged including empty', () => {
      const a = coerceFieldValue('hello', 'text');
      expect(isOk(a)).toBe(true);
      if (a.ok) expect(a.value).toBe('hello');
      const empty = coerceFieldValue('', 'text');
      expect(isOk(empty)).toBe(true);
      if (empty.ok) expect(empty.value).toBe('');
    });
  });

  describe('integer', () => {
    it('parses signed integers as bigint', () => {
      const r = coerceFieldValue('42', 'integer');
      expect(isOk(r)).toBe(true);
      if (r.ok) expect(r.value).toBe(42n);
      expect(coerceFieldValue('-7', 'integer').ok && (coerceFieldValue('-7', 'integer') as { value: bigint }).value).toBe(-7n);
      expect(coerceFieldValue('+3', 'integer').ok).toBe(true);
    });

    it('rejects fractional and garbage', () => {
      expect(reasonOf('integer', '1.5')).toBe('invalid_integer');
      expect(reasonOf('integer', '1e2')).toBe('invalid_integer');
      expect(reasonOf('integer', 'abc')).toBe('invalid_integer');
      expect(reasonOf('integer', ' 1')).toBe('invalid_integer');
    });

    it('empty → empty', () => {
      expect(reasonOf('integer', '')).toBe('empty');
    });
  });

  describe('boolean', () => {
    it('accepts true/false vocabularies case-insensitively', () => {
      for (const v of ['true', 'TRUE', '1', 'Yes', 'on']) {
        const r = coerceFieldValue(v, 'boolean');
        expect(isOk(r)).toBe(true);
        if (r.ok) expect(r.value).toBe(true);
      }
      for (const v of ['false', 'FALSE', '0', 'No', 'OFF']) {
        const r = coerceFieldValue(v, 'boolean');
        expect(isOk(r)).toBe(true);
        if (r.ok) expect(r.value).toBe(false);
      }
    });

    it('rejects other tokens', () => {
      expect(reasonOf('boolean', 'maybe')).toBe('invalid_boolean');
      expect(reasonOf('boolean', '2')).toBe('invalid_boolean');
    });

    it('empty → empty', () => {
      expect(reasonOf('boolean', '')).toBe('empty');
    });
  });

  describe('date', () => {
    it('accepts valid YYYY-MM-DD and normalizes', () => {
      const r = coerceFieldValue('2024-01-02', 'date');
      expect(isOk(r)).toBe(true);
      if (r.ok) expect(r.value).toBe('2024-01-02');
    });

    it('rejects invalid calendar and format', () => {
      expect(reasonOf('date', '2024-02-30')).toBe('invalid_date');
      expect(reasonOf('date', '2024-1-2')).toBe('invalid_date');
      expect(reasonOf('date', '02/01/2024')).toBe('invalid_date');
      expect(reasonOf('date', '2024-01-02T00:00:00Z')).toBe('invalid_date');
    });

    it('empty → empty', () => {
      expect(reasonOf('date', '')).toBe('empty');
    });
  });

  describe('datetime', () => {
    it('accepts ISO-8601 UTC and normalizes to toISOString', () => {
      const r = coerceFieldValue('2026-09-05T12:00:00Z', 'datetime');
      expect(isOk(r)).toBe(true);
      if (r.ok) expect(r.value).toBe('2026-09-05T12:00:00.000Z');
      const offset = coerceFieldValue('2026-09-05T15:00:00+03:00', 'datetime');
      expect(isOk(offset)).toBe(true);
      if (offset.ok) expect(offset.value).toBe('2026-09-05T12:00:00.000Z');
    });

    it('rejects date-only and garbage', () => {
      expect(reasonOf('datetime', '2026-09-05')).toBe('invalid_datetime');
      expect(reasonOf('datetime', 'not-a-date')).toBe('invalid_datetime');
      expect(reasonOf('datetime', '2026-09-05 12:00:00')).toBe('invalid_datetime');
    });

    it('empty → empty', () => {
      expect(reasonOf('datetime', '')).toBe('empty');
    });
  });

  describe('money', () => {
    it('parses minor units as bigint only', () => {
      const r = coerceFieldValue('1500', 'money');
      expect(isOk(r)).toBe(true);
      if (r.ok) expect(r.value).toBe(1500n);
      const neg = coerceFieldValue('-99', 'money');
      expect(isOk(neg)).toBe(true);
      if (neg.ok) expect(neg.value).toBe(-99n);
      const big = coerceFieldValue('9007199254740993', 'money');
      expect(isOk(big)).toBe(true);
      if (big.ok) expect(big.value).toBe(9007199254740993n);
    });

    it('rejects fraction, decimal point, and scientific', () => {
      expect(reasonOf('money', '1.5')).toBe('invalid_money');
      expect(reasonOf('money', '1e3')).toBe('invalid_money');
      expect(reasonOf('money', '12.00')).toBe('invalid_money');
      expect(reasonOf('money', 'abc')).toBe('invalid_money');
    });

    it('empty → empty', () => {
      expect(reasonOf('money', '')).toBe('empty');
    });
  });

  describe('json', () => {
    it('accepts parseable JSON and returns raw string', () => {
      const raw = '{"a":1}';
      const r = coerceFieldValue(raw, 'json');
      expect(isOk(r)).toBe(true);
      if (r.ok) expect(r.value).toBe(raw);
      expect(isOk(coerceFieldValue('null', 'json'))).toBe(true);
      expect(isOk(coerceFieldValue('[1,2]', 'json'))).toBe(true);
    });

    it('rejects invalid JSON without reflecting input', () => {
      const r = coerceFieldValue('{bad', 'json');
      expect(isErr(r)).toBe(true);
      if (!r.ok) {
        expect(r.error.details?.reason).toBe('invalid_json');
        const dumped = JSON.stringify(r.error.details);
        expect(dumped.includes('{bad')).toBe(false);
      }
    });

    it('empty → empty', () => {
      expect(reasonOf('json', '')).toBe('empty');
    });
  });

  describe('unknown type', () => {
    it('returns unknown_type', () => {
      const r = coerceFieldValue('x', 'float' as CoreFieldType);
      expect(isErr(r)).toBe(true);
      if (!r.ok) {
        expect(r.error.details?.reason).toBe('unknown_type');
        expect(r.error.details?.field).toBe('type');
      }
    });
  });
});
