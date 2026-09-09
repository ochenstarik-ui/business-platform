import { describe, expect, it } from 'vitest';

import { isErr, isOk, ValidationError } from '@krona/core';

import { parseFields } from '../src/fields.js';

describe('parseFields unit tests (API-13)', () => {
  describe('Surface signature and Result contract (Requirement 8)', () => {
    it('is exported as a function', () => {
      expect(typeof parseFields).toBe('function');
    });

    it('returns an Ok Result object for valid input', () => {
      const result = parseFields('id,name', ['id', 'name']);
      expect(typeof result).toBe('object');
      expect(result).not.toBeNull();
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(Array.isArray(result.value)).toBe(true);
      }
    });

    it('returns an Err Result with ValidationError for invalid input', () => {
      const result = parseFields('forbidden', ['id', 'name']);
      expect(typeof result).toBe('object');
      expect(result).not.toBeNull();
      expect(isErr(result)).toBe(true);
      if (!result.ok) {
        expect(result.error).toBeInstanceOf(ValidationError);
        expect(result.error.code).toBe('VALIDATION_ERROR');
      }
    });

    it('never throws exceptions on unexpected or malformed inputs', () => {
      expect(() => parseFields(undefined, ['id'])).not.toThrow();
      expect(() => parseFields('', ['id'])).not.toThrow();
      expect(() => parseFields('   ', ['id'])).not.toThrow();
      expect(() => parseFields(',,,', ['id'])).not.toThrow();
      expect(() => parseFields(';;;;', ['id'])).not.toThrow();
      expect(() => parseFields('id', [])).not.toThrow();
      expect(() => parseFields(undefined, [])).not.toThrow();
    });
  });

  describe('Requirement 1: Absent, empty, or whitespace-only raw -> ok([])', () => {
    const allowed = ['id', 'name', 'email'] as const;

    it('returns ok([]) when raw is undefined', () => {
      const result = parseFields(undefined, allowed);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value).toEqual([]);
      }
    });

    it('returns ok([]) when raw is an empty string', () => {
      const result = parseFields('', allowed);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value).toEqual([]);
      }
    });

    it('returns ok([]) when raw contains only spaces', () => {
      const result = parseFields('   ', allowed);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value).toEqual([]);
      }
    });

    it('returns ok([]) when raw contains only tabs and newlines', () => {
      const whitespaceInputs = [
        '\t',
        '\n',
        '\r\n',
        ' \t \n \r\n ',
      ];

      for (const input of whitespaceInputs) {
        const result = parseFields(input, allowed);
        expect(isOk(result)).toBe(true);
        if (result.ok) {
          expect(result.value).toEqual([]);
        }
      }
    });

    it('returns ok([]) when raw contains only commas and whitespace', () => {
      const commaInputs = [
        ',',
        ',,,',
        ' , , , ',
        '\t,\n,  ',
      ];

      for (const input of commaInputs) {
        const result = parseFields(input, allowed);
        expect(isOk(result)).toBe(true);
        if (result.ok) {
          expect(result.value).toEqual([]);
        }
      }
    });
  });

  describe('Requirement 2: Valid fields from allowed -> ok([...]) with preserved order', () => {
    const allowed = ['id', 'name', 'email', 'status', 'createdAt'] as const;

    it('returns ok with all specified fields when all are allowed', () => {
      const result = parseFields('id,name,email', allowed);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value).toEqual(['id', 'name', 'email']);
      }
    });

    it('preserves the order requested by the caller rather than the allowed array order', () => {
      const result1 = parseFields('email,id', allowed);
      expect(isOk(result1)).toBe(true);
      if (result1.ok) {
        expect(result1.value).toEqual(['email', 'id']);
      }

      const result2 = parseFields('status,createdAt,id', allowed);
      expect(isOk(result2)).toBe(true);
      if (result2.ok) {
        expect(result2.value).toEqual(['status', 'createdAt', 'id']);
      }
    });

    it('returns ok with single field when only one field is requested', () => {
      const result = parseFields('name', allowed);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value).toEqual(['name']);
      }
    });

    it('works with readonly arrays for allowed list', () => {
      const readonlyAllowed: readonly string[] = Object.freeze(['id', 'slug']);
      const result = parseFields('slug,id', readonlyAllowed);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value).toEqual(['slug', 'id']);
      }
    });
  });

  describe('Requirement 3: Any field not in allowed -> err(ValidationError { field: "fields", reason: "field_not_allowed" })', () => {
    const allowed = ['id', 'name', 'email'] as const;

    it('returns validation error when a single field is not in allowed', () => {
      const result = parseFields('secret', allowed);
      expect(isErr(result)).toBe(true);
      if (!result.ok) {
        expect(result.error).toBeInstanceOf(ValidationError);
        expect(result.error.code).toBe('VALIDATION_ERROR');
        expect(result.error.details).toEqual({
          field: 'fields',
          reason: 'field_not_allowed',
        });
      }
    });

    it('returns validation error when one field is valid and another is not allowed', () => {
      const result = parseFields('id,password,email', allowed);
      expect(isErr(result)).toBe(true);
      if (!result.ok) {
        expect(result.error.details).toEqual({
          field: 'fields',
          reason: 'field_not_allowed',
        });
      }
    });

    it('returns validation error when all requested fields are not in allowed', () => {
      const result = parseFields('foo,bar,baz', allowed);
      expect(isErr(result)).toBe(true);
      if (!result.ok) {
        expect(result.error.details).toEqual({
          field: 'fields',
          reason: 'field_not_allowed',
        });
      }
    });

    it('does NOT reflect the invalid field input into the error object or serialized error', () => {
      const canaryToken = 'CANARY_UNALLOWED_FIELD_998877';
      const result = parseFields(`id,${canaryToken}`, allowed);

      expect(isErr(result)).toBe(true);
      if (!result.ok) {
        expect(result.error.details).toEqual({
          field: 'fields',
          reason: 'field_not_allowed',
        });
        const serialized = JSON.stringify(result.error);
        expect(serialized).not.toContain(canaryToken);
        expect(result.error.message).not.toContain(canaryToken);
      }
    });
  });

  describe('Requirement 4: Trimming whitespace around names and ignoring empty segments', () => {
    const allowed = ['id', 'name', 'email'] as const;

    it('trims leading and trailing spaces around field names', () => {
      const result = parseFields(' id , name , email ', allowed);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value).toEqual(['id', 'name', 'email']);
      }
    });

    it('trims tabs and newlines around field names', () => {
      const result = parseFields('\tid\t, \nname\r\n', allowed);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value).toEqual(['id', 'name']);
      }
    });

    it('ignores empty segments between commas ("id,,name" -> ["id", "name"])', () => {
      const result = parseFields('id,,name', allowed);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value).toEqual(['id', 'name']);
      }
    });

    it('ignores multiple consecutive empty segments', () => {
      const result = parseFields('id,,,,name', allowed);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value).toEqual(['id', 'name']);
      }
    });

    it('ignores leading and trailing commas', () => {
      const result = parseFields(',id,name,', allowed);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value).toEqual(['id', 'name']);
      }
    });

    it('ignores combination of empty segments, whitespace, and commas', () => {
      const result = parseFields(' , id , ,  , name , ', allowed);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value).toEqual(['id', 'name']);
      }
    });
  });

  describe('Requirement 5: Duplicate fields collapse with first occurrence preserved', () => {
    const allowed = ['id', 'name', 'email', 'status'] as const;

    it('collapses adjacent duplicate fields ("id,id,name" -> ["id", "name"])', () => {
      const result = parseFields('id,id,name', allowed);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value).toEqual(['id', 'name']);
      }
    });

    it('collapses non-adjacent duplicates while preserving the first position', () => {
      const result = parseFields('name,id,name,email,id', allowed);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value).toEqual(['name', 'id', 'email']);
      }
    });

    it('collapses duplicates with varying whitespace padding', () => {
      const result = parseFields('id,  id  , id\t', allowed);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value).toEqual(['id']);
      }
    });

    it('rejects duplicated forbidden field with field_not_allowed', () => {
      const result = parseFields('forbidden,forbidden', allowed);
      expect(isErr(result)).toBe(true);
      if (!result.ok) {
        expect(result.error.details).toEqual({
          field: 'fields',
          reason: 'field_not_allowed',
        });
      }
    });
  });

  describe('Requirement 6: Empty allowed list (length 0) -> err(... reason: "empty_allowed")', () => {
    it('returns error when allowed is empty and raw has fields', () => {
      const result = parseFields('id', []);
      expect(isErr(result)).toBe(true);
      if (!result.ok) {
        expect(result.error).toBeInstanceOf(ValidationError);
        expect(result.error.code).toBe('VALIDATION_ERROR');
        expect(result.error.details).toEqual({
          field: 'fields',
          reason: 'empty_allowed',
        });
      }
    });

    it('returns error when allowed is empty and raw is undefined', () => {
      const result = parseFields(undefined, []);
      expect(isErr(result)).toBe(true);
      if (!result.ok) {
        expect(result.error.details).toEqual({
          field: 'fields',
          reason: 'empty_allowed',
        });
      }
    });

    it('returns error when allowed is empty and raw is empty string', () => {
      const result = parseFields('', []);
      expect(isErr(result)).toBe(true);
      if (!result.ok) {
        expect(result.error.details).toEqual({
          field: 'fields',
          reason: 'empty_allowed',
        });
      }
    });

    it('returns error when allowed is empty and raw is whitespace-only', () => {
      const result = parseFields('   ', []);
      expect(isErr(result)).toBe(true);
      if (!result.ok) {
        expect(result.error.details).toEqual({
          field: 'fields',
          reason: 'empty_allowed',
        });
      }
    });
  });

  describe('Requirement 7: Case-sensitivity (exact match with allowed, case NOT changed)', () => {
    it('preserves exact casing of camelCase fields', () => {
      const allowed = ['userId', 'firstName', 'lastName'] as const;
      const result = parseFields('userId,firstName', allowed);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value).toEqual(['userId', 'firstName']);
      }
    });

    it('rejects fields when casing does not match allowed list', () => {
      const allowed = ['userId', 'firstName'] as const;

      const result1 = parseFields('userid', allowed);
      expect(isErr(result1)).toBe(true);
      if (!result1.ok) {
        expect(result1.error.details).toEqual({
          field: 'fields',
          reason: 'field_not_allowed',
        });
      }

      const result2 = parseFields('USERID', allowed);
      expect(isErr(result2)).toBe(true);
      if (!result2.ok) {
        expect(result2.error.details).toEqual({
          field: 'fields',
          reason: 'field_not_allowed',
        });
      }

      const result3 = parseFields('firstname', allowed);
      expect(isErr(result3)).toBe(true);
      if (!result3.ok) {
        expect(result3.error.details).toEqual({
          field: 'fields',
          reason: 'field_not_allowed',
        });
      }
    });

    it('preserves uppercase fields if allowed defines them uppercase', () => {
      const allowed = ['ID', 'NAME', 'EMAIL'] as const;
      const result = parseFields('ID,NAME', allowed);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value).toEqual(['ID', 'NAME']);
      }

      const lowerResult = parseFields('id,name', allowed);
      expect(isErr(lowerResult)).toBe(true);
    });

    it('treats snake_case fields with exact casing', () => {
      const allowed = ['created_at', 'updated_at'] as const;
      const result = parseFields('created_at', allowed);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value).toEqual(['created_at']);
      }

      const camelResult = parseFields('createdAt', allowed);
      expect(isErr(camelResult)).toBe(true);
    });
  });

  describe('Security and robustness edge cases', () => {
    const allowed = ['id', 'name', 'status'] as const;

    it('rejects SQL injection / special characters without crashing', () => {
      const dangerousInputs = [
        "id'; DROP TABLE users; --",
        '../etc/passwd',
        '<script>alert(1)</script>',
        'id\\0name',
        'id\u0000',
      ];

      for (const dangerous of dangerousInputs) {
        const result = parseFields(dangerous, allowed);
        expect(isErr(result)).toBe(true);
        if (!result.ok) {
          expect(result.error.details).toEqual({
            field: 'fields',
            reason: 'field_not_allowed',
          });
        }
      }
    });

    it('handles prototype pollution property names safely', () => {
      const result = parseFields('__proto__,constructor,prototype', allowed);
      expect(isErr(result)).toBe(true);
      if (!result.ok) {
        expect(result.error.details).toEqual({
          field: 'fields',
          reason: 'field_not_allowed',
        });
      }
    });

    it('safely handles Object.prototype method names when explicitly in allowed', () => {
      const objectMethodAllowed = ['id', 'toString', 'valueOf'] as const;
      const result = parseFields('toString,id', objectMethodAllowed);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value).toEqual(['toString', 'id']);
      }
    });
  });
});
