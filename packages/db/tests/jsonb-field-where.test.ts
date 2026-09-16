import { describe, it, expect } from 'vitest';
import { isOk, isErr, ValidationError, type Result } from '@krona/core';
import {
  buildJsonbFieldWhere,
  type JsonbFieldWhere,
} from '../src/index.js';

describe('FND-DB-21 — buildJsonbFieldWhere: safe JSONB field access builder', () => {
  function assertOk(
    result: Result<JsonbFieldWhere, ValidationError>,
    expected: { readonly sql: string; readonly nextParamIndex: number },
  ): JsonbFieldWhere {
    expect(isOk(result)).toBe(true);
    if (!isOk(result)) {
      throw new Error(
        `Expected Ok, got Err: ${JSON.stringify(result.error.details ?? result.error)}`,
      );
    }
    expect(result.value.sql).toBe(expected.sql);
    expect(result.value.nextParamIndex).toBe(expected.nextParamIndex);
    expect(Object.isFrozen(result.value)).toBe(true);
    return result.value;
  }

  function assertValidationError(
    result: Result<JsonbFieldWhere, ValidationError>,
    expectedDetails: { readonly field: string; readonly reason: string },
  ): void {
    expect(isErr(result)).toBe(true);
    if (!isErr(result)) {
      throw new Error(
        `Expected Err(${JSON.stringify(expectedDetails)}), got Ok: ${JSON.stringify(
          (result as { value: unknown }).value,
        )}`,
      );
    }
    expect(result.error).toBeInstanceOf(ValidationError);
    expect(result.error.code).toBe('VALIDATION_ERROR');
    expect(result.error.details).toEqual(expectedDetails);
  }

  describe('Requirement 1 & 2: Successful building with parameterized field key', () => {
    it('builds safe JSONB field access with ->> and parameter placeholder', () => {
      const res = buildJsonbFieldWhere('fields', 'status', 1);
      const val = assertOk(res, {
        sql: '"fields" ->> $1',
        nextParamIndex: 2,
      });

      // Field key MUST NOT be substituted into the SQL string
      expect(val.sql).not.toContain('status');
      expect(val.sql).toContain('$1');
      expect(val.sql.startsWith('"fields"')).toBe(true);
    });

    it('handles arbitrary start paramIndex and increments nextParamIndex by 1', () => {
      const res = buildJsonbFieldWhere('attributes', 'lead_source', 7);
      const val = assertOk(res, {
        sql: '"attributes" ->> $7',
        nextParamIndex: 8,
      });

      expect(val.sql).not.toContain('lead_source');
      expect(val.sql).toContain('$7');
      expect(val.nextParamIndex).toBe(8);
    });

    it('accepts single-letter keys (a, z)', () => {
      const resA = buildJsonbFieldWhere('fields', 'a', 1);
      assertOk(resA, { sql: '"fields" ->> $1', nextParamIndex: 2 });

      const resZ = buildJsonbFieldWhere('fields', 'z', 3);
      assertOk(resZ, { sql: '"fields" ->> $3', nextParamIndex: 4 });
    });

    it('accepts snake_case keys with numbers and underscores', () => {
      const res1 = buildJsonbFieldWhere('fields', 'contract_number_v2', 2);
      assertOk(res1, { sql: '"fields" ->> $2', nextParamIndex: 3 });

      const res2 = buildJsonbFieldWhere('data', 'ext_ref_1', 5);
      assertOk(res2, { sql: '"data" ->> $5', nextParamIndex: 6 });
    });

    it('accepts keys at the exact maximum length of 60 characters', () => {
      const maxKey = 'a' + 'x'.repeat(59);
      expect(maxKey.length).toBe(60);

      const res = buildJsonbFieldWhere('fields', maxKey, 1);
      const val = assertOk(res, { sql: '"fields" ->> $1', nextParamIndex: 2 });
      expect(val.sql).not.toContain(maxKey);
    });

    it('handles column names that require quote escaping according to quoteIdentifier', () => {
      // quoteIdentifier escapes internal double quotes
      const res = buildJsonbFieldWhere('we"ird', 'custom_key', 1);
      assertOk(res, {
        sql: '"we""ird" ->> $1',
        nextParamIndex: 2,
      });
    });
  });

  describe('Requirement 3: Column validation via quoteIdentifier (as-is errors)', () => {
    it('returns quoteIdentifier error as-is when column is not a string', () => {
      const invalidColumns = [null, undefined, 123, true, false, {}, []];

      for (const col of invalidColumns) {
        assertValidationError(buildJsonbFieldWhere(col, 'key', 1), {
          field: 'identifier',
          reason: 'invalid_type',
        });
      }
    });

    it('returns quoteIdentifier error as-is when column is empty or whitespace-only', () => {
      assertValidationError(buildJsonbFieldWhere('', 'key', 1), {
        field: 'identifier',
        reason: 'empty',
      });
      assertValidationError(buildJsonbFieldWhere('   ', 'key', 1), {
        field: 'identifier',
        reason: 'empty',
      });
    });

    it('returns quoteIdentifier error as-is when column contains invalid characters', () => {
      const badColumns = ['col\0name', 'col\nname', 'col\rname', 'col\tname', 'col\x01name'];

      for (const col of badColumns) {
        assertValidationError(buildJsonbFieldWhere(col, 'key', 1), {
          field: 'identifier',
          reason: 'invalid_char',
        });
      }
    });

    it('returns quoteIdentifier error as-is when column exceeds 63 bytes', () => {
      const longCol = 'a'.repeat(64);
      assertValidationError(buildJsonbFieldWhere(longCol, 'key', 1), {
        field: 'identifier',
        reason: 'too_long',
      });
    });

    it('ensures quoteIdentifier error details are NOT substituted with custom column field name', () => {
      const res = buildJsonbFieldWhere(null, 'key', 1);
      expect(isErr(res)).toBe(true);
      if (isErr(res)) {
        // field MUST be 'identifier' from quoteIdentifier, NOT 'column'
        expect(res.error.details.field).toBe('identifier');
        expect(res.error.details.field).not.toBe('column');
      }
    });
  });

  describe('Requirement 3: FieldKey validation (rule: ^[a-z][a-z0-9_]{0,59}$)', () => {
    it('rejects non-string fieldKey with { field: "fieldKey", reason: "invalid_key" }', () => {
      const nonStrings = [null, undefined, 123, true, false, {}, [], Symbol('sym')];

      for (const badKey of nonStrings) {
        assertValidationError(buildJsonbFieldWhere('fields', badKey, 1), {
          field: 'fieldKey',
          reason: 'invalid_key',
        });
      }
    });

    it('rejects empty string fieldKey with invalid_key', () => {
      assertValidationError(buildJsonbFieldWhere('fields', '', 1), {
        field: 'fieldKey',
        reason: 'invalid_key',
      });
    });

    it('rejects fieldKey starting with a digit with invalid_key', () => {
      assertValidationError(buildJsonbFieldWhere('fields', '1key', 1), {
        field: 'fieldKey',
        reason: 'invalid_key',
      });
      assertValidationError(buildJsonbFieldWhere('fields', '0_field', 1), {
        field: 'fieldKey',
        reason: 'invalid_key',
      });
    });

    it('rejects fieldKey starting with an underscore with invalid_key', () => {
      assertValidationError(buildJsonbFieldWhere('fields', '_key', 1), {
        field: 'fieldKey',
        reason: 'invalid_key',
      });
      assertValidationError(buildJsonbFieldWhere('fields', '__private', 1), {
        field: 'fieldKey',
        reason: 'invalid_key',
      });
    });

    it('rejects fieldKey containing uppercase characters with invalid_key', () => {
      assertValidationError(buildJsonbFieldWhere('fields', 'ContractId', 1), {
        field: 'fieldKey',
        reason: 'invalid_key',
      });
      assertValidationError(buildJsonbFieldWhere('fields', 'contract_Id', 1), {
        field: 'fieldKey',
        reason: 'invalid_key',
      });
      assertValidationError(buildJsonbFieldWhere('fields', 'STATUS', 1), {
        field: 'fieldKey',
        reason: 'invalid_key',
      });
    });

    it('rejects fieldKey with special characters, hyphens, dots or spaces with invalid_key', () => {
      const invalidKeys = [
        'contract-number',
        'field.name',
        'field$name',
        'field name',
        'field@name',
        'field/name',
        'field:name',
      ];

      for (const badKey of invalidKeys) {
        assertValidationError(buildJsonbFieldWhere('fields', badKey, 1), {
          field: 'fieldKey',
          reason: 'invalid_key',
        });
      }
    });

    it('rejects fieldKey with non-ASCII or Cyrillic characters with invalid_key', () => {
      assertValidationError(buildJsonbFieldWhere('fields', 'поле', 1), {
        field: 'fieldKey',
        reason: 'invalid_key',
      });
      assertValidationError(buildJsonbFieldWhere('fields', 'ключ', 1), {
        field: 'fieldKey',
        reason: 'invalid_key',
      });
    });

    it('rejects fieldKey longer than 60 characters with invalid_key', () => {
      const tooLongKey = 'a' + 'x'.repeat(60); // 61 characters
      expect(tooLongKey.length).toBe(61);
      assertValidationError(buildJsonbFieldWhere('fields', tooLongKey, 1), {
        field: 'fieldKey',
        reason: 'invalid_key',
      });

      const veryLongKey = 'a'.repeat(100);
      assertValidationError(buildJsonbFieldWhere('fields', veryLongKey, 1), {
        field: 'fieldKey',
        reason: 'invalid_key',
      });
    });
  });

  describe('Requirement 3: ParamIndex validation (integer >= 1)', () => {
    it('rejects zero with { field: "paramIndex", reason: "invalid_type" }', () => {
      assertValidationError(buildJsonbFieldWhere('fields', 'status', 0), {
        field: 'paramIndex',
        reason: 'invalid_type',
      });
    });

    it('rejects negative numbers with invalid_type', () => {
      assertValidationError(buildJsonbFieldWhere('fields', 'status', -1), {
        field: 'paramIndex',
        reason: 'invalid_type',
      });
      assertValidationError(buildJsonbFieldWhere('fields', 'status', -100), {
        field: 'paramIndex',
        reason: 'invalid_type',
      });
    });

    it('rejects non-integer / floating-point numbers with invalid_type', () => {
      const floats = [1.5, 0.1, 2.99, -0.5, 3.14159];

      for (const f of floats) {
        assertValidationError(buildJsonbFieldWhere('fields', 'status', f), {
          field: 'paramIndex',
          reason: 'invalid_type',
        });
      }
    });

    it('rejects NaN and Infinities with invalid_type', () => {
      assertValidationError(buildJsonbFieldWhere('fields', 'status', NaN), {
        field: 'paramIndex',
        reason: 'invalid_type',
      });
      assertValidationError(buildJsonbFieldWhere('fields', 'status', Infinity), {
        field: 'paramIndex',
        reason: 'invalid_type',
      });
      assertValidationError(buildJsonbFieldWhere('fields', 'status', -Infinity), {
        field: 'paramIndex',
        reason: 'invalid_type',
      });
    });

    it('rejects unsafe integer overflow (>= Number.MAX_SAFE_INTEGER) with invalid_type', () => {
      assertValidationError(
        buildJsonbFieldWhere('fields', 'status', Number.MAX_SAFE_INTEGER),
        {
          field: 'paramIndex',
          reason: 'invalid_type',
        },
      );
      assertValidationError(
        buildJsonbFieldWhere('fields', 'status', Number.MAX_SAFE_INTEGER + 1),
        {
          field: 'paramIndex',
          reason: 'invalid_type',
        },
      );
    });

    it('rejects non-number paramIndex types with invalid_type', () => {
      const nonNumbers = ['1', null, undefined, true, false, {}, [], Symbol('1')];

      for (const val of nonNumbers) {
        assertValidationError(buildJsonbFieldWhere('fields', 'status', val), {
          field: 'paramIndex',
          reason: 'invalid_type',
        });
      }
    });
  });

  describe('Requirement 2 & 5: SQL injection defense and parameter substitution invariant', () => {
    it('rejects malicious injection attempts in fieldKey and never leaks dangerous tokens into SQL', () => {
      const injectionPayloads = [
        "field' OR '1'='1",
        'field"; DROP TABLE entity_records; --',
        "status') UNION SELECT * FROM secrets--",
        "key'/*comment*/",
        'a\0b',
        'key;DELETE FROM users;',
      ];

      for (const payload of injectionPayloads) {
        const res = buildJsonbFieldWhere('fields', payload, 1);
        assertValidationError(res, {
          field: 'fieldKey',
          reason: 'invalid_key',
        });
      }
    });

    it('guarantees valid fieldKey is NEVER inlined into SQL text under any circumstance', () => {
      const testKeys = ['contract_id', 'amount_minor', 'customer_ref_number'];

      for (let i = 0; i < testKeys.length; i++) {
        const key = testKeys[i];
        const res = buildJsonbFieldWhere('fields', key, i + 1);
        const val = assertOk(res, {
          sql: `"fields" ->> $${i + 1}`,
          nextParamIndex: i + 2,
        });

        expect(val.sql).not.toContain(key);
        expect(val.sql).toContain(`$${i + 1}`);
      }
    });
  });

  describe('Validation priority and execution order', () => {
    it('prioritizes column error over fieldKey and paramIndex errors', () => {
      const res = buildJsonbFieldWhere(null, 'INVALID_KEY', -1);
      assertValidationError(res, {
        field: 'identifier',
        reason: 'invalid_type',
      });
    });

    it('prioritizes fieldKey error over paramIndex error when column is valid', () => {
      const res = buildJsonbFieldWhere('fields', 'INVALID_KEY', -1);
      assertValidationError(res, {
        field: 'fieldKey',
        reason: 'invalid_key',
      });
    });

    it('returns paramIndex error when column and fieldKey are valid', () => {
      const res = buildJsonbFieldWhere('fields', 'valid_key', -1);
      assertValidationError(res, {
        field: 'paramIndex',
        reason: 'invalid_type',
      });
    });
  });

  describe('Immutability, freezing and prototype safety', () => {
    it('freezes the return object deeply and prevents modifications', () => {
      const res = buildJsonbFieldWhere('fields', 'status', 1);
      expect(isOk(res)).toBe(true);
      if (isOk(res)) {
        expect(Object.isFrozen(res.value)).toBe(true);
        expect(() => {
          (res.value as { sql: string }).sql = 'tampered';
        }).toThrow();
        expect(() => {
          (res.value as { nextParamIndex: number }).nextParamIndex = 999;
        }).toThrow();
      }
    });

    it('handles prototype-less objects safely without exceptions', () => {
      const protoFreeObj = Object.create(null);
      protoFreeObj.foo = 'bar';

      expect(() => buildJsonbFieldWhere(protoFreeObj, 'key', 1)).not.toThrow();
      assertValidationError(buildJsonbFieldWhere(protoFreeObj, 'key', 1), {
        field: 'identifier',
        reason: 'invalid_type',
      });
    });
  });
});
