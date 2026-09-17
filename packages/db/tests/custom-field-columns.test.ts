import { describe, it, expect } from 'vitest';
import { isOk, isErr, ValidationError, type Result } from '@krona/core';
import {
  buildCustomFieldColumns,
  buildSelectQuery,
  type CustomFieldColumns,
  type SelectQuerySpec,
} from '../src/index.js';
import { FIELD_KEY_REGEX, isValidFieldKey } from '../src/custom-field-columns.js';

describe('FND-DB-4 — buildCustomFieldColumns: custom fields to query builder bridge', () => {
  function getFieldAndReason(error: ValidationError): { field?: unknown; reason?: unknown } {
    const details = error.details;
    const record = error as unknown as Record<string, unknown>;
    return {
      field: details?.field ?? record.field,
      reason: details?.reason ?? record.reason,
    };
  }

  function assertOk(result: Result<CustomFieldColumns, ValidationError>): CustomFieldColumns {
    expect(isOk(result)).toBe(true);
    if (!isOk(result)) {
      throw new Error(
        `Expected Ok, got Err: ${JSON.stringify(result.error.details ?? result.error)}`,
      );
    }
    return result.value;
  }

  function assertValidationError(
    result: Result<CustomFieldColumns, ValidationError>,
    expected: { field?: string; reason: string },
  ): void {
    expect(isErr(result)).toBe(true);
    if (!isErr(result)) {
      throw new Error(
        `Expected Err(${JSON.stringify(expected)}), got Ok: ${JSON.stringify((result as { value: unknown }).value)}`,
      );
    }
    expect(result.error).toBeInstanceOf(ValidationError);
    expect(result.error.code).toBe('VALIDATION_ERROR');

    const { field, reason } = getFieldAndReason(result.error);
    if (expected.field !== undefined) {
      expect(field).toBe(expected.field);
    }
    expect(reason).toBe(expected.reason);

    // No reflected input in reason
    expect(typeof reason).toBe('string');
    expect((reason as string).includes(' ')).toBe(false);
  }

  const untypedBuild = (
    sys: unknown,
    fields: unknown,
  ): Result<CustomFieldColumns, ValidationError> =>
    (
      buildCustomFieldColumns as unknown as (
        s: unknown,
        f: unknown,
      ) => Result<CustomFieldColumns, ValidationError>
    )(sys, fields);

  describe('Requirement 1: Input array type validation and empty inputs', () => {
    it('returns invalid_type when systemColumns is not an array', () => {
      const invalidValues = [
        null,
        undefined,
        123,
        'id,name',
        true,
        false,
        {},
        { length: 0 },
        Symbol('invalid'),
        () => ['id'],
      ];

      for (const val of invalidValues) {
        assertValidationError(untypedBuild(val, ['status']), {
          field: 'systemColumns',
          reason: 'invalid_type',
        });
      }
    });

    it('returns invalid_type when fieldKeys is not an array', () => {
      const invalidValues = [
        null,
        undefined,
        123,
        'status',
        true,
        false,
        {},
        { length: 0 },
        Symbol('invalid'),
        () => ['status'],
      ];

      for (const val of invalidValues) {
        assertValidationError(untypedBuild(['id', 'tenant_id'], val), {
          field: 'fieldKeys',
          reason: 'invalid_type',
        });
      }
    });

    it('returns first error (systemColumns invalid_type) when both inputs are not arrays', () => {
      assertValidationError(untypedBuild('not_array', 'also_not_array'), {
        field: 'systemColumns',
        reason: 'invalid_type',
      });
      assertValidationError(untypedBuild(null, null), {
        field: 'systemColumns',
        reason: 'invalid_type',
      });
    });

    it('allows empty fieldKeys array, resulting in empty mapping and allowedColumns matching systemColumns', () => {
      const res = assertOk(buildCustomFieldColumns(['id', 'name'], []));
      expect(res.mapping).toEqual([]);
      expect(res.allowedColumns).toEqual(['id', 'name']);
    });

    it('allows empty systemColumns with empty fieldKeys', () => {
      const res = assertOk(buildCustomFieldColumns([], []));
      expect(res.mapping).toEqual([]);
      expect(res.allowedColumns).toEqual([]);
    });

    it('allows empty systemColumns with non-empty fieldKeys', () => {
      const res = assertOk(buildCustomFieldColumns([], ['contract_number']));
      expect(res.mapping).toEqual([{ key: 'contract_number', column: 'cf_contract_number' }]);
      expect(res.allowedColumns).toEqual(['cf_contract_number']);
    });
  });

  describe('Requirement 2: Field key syntax validation (^[a-z][a-z0-9_]{0,59}$)', () => {
    it('accepts valid single lowercase character keys', () => {
      const res = assertOk(buildCustomFieldColumns(['id'], ['a', 'z']));
      expect(res.mapping).toEqual([
        { key: 'a', column: 'cf_a' },
        { key: 'z', column: 'cf_z' },
      ]);
    });

    it('accepts valid snake_case keys with digits and underscores', () => {
      const res = assertOk(
        buildCustomFieldColumns(['id'], ['contract_number', 'ext_ref_1', 'lead_source']),
      );
      expect(res.mapping).toEqual([
        { key: 'contract_number', column: 'cf_contract_number' },
        { key: 'ext_ref_1', column: 'cf_ext_ref_1' },
        { key: 'lead_source', column: 'cf_lead_source' },
      ]);
    });

    it('accepts key at exact maximum length of 60 characters', () => {
      const maxKey = 'a' + 'x'.repeat(59); // 1 + 59 = 60 chars
      expect(maxKey.length).toBe(60);
      const res = assertOk(buildCustomFieldColumns(['id'], [maxKey]));
      expect(res.mapping).toEqual([{ key: maxKey, column: `cf_${maxKey}` }]);
      expect(res.mapping[0].column.length).toBe(63); // cf_ + 60 = 63 chars (PostgreSQL limit)
    });

    it('rejects keys longer than 60 characters with invalid_key', () => {
      const tooLongKey = 'a' + 'x'.repeat(60); // 61 chars
      expect(tooLongKey.length).toBe(61);
      assertValidationError(buildCustomFieldColumns(['id'], [tooLongKey]), {
        field: 'fieldKeys',
        reason: 'invalid_key',
      });
    });

    it('rejects empty string key with invalid_key', () => {
      assertValidationError(buildCustomFieldColumns(['id'], ['']), {
        field: 'fieldKeys',
        reason: 'invalid_key',
      });
    });

    it('rejects key starting with a digit with invalid_key', () => {
      assertValidationError(buildCustomFieldColumns(['id'], ['1field']), {
        field: 'fieldKeys',
        reason: 'invalid_key',
      });
      assertValidationError(buildCustomFieldColumns(['id'], ['0_amount']), {
        field: 'fieldKeys',
        reason: 'invalid_key',
      });
    });

    it('rejects key starting with an underscore with invalid_key', () => {
      assertValidationError(buildCustomFieldColumns(['id'], ['_private']), {
        field: 'fieldKeys',
        reason: 'invalid_key',
      });
      assertValidationError(buildCustomFieldColumns(['id'], ['__v']), {
        field: 'fieldKeys',
        reason: 'invalid_key',
      });
    });

    it('rejects keys containing uppercase characters with invalid_key', () => {
      assertValidationError(buildCustomFieldColumns(['id'], ['ContractId']), {
        field: 'fieldKeys',
        reason: 'invalid_key',
      });
      assertValidationError(buildCustomFieldColumns(['id'], ['contract_Id']), {
        field: 'fieldKeys',
        reason: 'invalid_key',
      });
      assertValidationError(buildCustomFieldColumns(['id'], ['ABC']), {
        field: 'fieldKeys',
        reason: 'invalid_key',
      });
    });

    it('rejects keys containing hyphens or special symbols with invalid_key', () => {
      assertValidationError(buildCustomFieldColumns(['id'], ['contract-number']), {
        field: 'fieldKeys',
        reason: 'invalid_key',
      });
      assertValidationError(buildCustomFieldColumns(['id'], ['field.name']), {
        field: 'fieldKeys',
        reason: 'invalid_key',
      });
      assertValidationError(buildCustomFieldColumns(['id'], ['field$name']), {
        field: 'fieldKeys',
        reason: 'invalid_key',
      });
      assertValidationError(buildCustomFieldColumns(['id'], ['field name']), {
        field: 'fieldKeys',
        reason: 'invalid_key',
      });
      assertValidationError(buildCustomFieldColumns(['id'], ['поле']), {
        field: 'fieldKeys',
        reason: 'invalid_key',
      });
    });

    it('rejects non-string element in fieldKeys with invalid_key', () => {
      assertValidationError(untypedBuild(['id'], [123]), {
        field: 'fieldKeys',
        reason: 'invalid_key',
      });
      assertValidationError(untypedBuild(['id'], [null]), {
        field: 'fieldKeys',
        reason: 'invalid_key',
      });
      assertValidationError(untypedBuild(['id'], [{}]), {
        field: 'fieldKeys',
        reason: 'invalid_key',
      });
    });
  });

  describe('Requirement 3 & 4: System column validation via quoteIdentifier and unquoted mapping', () => {
    it('returns quoteIdentifier error as-is when systemColumns contains non-string', () => {
      assertValidationError(untypedBuild([123], ['status']), {
        field: 'identifier',
        reason: 'invalid_type',
      });
      assertValidationError(untypedBuild([null], ['status']), {
        field: 'identifier',
        reason: 'invalid_type',
      });
    });

    it('returns quoteIdentifier error as-is when systemColumns contains empty string', () => {
      assertValidationError(buildCustomFieldColumns([''], ['status']), {
        field: 'identifier',
        reason: 'empty',
      });
      assertValidationError(buildCustomFieldColumns(['   '], ['status']), {
        field: 'identifier',
        reason: 'empty',
      });
    });

    it('returns quoteIdentifier error as-is when systemColumns contains invalid chars or null bytes', () => {
      assertValidationError(buildCustomFieldColumns(['col\0name'], ['status']), {
        field: 'identifier',
        reason: 'invalid_char',
      });
      assertValidationError(buildCustomFieldColumns(['col\nname'], ['status']), {
        field: 'identifier',
        reason: 'invalid_char',
      });
    });

    it('returns quoteIdentifier error as-is when systemColumn exceeds 63 bytes', () => {
      assertValidationError(buildCustomFieldColumns(['a'.repeat(64)], ['status']), {
        field: 'identifier',
        reason: 'too_long',
      });
    });

    it('puts unquoted column names in mapping and allowedColumns', () => {
      const res = assertOk(buildCustomFieldColumns(['id', 'tenant_id'], ['notes']));
      expect(res.mapping[0].column).toBe('cf_notes');
      expect(res.mapping[0].column.startsWith('"')).toBe(false);
      expect(res.allowedColumns).toContain('cf_notes');
      expect(res.allowedColumns.every((col) => !col.startsWith('"'))).toBe(true);
    });
  });

  describe('Requirement 5: Collisions and duplicates', () => {
    it('rejects when a system column collides with a generated cf_<key> column', () => {
      assertValidationError(
        buildCustomFieldColumns(['id', 'cf_contract_number'], ['contract_number']),
        {
          field: 'fieldKeys',
          reason: 'column_conflict',
        },
      );
    });

    it('rejects column conflict even if custom field is not the first element', () => {
      assertValidationError(
        buildCustomFieldColumns(
          ['id', 'tenant_id', 'cf_status', 'created_at'],
          ['priority', 'status'],
        ),
        {
          field: 'fieldKeys',
          reason: 'column_conflict',
        },
      );
    });

    it('rejects duplicate keys in fieldKeys with duplicate_key', () => {
      assertValidationError(buildCustomFieldColumns(['id'], ['status', 'priority', 'status']), {
        field: 'fieldKeys',
        reason: 'duplicate_key',
      });
      assertValidationError(buildCustomFieldColumns(['id'], ['note', 'note']), {
        field: 'fieldKeys',
        reason: 'duplicate_key',
      });
    });

    it('rejects duplicate columns in systemColumns with duplicate_column', () => {
      assertValidationError(buildCustomFieldColumns(['id', 'name', 'id'], ['status']), {
        field: 'systemColumns',
        reason: 'duplicate_column',
      });
      assertValidationError(buildCustomFieldColumns(['col_a', 'col_a'], []), {
        field: 'systemColumns',
        reason: 'duplicate_column',
      });
    });
  });

  describe('Requirement 6: Deterministic sorting (< / >) and preservation of system column order', () => {
    it('preserves the exact original order of systemColumns in allowedColumns', () => {
      const sys = ['tenant_id', 'id', 'updated_at', 'created_at'];
      const res = assertOk(buildCustomFieldColumns(sys, []));
      expect(res.allowedColumns).toEqual(sys);
    });

    it('sorts mapping and custom columns in allowedColumns by key ascending using </>, not localeCompare', () => {
      const keys = ['delta', 'alpha', 'charlie', 'bravo'];
      const res = assertOk(buildCustomFieldColumns(['id'], keys));

      // Mapping order
      expect(res.mapping.map((m) => m.key)).toEqual(['alpha', 'bravo', 'charlie', 'delta']);
      expect(res.mapping.map((m) => m.column)).toEqual([
        'cf_alpha',
        'cf_bravo',
        'cf_charlie',
        'cf_delta',
      ]);

      // allowedColumns = systemColumns (original order) + custom columns (sorted)
      expect(res.allowedColumns).toEqual(['id', 'cf_alpha', 'cf_bravo', 'cf_charlie', 'cf_delta']);
    });

    it('sorts keys with numbers and underscores reproducibly by ASCII code points', () => {
      // ASCII order:
      // '1' (49) < '_' (95) < 'a' (97)
      // 'a' < 'a1' < 'a_1' < 'aa' < 'b'
      const keys = ['b', 'aa', 'a_1', 'a1', 'a'];
      const res = assertOk(buildCustomFieldColumns(['id'], keys));

      const sortedKeys = res.mapping.map((m) => m.key);
      expect(sortedKeys).toEqual(['a', 'a1', 'a_1', 'aa', 'b']);
      expect(res.allowedColumns).toEqual(['id', 'cf_a', 'cf_a1', 'cf_a_1', 'cf_aa', 'cf_b']);
    });
  });

  describe('Requirement 7: Immutability, freezing, and prototype safety', () => {
    it('deeply freezes the result structure (result object, mapping array, mapping elements, allowedColumns array)', () => {
      const res = assertOk(buildCustomFieldColumns(['id', 'tenant_id'], ['status', 'priority']));

      expect(Object.isFrozen(res)).toBe(true);
      expect(Object.isFrozen(res.mapping)).toBe(true);
      expect(Object.isFrozen(res.allowedColumns)).toBe(true);

      for (const item of res.mapping) {
        expect(Object.isFrozen(item)).toBe(true);
      }
    });

    it('does not mutate input arrays during execution', () => {
      const sys = ['tenant_id', 'id', 'name'];
      const fields = ['gamma', 'beta', 'alpha'];

      const sysCopy = [...sys];
      const fieldsCopy = [...fields];

      buildCustomFieldColumns(sys, fields);

      expect(sys).toEqual(sysCopy);
      expect(fields).toEqual(fieldsCopy);
    });

    it('is immune to subsequent mutations of input arrays', () => {
      const sys = ['id'];
      const fields = ['custom_one'];

      const res = assertOk(buildCustomFieldColumns(sys, fields));

      sys.push('extra_sys');
      fields.push('extra_field');

      expect(res.allowedColumns).toEqual(['id', 'cf_custom_one']);
      expect(res.mapping).toEqual([{ key: 'custom_one', column: 'cf_custom_one' }]);
    });

    it('handles prototype-less objects safely', () => {
      const sys = Object.assign(Object.create(null), ['id']);
      sys.length = 1;
      sys[0] = 'id';

      // Ensure no crash or pollution
      expect(() => untypedBuild(sys, ['key1'])).not.toThrow();
    });
  });

  describe('Requirement 8: Result pattern, no throw, and clean error format', () => {
    it('never throws an unhandled exception for any invalid or unexpected input', () => {
      const badInputs = [
        [null, null],
        [undefined, undefined],
        [{}, {}],
        [['id'], [{} as string]],
        [['id'], [undefined as unknown as string]],
        [[1 as unknown as string], ['key']],
        ['string', ['key']],
        [['id'], 'string'],
      ];

      for (const [sys, fields] of badInputs) {
        expect(() => untypedBuild(sys, fields)).not.toThrow();
        const res = untypedBuild(sys, fields);
        expect(isErr(res)).toBe(true);
      }
    });

    it('ensures ValidationError details contain only field and reason without reflected user input', () => {
      const res = buildCustomFieldColumns(['id', 'cf_secret_password'], ['secret_password']);
      expect(isErr(res)).toBe(true);
      if (isErr(res)) {
        const details = res.error.details as Record<string, unknown>;
        expect(details).toBeDefined();
        expect(details.reason).toBe('column_conflict');
        expect(details.field).toBe('fieldKeys');
        // No leaking of the secret string into reason
        expect(String(details.reason)).not.toContain('secret_password');
      }
    });
  });

  describe('End-to-end integration with buildSelectQuery', () => {
    it('allows query building with custom field columns in allowedColumns', () => {
      const customRes = assertOk(
        buildCustomFieldColumns(['id', 'tenant_id', 'title'], ['priority', 'due_date']),
      );

      const querySpec: SelectQuerySpec = {
        table: 'tasks',
        columns: ['id', 'title', 'cf_priority', 'cf_due_date'],
        allowedColumns: customRes.allowedColumns,
      };

      const selectResult = buildSelectQuery(querySpec);
      expect(isOk(selectResult)).toBe(true);
      if (isOk(selectResult)) {
        expect(selectResult.value).toBe(
          'SELECT "id", "title", "cf_priority", "cf_due_date" FROM "tasks"',
        );
      }
    });

    it('rejects query building when attempting to select a raw field key without cf_ prefix', () => {
      const customRes = assertOk(buildCustomFieldColumns(['id', 'tenant_id'], ['priority']));

      const querySpec: SelectQuerySpec = {
        table: 'tasks',
        columns: ['id', 'priority'], // 'priority' is NOT in allowedColumns ('cf_priority' is)
        allowedColumns: customRes.allowedColumns,
      };

      const selectResult = buildSelectQuery(querySpec);
      expect(isErr(selectResult)).toBe(true);
    });

    it('rejects query building when selecting unlisted arbitrary columns', () => {
      const customRes = assertOk(buildCustomFieldColumns(['id', 'title'], ['custom_a']));

      const querySpec: SelectQuerySpec = {
        table: 'tasks',
        columns: ['id', 'cf_unlisted'],
        allowedColumns: customRes.allowedColumns,
      };

      const selectResult = buildSelectQuery(querySpec);
      expect(isErr(selectResult)).toBe(true);
    });
  });

  describe('Public exports: FIELD_KEY_REGEX and isValidFieldKey (FND-DB-23 requirement)', () => {
    it('FIELD_KEY_REGEX is a RegExp matching valid lowercase snake_case keys up to 60 chars', () => {
      expect(FIELD_KEY_REGEX).toBeInstanceOf(RegExp);
      expect(FIELD_KEY_REGEX.test('status')).toBe(true);
      expect(FIELD_KEY_REGEX.test('contract_number')).toBe(true);
      expect(FIELD_KEY_REGEX.test('ext_ref_1')).toBe(true);
      expect(FIELD_KEY_REGEX.test('a')).toBe(true);
      expect(FIELD_KEY_REGEX.test('z')).toBe(true);
      expect(FIELD_KEY_REGEX.test('a' + 'x'.repeat(59))).toBe(true);

      // Rejections
      expect(FIELD_KEY_REGEX.test('')).toBe(false);
      expect(FIELD_KEY_REGEX.test('Status')).toBe(false);
      expect(FIELD_KEY_REGEX.test('A')).toBe(false);
      expect(FIELD_KEY_REGEX.test('1key')).toBe(false);
      expect(FIELD_KEY_REGEX.test('_key')).toBe(false);
      expect(FIELD_KEY_REGEX.test('key-name')).toBe(false);
      expect(FIELD_KEY_REGEX.test('key.name')).toBe(false);
      expect(FIELD_KEY_REGEX.test('key name')).toBe(false);
      expect(FIELD_KEY_REGEX.test('a' + 'x'.repeat(60))).toBe(false);
    });

    it('isValidFieldKey correctly validates string keys and rejects uppercase / invalid inputs', () => {
      expect(isValidFieldKey('status')).toBe(true);
      expect(isValidFieldKey('lead_source')).toBe(true);
      expect(isValidFieldKey('field_123')).toBe(true);
      expect(isValidFieldKey('x')).toBe(true);
      expect(isValidFieldKey('a' + 'b'.repeat(59))).toBe(true);

      // Must reject keys with uppercase (mutation check: isValidFieldKey начал принимать ключ с заглавной буквы)
      expect(isValidFieldKey('Status')).toBe(false);
      expect(isValidFieldKey('Title')).toBe(false);
      expect(isValidFieldKey('fieldKey')).toBe(false);
      expect(isValidFieldKey('UPPER')).toBe(false);

      // Must reject empty and malformed keys
      expect(isValidFieldKey('')).toBe(false);
      expect(isValidFieldKey('1st_place')).toBe(false);
      expect(isValidFieldKey('_private')).toBe(false);
      expect(isValidFieldKey('kebab-case')).toBe(false);
      expect(isValidFieldKey('dot.case')).toBe(false);
      expect(isValidFieldKey('space key')).toBe(false);
      expect(isValidFieldKey('a' + 'b'.repeat(60))).toBe(false);

      // Must reject non-string values
      expect(isValidFieldKey(null)).toBe(false);
      expect(isValidFieldKey(undefined)).toBe(false);
      expect(isValidFieldKey(123)).toBe(false);
      expect(isValidFieldKey(true)).toBe(false);
      expect(isValidFieldKey({})).toBe(false);
      expect(isValidFieldKey([])).toBe(false);
      expect(isValidFieldKey(Symbol('key'))).toBe(false);
    });
  });
});
