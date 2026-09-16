import { describe, it, expect } from 'vitest';
import {
  buildSchemaFromFieldRows,
  buildEntitySchema,
  ValidationError,
  type EntitySchema,
  type CoreFieldType,
  type Result,
} from '../src/index';

function assertSuccess(res: Result<EntitySchema, ValidationError>): EntitySchema {
  if (!res.ok) {
    throw new Error(`Expected Ok, got Err: ${JSON.stringify(res.error.details)}`);
  }
  return res.value;
}

function assertError(
  res: Result<EntitySchema, ValidationError>,
  expectedDetails: { field: string; reason: string }
): void {
  if (res.ok) {
    throw new Error(`Expected Err, got Ok: ${JSON.stringify(res.value)}`);
  }
  expect(res.error).toBeInstanceOf(ValidationError);
  expect(res.error.details).toEqual(expectedDetails);
}

describe('buildSchemaFromFieldRows (FND-CORE-59)', () => {
  const sampleSystemField1 = {
    key: 'title',
    type: 'text' as const,
    label: 'Title',
    required: true,
  };

  const sampleSystemField2 = {
    key: 'status',
    type: 'text' as const,
    label: 'Status',
    required: false,
    defaultValue: 'draft',
  };

  const sampleRowA = {
    key: 'approval_notes',
    field_type: 'text',
    is_required: false,
  };

  const sampleRowB = {
    key: 'billing_code',
    field_type: 'text',
    is_required: true,
  };

  describe('Surface and basic function properties', () => {
    it('is exported as a function', () => {
      expect(typeof buildSchemaFromFieldRows).toBe('function');
    });

    it('returns a Result object with boolean ok', () => {
      const res = buildSchemaFromFieldRows('order', [sampleSystemField1], [sampleRowA]);
      expect(typeof res.ok).toBe('boolean');
    });
  });

  describe('Requirement 1 & 2: rows validation (untrusted input)', () => {
    describe('Non-array rows input rejects with rows/invalid_type', () => {
      const nonArrays: unknown[] = [
        null,
        undefined,
        123,
        0,
        -1,
        NaN,
        Infinity,
        -Infinity,
        '',
        'rows',
        '[{}]',
        true,
        false,
        {},
        { key: 'approval_notes', field_type: 'text', is_required: false },
        Symbol('rows'),
        () => [],
      ];

      for (const invalid of nonArrays) {
        it(`rejects non-array rows: ${String(invalid)}`, () => {
          const res = buildSchemaFromFieldRows('order', [sampleSystemField1], invalid);
          assertError(res, { field: 'rows', reason: 'invalid_type' });
        });
      }
    });

    describe('Non-object elements or missing mandatory properties reject with rows/invalid_row', () => {
      const nonObjectElements: unknown[] = [
        null,
        undefined,
        123,
        0,
        'string-element',
        '',
        true,
        false,
        [],
        [sampleRowA],
        Symbol('row'),
        () => ({ key: 'a', field_type: 'text', is_required: false }),
      ];

      for (const badElem of nonObjectElements) {
        it(`rejects row element: ${String(badElem)}`, () => {
          const res = buildSchemaFromFieldRows('order', [sampleSystemField1], [badElem]);
          assertError(res, { field: 'rows', reason: 'invalid_row' });
        });

        it(`rejects row element when preceded by valid row: ${String(badElem)}`, () => {
          const res = buildSchemaFromFieldRows('order', [sampleSystemField1], [sampleRowA, badElem]);
          assertError(res, { field: 'rows', reason: 'invalid_row' });
        });
      }

      it('rejects empty object row {}', () => {
        const res = buildSchemaFromFieldRows('order', [sampleSystemField1], [{}]);
        assertError(res, { field: 'rows', reason: 'invalid_row' });
      });

      it('rejects row missing key property', () => {
        const res = buildSchemaFromFieldRows('order', [sampleSystemField1], [
          { field_type: 'text', is_required: false },
        ]);
        assertError(res, { field: 'rows', reason: 'invalid_row' });
      });

      it('rejects row missing field_type property', () => {
        const res = buildSchemaFromFieldRows('order', [sampleSystemField1], [
          { key: 'notes', is_required: false },
        ]);
        assertError(res, { field: 'rows', reason: 'invalid_row' });
      });

      it('rejects row missing is_required property', () => {
        const res = buildSchemaFromFieldRows('order', [sampleSystemField1], [
          { key: 'notes', field_type: 'text' },
        ]);
        assertError(res, { field: 'rows', reason: 'invalid_row' });
      });

      it('rejects row with undefined key as missing property', () => {
        const res = buildSchemaFromFieldRows('order', [sampleSystemField1], [
          { key: undefined, field_type: 'text', is_required: false },
        ]);
        assertError(res, { field: 'rows', reason: 'invalid_row' });
      });

      it('rejects row with undefined field_type as missing property', () => {
        const res = buildSchemaFromFieldRows('order', [sampleSystemField1], [
          { key: 'notes', field_type: undefined, is_required: false },
        ]);
        assertError(res, { field: 'rows', reason: 'invalid_row' });
      });

      it('rejects row with undefined is_required as missing property', () => {
        const res = buildSchemaFromFieldRows('order', [sampleSystemField1], [
          { key: 'notes', field_type: 'text', is_required: undefined },
        ]);
        assertError(res, { field: 'rows', reason: 'invalid_row' });
      });
    });

    describe('Key format validation rejects with key/invalid_key', () => {
      const invalidKeys: unknown[] = [
        '',
        '1field',
        '0custom',
        '9test',
        '_field',
        '_custom',
        'Field',
        'Contract',
        'ContractNumber',
        'fieldA',
        'camelCase',
        'field-name',
        'field name',
        'field.name',
        'field$name',
        'field@name',
        'field!name',
        ' поле',
        'поле',
        'a' + '0'.repeat(63), // 64 chars (exceeds 63 limit)
        'a' + 'x'.repeat(99), // 100 chars
        123,
        true,
        false,
        {},
        [],
      ];

      for (const badKey of invalidKeys) {
        it(`rejects key of invalid format: ${JSON.stringify(badKey)}`, () => {
          const res = buildSchemaFromFieldRows('order', [sampleSystemField1], [
            { key: badKey, field_type: 'text', is_required: false },
          ]);
          assertError(res, { field: 'key', reason: 'invalid_key' });
        });
      }

      it('accepts key of maximum length (63 characters)', () => {
        const key63 = 'a' + '0'.repeat(62);
        const res = buildSchemaFromFieldRows('order', [sampleSystemField1], [
          { key: key63, field_type: 'text', is_required: false },
        ]);
        const schema = assertSuccess(res);
        const customField = schema.fields.find((f) => f.key === key63);
        if (!customField) {
          throw new Error('Expected custom field with 63-char key');
        }
        expect(customField.key).toBe(key63);
      });

      it('accepts single letter keys', () => {
        const res = buildSchemaFromFieldRows('order', [sampleSystemField1], [
          { key: 'a', field_type: 'text', is_required: false },
          { key: 'z', field_type: 'text', is_required: false },
        ]);
        const schema = assertSuccess(res);
        const keys = schema.fields.filter((f) => !f.system).map((f) => f.key);
        expect(keys).toEqual(['a', 'z']);
      });
    });

    describe('Field type validation rejects with field_type/invalid_field_type', () => {
      const validTypes: CoreFieldType[] = [
        'text',
        'integer',
        'boolean',
        'date',
        'datetime',
        'money',
        'json',
      ];

      for (const validType of validTypes) {
        it(`accepts valid field_type: ${validType}`, () => {
          const res = buildSchemaFromFieldRows('order', [sampleSystemField1], [
            { key: `custom_${validType}`, field_type: validType, is_required: false },
          ]);
          const schema = assertSuccess(res);
          const field = schema.fields.find((f) => f.key === `custom_${validType}`);
          if (!field) {
            throw new Error(`Expected custom field for type ${validType}`);
          }
          expect(field.definition.type).toBe(validType);
        });
      }

      const invalidTypes: unknown[] = [
        'string',
        'number',
        'float',
        'decimal',
        'bigint',
        'array',
        'object',
        'custom',
        'TEXT',
        'Integer',
        'Boolean',
        'MONEY',
        'Date',
        'Datetime',
        'JSON',
        '',
        ' ',
        null,
        123,
        true,
        false,
        {},
        [],
      ];

      for (const badType of invalidTypes) {
        it(`rejects invalid field_type: ${JSON.stringify(badType)}`, () => {
          const res = buildSchemaFromFieldRows('order', [sampleSystemField1], [
            { key: 'custom_f', field_type: badType, is_required: false },
          ]);
          assertError(res, { field: 'field_type', reason: 'invalid_field_type' });
        });
      }
    });

    describe('is_required validation rejects with is_required/invalid_type', () => {
      it('accepts is_required: true', () => {
        const res = buildSchemaFromFieldRows('order', [sampleSystemField1], [
          { key: 'req_field', field_type: 'text', is_required: true },
        ]);
        const schema = assertSuccess(res);
        const field = schema.fields.find((f) => f.key === 'req_field');
        if (!field) {
          throw new Error('Expected custom field req_field');
        }
        expect(field.definition.required).toBe(true);
      });

      it('accepts is_required: false', () => {
        const res = buildSchemaFromFieldRows('order', [sampleSystemField1], [
          { key: 'opt_field', field_type: 'text', is_required: false },
        ]);
        const schema = assertSuccess(res);
        const field = schema.fields.find((f) => f.key === 'opt_field');
        if (!field) {
          throw new Error('Expected custom field opt_field');
        }
        expect(field.definition.required).toBe(false);
      });

      const nonBooleans: unknown[] = [
        'true',
        'false',
        '1',
        '0',
        1,
        0,
        -1,
        null,
        {},
        [],
        () => true,
      ];

      for (const badReq of nonBooleans) {
        it(`rejects non-boolean is_required: ${JSON.stringify(badReq)}`, () => {
          const res = buildSchemaFromFieldRows('order', [sampleSystemField1], [
            { key: 'custom_f', field_type: 'text', is_required: badReq },
          ]);
          assertError(res, { field: 'is_required', reason: 'invalid_type' });
        });
      }
    });

    describe('Duplicate keys within rows reject with rows/duplicate_key', () => {
      it('rejects adjacent duplicate keys in rows', () => {
        const res = buildSchemaFromFieldRows('order', [sampleSystemField1], [
          { key: 'notes', field_type: 'text', is_required: false },
          { key: 'notes', field_type: 'text', is_required: true },
        ]);
        assertError(res, { field: 'rows', reason: 'duplicate_key' });
      });

      it('rejects non-adjacent duplicate keys in rows', () => {
        const res = buildSchemaFromFieldRows('order', [sampleSystemField1], [
          { key: 'notes', field_type: 'text', is_required: false },
          { key: 'other', field_type: 'integer', is_required: false },
          { key: 'notes', field_type: 'boolean', is_required: true },
        ]);
        assertError(res, { field: 'rows', reason: 'duplicate_key' });
      });

      it('rejects duplicate keys even when rows have different types and required flags', () => {
        const res = buildSchemaFromFieldRows('order', [sampleSystemField1], [
          { key: 'dup_key', field_type: 'date', is_required: true },
          { key: 'dup_key', field_type: 'money', is_required: false },
        ]);
        assertError(res, { field: 'rows', reason: 'duplicate_key' });
      });
    });

    describe('Shadows system field rejects with customFields/shadows_system_field', () => {
      it('rejects row key matching an existing system field key', () => {
        const res = buildSchemaFromFieldRows('order', [sampleSystemField1, sampleSystemField2], [
          { key: sampleSystemField1.key, field_type: 'text', is_required: false },
        ]);
        assertError(res, { field: 'customFields', reason: 'shadows_system_field' });
      });

      it('rejects row key matching second system field key', () => {
        const res = buildSchemaFromFieldRows('order', [sampleSystemField1, sampleSystemField2], [
          { key: sampleSystemField2.key, field_type: 'text', is_required: true },
        ]);
        assertError(res, { field: 'customFields', reason: 'shadows_system_field' });
      });
    });
  });

  describe('Requirement 3: Delegation to buildEntitySchema for entity and systemFields', () => {
    describe('Invalid entity returns buildEntitySchema error as-is', () => {
      const invalidEntities: unknown[] = [
        null,
        undefined,
        123,
        0,
        -1,
        true,
        false,
        {},
        [],
        '',
        '   ',
        '\t\n',
      ];

      for (const badEntity of invalidEntities) {
        it(`delegates invalid entity error for: ${JSON.stringify(badEntity)}`, () => {
          const directRes = buildEntitySchema(badEntity, [sampleSystemField1], []);
          if (directRes.ok) throw new Error('Expected buildEntitySchema to fail for invalid entity');

          const res = buildSchemaFromFieldRows(badEntity, [sampleSystemField1], [sampleRowA]);
          assertError(res, directRes.error.details as { field: string; reason: string });
        });
      }
    });

    describe('Invalid systemFields returns buildEntitySchema error as-is', () => {
      const nonArraySystemFields: unknown[] = [
        null,
        undefined,
        123,
        'not-array',
        true,
        false,
        {},
      ];

      for (const badSys of nonArraySystemFields) {
        it(`delegates non-array systemFields error for: ${JSON.stringify(badSys)}`, () => {
          const directRes = buildEntitySchema('order', badSys, []);
          if (directRes.ok) throw new Error('Expected buildEntitySchema to fail for non-array systemFields');

          const res = buildSchemaFromFieldRows('order', badSys, [sampleRowA]);
          assertError(res, directRes.error.details as { field: string; reason: string });
        });
      }

      it('delegates malformed system field definition error as-is', () => {
        const malformedSys = [{ key: 'bad key with spaces', type: 'text', label: 'Bad' }];
        const directRes = buildEntitySchema('order', malformedSys, []);
        if (directRes.ok) throw new Error('Expected buildEntitySchema to fail for malformed system field');

        const res = buildSchemaFromFieldRows('order', malformedSys, [sampleRowA]);
        assertError(res, directRes.error.details as { field: string; reason: string });
      });

      it('delegates duplicate system field key error as-is', () => {
        const dupSys = [sampleSystemField1, sampleSystemField1];
        const directRes = buildEntitySchema('order', dupSys, []);
        if (directRes.ok) throw new Error('Expected buildEntitySchema to fail for duplicate system field');

        const res = buildSchemaFromFieldRows('order', dupSys, [sampleRowA]);
        assertError(res, directRes.error.details as { field: string; reason: string });
      });

      it('delegates empty systemFields error as-is without replacement', () => {
        const directRes = buildEntitySchema('order', [], []);
        if (directRes.ok) throw new Error('Expected buildEntitySchema to fail for empty systemFields');

        const res = buildSchemaFromFieldRows('order', [], [sampleRowA]);
        assertError(res, directRes.error.details as { field: string; reason: string });
        expect(res.error?.details).toEqual({ field: 'systemFields', reason: 'empty' });
        expect(res.error?.details.field).toBe(directRes.error.details.field);
        expect(res.error?.details.reason).toBe(directRes.error.details.reason);
      });
    });
  });

  describe('Requirement 5: Ordering and assembly of schema fields', () => {
    it('sorts custom fields by key in ascending code-point order regardless of row input order', () => {
      const unsortedRows = [
        { key: 'zeta', field_type: 'text', is_required: false },
        { key: 'alpha', field_type: 'integer', is_required: true },
        { key: 'mu', field_type: 'boolean', is_required: false },
        { key: 'beta', field_type: 'date', is_required: true },
      ];

      const res = buildSchemaFromFieldRows('order', [sampleSystemField1], unsortedRows);
      const schema = assertSuccess(res);

      const customKeys = schema.fields.filter((f) => !f.system).map((f) => f.key);
      expect(customKeys).toEqual(['alpha', 'beta', 'mu', 'zeta']);
    });

    it('preserves system fields in their original order before sorted custom fields', () => {
      const sys2 = { key: 'status', type: 'text' as const, label: 'Status' };
      const sys1 = { key: 'amount', type: 'money' as const, label: 'Amount' };

      const rows = [
        { key: 'cust_z', field_type: 'text', is_required: false },
        { key: 'cust_a', field_type: 'text', is_required: true },
        { key: 'cust_m', field_type: 'text', is_required: false },
      ];

      const res = buildSchemaFromFieldRows('order', [sys2, sys1], rows);
      const schema = assertSuccess(res);

      const allKeys = schema.fields.map((f) => f.key);
      expect(allKeys).toEqual([
        'status', // system 1 (preserved)
        'amount', // system 2 (preserved)
        'cust_a', // custom 1 (sorted)
        'cust_m', // custom 2 (sorted)
        'cust_z', // custom 3 (sorted)
      ]);
    });

    it('orders custom field keys by Unicode code point rather than localeCompare', () => {
      // Code point values:
      // '0' = 48, '9' = 57, '_' = 95, 'a' = 97
      // 'f0' < 'f_a' < 'fa'
      const rows = [
        { key: 'fa', field_type: 'text', is_required: false },
        { key: 'f_a', field_type: 'text', is_required: false },
        { key: 'f0', field_type: 'text', is_required: false },
      ];

      const res = buildSchemaFromFieldRows('order', [sampleSystemField1], rows);
      const schema = assertSuccess(res);

      const customKeys = schema.fields.filter((f) => !f.system).map((f) => f.key);
      expect(customKeys).toEqual(['f0', 'f_a', 'fa']);
    });

    it('works with empty rows array, returning only system fields', () => {
      const res = buildSchemaFromFieldRows('order', [sampleSystemField1, sampleSystemField2], []);
      const schema = assertSuccess(res);

      expect(schema.fields.length).toBe(2);
      expect(schema.fields[0].key).toBe(sampleSystemField1.key);
      expect(schema.fields[0].system).toBe(true);
      expect(schema.fields[1].key).toBe(sampleSystemField2.key);
      expect(schema.fields[1].system).toBe(true);
    });

    it('rejects empty systemFields array with systemFields/empty when rows are non-empty', () => {
      const res = buildSchemaFromFieldRows('order', [], [sampleRowA, sampleRowB]);
      assertError(res, { field: 'systemFields', reason: 'empty' });
    });

    it('rejects empty systemFields array with systemFields/empty when rows are empty', () => {
      const res = buildSchemaFromFieldRows('empty_entity', [], []);
      assertError(res, { field: 'systemFields', reason: 'empty' });
    });
  });

  describe('Requirement 5 & 6: System and Custom field mapping and properties', () => {
    it('sets system: false for all custom fields derived from rows', () => {
      const res = buildSchemaFromFieldRows('order', [sampleSystemField1], [sampleRowA, sampleRowB]);
      const schema = assertSuccess(res);

      const customFields = schema.fields.filter((f) => !f.system);
      expect(customFields.length).toBe(2);
      for (const cf of customFields) {
        expect(cf.system).toBe(false);
      }
    });

    it('maps key, type, and required correctly from row to field definition', () => {
      const rowRequired = { key: 'must_have', field_type: 'integer', is_required: true };
      const rowOptional = { key: 'can_have', field_type: 'date', is_required: false };

      const res = buildSchemaFromFieldRows('order', [sampleSystemField1], [rowRequired, rowOptional]);
      const schema = assertSuccess(res);

      const reqField = schema.fields.find((f) => f.key === 'must_have');
      if (!reqField) throw new Error('Expected must_have field in schema');
      expect(reqField.key).toBe('must_have');
      expect(reqField.definition.key).toBe('must_have');
      expect(reqField.definition.type).toBe('integer');
      expect(reqField.definition.required).toBe(true);

      const optField = schema.fields.find((f) => f.key === 'can_have');
      if (!optField) throw new Error('Expected can_have field in schema');
      expect(optField.key).toBe('can_have');
      expect(optField.definition.key).toBe('can_have');
      expect(optField.definition.type).toBe('date');
      expect(optField.definition.required).toBe(false);
    });
  });

  describe('Deep freeze, immutability, and safety', () => {
    it('returns a deeply frozen schema object', () => {
      const res = buildSchemaFromFieldRows('order', [sampleSystemField1], [sampleRowA]);
      const schema = assertSuccess(res);

      expect(Object.isFrozen(schema)).toBe(true);
      expect(Object.isFrozen(schema.fields)).toBe(true);

      for (const field of schema.fields) {
        expect(Object.isFrozen(field)).toBe(true);
        expect(Object.isFrozen(field.definition)).toBe(true);
      }
    });

    it('does not mutate input rows array or row objects', () => {
      const rowCopy = { key: 'custom_mut', field_type: 'text', is_required: false };
      const rowsArray = [rowCopy];
      const rowsArrayOriginalOrder = [...rowsArray];

      const res = buildSchemaFromFieldRows('order', [sampleSystemField1], rowsArray);
      assertSuccess(res);

      expect(rowsArray.length).toBe(1);
      expect(rowsArray[0]).toBe(rowsArrayOriginalOrder[0]);
      expect(rowCopy).toEqual({ key: 'custom_mut', field_type: 'text', is_required: false });
    });

    it('handles prototype-free row objects safely', () => {
      const protoFreeRow = Object.create(null);
      protoFreeRow.key = 'proto_free';
      protoFreeRow.field_type = 'text';
      protoFreeRow.is_required = false;

      const res = buildSchemaFromFieldRows('order', [sampleSystemField1], [protoFreeRow]);
      const schema = assertSuccess(res);

      const found = schema.fields.find((f) => f.key === 'proto_free');
      if (!found) throw new Error('Expected proto_free field');
      expect(found.key).toBe('proto_free');
    });

    it('is safe against prototype pollution attempts in row objects', () => {
      const maliciousRow = JSON.parse(
        '{"key":"safe_field","field_type":"text","is_required":false,"__proto__":{"polluted":"true"}}'
      );
      const res = buildSchemaFromFieldRows('order', [sampleSystemField1], [maliciousRow]);
      assertSuccess(res);

      expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    });

    it('never throws on arbitrary invalid arguments', () => {
      const strangeInputs: unknown[] = [
        null,
        undefined,
        123,
        NaN,
        true,
        Symbol('test'),
        () => {},
        { [Symbol.iterator]: function* () { yield 1; } },
      ];

      for (const arg1 of strangeInputs) {
        for (const arg2 of strangeInputs) {
          expect(() => {
            buildSchemaFromFieldRows(arg1, arg2, strangeInputs);
          }).not.toThrow();
        }
      }
    });
  });

  describe('Acceptance Criteria Corruptions (6 targeted proofs)', () => {
    it('Corruption 1: row with invalid field_type fails and is not treated as success', () => {
      const badRow = { key: 'custom_f', field_type: 'unsupported_type', is_required: false };
      const res = buildSchemaFromFieldRows('order', [sampleSystemField1], [badRow]);
      assertError(res, { field: 'field_type', reason: 'invalid_field_type' });
    });

    it('Corruption 2: duplicate key within rows fails and is not treated as success', () => {
      const duplicateRows = [
        { key: 'dup_field', field_type: 'text', is_required: false },
        { key: 'dup_field', field_type: 'text', is_required: false },
      ];
      const res = buildSchemaFromFieldRows('order', [sampleSystemField1], duplicateRows);
      assertError(res, { field: 'rows', reason: 'duplicate_key' });
    });

    it('Corruption 3: is_required accurately reaches field definition (required is not lost or made optional)', () => {
      const requiredRow = { key: 'mandatory_field', field_type: 'text', is_required: true };
      const res = buildSchemaFromFieldRows('order', [sampleSystemField1], [requiredRow]);
      const schema = assertSuccess(res);

      const field = schema.fields.find((f) => f.key === 'mandatory_field');
      if (!field) throw new Error('Expected mandatory_field to exist in schema');
      expect(field.definition.required).toBe(true);
      expect(field.definition.required).not.toBe(false);
      expect(field.definition.required).not.toBeUndefined();
    });

    it('Corruption 4: field order in schema matches specification (system preserved, custom sorted)', () => {
      const sys1 = { key: 'sys_first', type: 'text' as const, label: 'First' };
      const sys2 = { key: 'sys_second', type: 'text' as const, label: 'Second' };
      const rows = [
        { key: 'z_custom', field_type: 'text', is_required: false },
        { key: 'a_custom', field_type: 'text', is_required: false },
      ];

      const res = buildSchemaFromFieldRows('order', [sys1, sys2], rows);
      const schema = assertSuccess(res);

      const keys = schema.fields.map((f) => f.key);
      expect(keys).toEqual(['sys_first', 'sys_second', 'a_custom', 'z_custom']);
      expect(keys).not.toEqual(['sys_first', 'sys_second', 'z_custom', 'a_custom']);
    });

    it('Corruption 5: buildEntitySchema error is not replaced by custom error (e.g. rows instead of systemFields)', () => {
      // 1. Empty systemFields rejection comes from buildEntitySchema and is not replaced
      const directSys = buildEntitySchema('order', [], []);
      if (directSys.ok) throw new Error('Expected direct call to fail for empty systemFields');

      const resSys = buildSchemaFromFieldRows('order', [], [sampleRowA]);
      assertError(resSys, directSys.error.details as { field: string; reason: string });
      expect(resSys.error?.details).toEqual({ field: 'systemFields', reason: 'empty' });
      expect(resSys.error?.details.field).not.toBe('rows');
      expect(resSys.error?.details.field).not.toBe('customFields');

      // 2. Pass an entity that buildEntitySchema rejects
      const resEntity = buildSchemaFromFieldRows(12345, [sampleSystemField1], [sampleRowA]);
      const directEntity = buildEntitySchema(12345, [sampleSystemField1], []);
      if (directEntity.ok) throw new Error('Expected direct call to fail');

      assertError(resEntity, directEntity.error.details as { field: string; reason: string });
      expect(resEntity.error?.details.field).not.toBe('rows');
    });

    it('Corruption 6: every custom field from rows is present in schema (none lost)', () => {
      const rows = [
        { key: 'field_one', field_type: 'text', is_required: false },
        { key: 'field_two', field_type: 'integer', is_required: true },
        { key: 'field_three', field_type: 'boolean', is_required: false },
      ];

      const res = buildSchemaFromFieldRows('order', [sampleSystemField1], rows);
      const schema = assertSuccess(res);

      const customKeys = schema.fields.filter((f) => !f.system).map((f) => f.key);
      expect(customKeys).toHaveLength(3);
      expect(customKeys).toContain('field_one');
      expect(customKeys).toContain('field_two');
      expect(customKeys).toContain('field_three');
    });
  });
});
