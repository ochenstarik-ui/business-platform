import { describe, it, expect } from 'vitest';
import {
  buildEntitySchema,
  entitySchemaAllowedFields,
  isOk,
  isErr,
  ValidationError,
  type EntitySchema,
} from '../src/index';

describe('entitySchemaAllowedFields (FND-CORE-57)', () => {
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

  const sampleSystemField3 = {
    key: 'total_amount',
    type: 'money' as const,
    label: 'Total Amount',
  };

  const sampleCustomFieldA = {
    key: 'approval_notes',
    type: 'text' as const,
    label: 'Approval Notes',
  };

  const sampleCustomFieldB = {
    key: 'billing_code',
    type: 'text' as const,
    label: 'Billing Code',
  };

  const sampleCustomFieldC = {
    key: 'external_id',
    type: 'text' as const,
    label: 'External ID',
  };

  const reservedKeys = [
    'id',
    'tenant_id',
    'created_at',
    'updated_at',
    'deleted_at',
    'version',
  ] as const;

  function createValidSchema(
    entity: string,
    systemFields = [sampleSystemField1, sampleSystemField2],
    customFields = [sampleCustomFieldA, sampleCustomFieldB]
  ): EntitySchema {
    const res = buildEntitySchema(entity, systemFields, customFields);
    if (!res.ok) {
      throw new Error(`Test setup failed: ${JSON.stringify(res.error.details)}`);
    }
    return res.value;
  }

  describe('Requirement 1: Untrusted input validation (unknown schema)', () => {
    describe('Non-object inputs', () => {
      const nonObjects: unknown[] = [
        null,
        undefined,
        123,
        0,
        -1,
        NaN,
        Infinity,
        -Infinity,
        '',
        'order',
        '{"entity":"order","fields":[]}',
        true,
        false,
        Symbol('schema'),
        () => ({ entity: 'order', fields: [] }),
        [],
        ['order'],
        [{ entity: 'order', fields: [] }],
      ];

      for (const invalid of nonObjects) {
        it(`rejects non-object input: ${String(invalid)}`, () => {
          const res = entitySchemaAllowedFields(invalid);
          expect(isErr(res)).toBe(true);
          if (res.ok) throw new Error('Expected failure for non-object input');
          expect(res.error).toBeInstanceOf(ValidationError);
          expect(res.error.details).toEqual({
            field: 'schema',
            reason: 'invalid_type',
          });
        });
      }
    });

    describe('Invalid entity property', () => {
      const invalidEntities: unknown[] = [
        undefined,
        null,
        123,
        0,
        true,
        false,
        {},
        [],
        Symbol('entity'),
        '',
        '   ',
        '\t\n',
      ];

      for (const badEntity of invalidEntities) {
        it(`rejects schema with invalid entity: ${JSON.stringify(badEntity)}`, () => {
          const schema = { entity: badEntity, fields: [{ key: 'title' }] };
          const res = entitySchemaAllowedFields(schema);
          expect(isErr(res)).toBe(true);
          if (res.ok) throw new Error('Expected failure for invalid entity');
          expect(res.error).toBeInstanceOf(ValidationError);
          expect(res.error.details).toEqual({
            field: 'entity',
            reason: 'invalid_value',
          });
        });
      }

      it('rejects schema missing entity property entirely', () => {
        const schema = { fields: [{ key: 'title' }] };
        const res = entitySchemaAllowedFields(schema);
        expect(isErr(res)).toBe(true);
        if (res.ok) throw new Error('Expected failure for missing entity');
        expect(res.error).toBeInstanceOf(ValidationError);
        expect(res.error.details).toEqual({
          field: 'entity',
          reason: 'invalid_value',
        });
      });
    });

    describe('Invalid fields property', () => {
      const invalidFieldsProps: unknown[] = [
        undefined,
        null,
        123,
        'fields',
        true,
        false,
        {},
        { length: 1 },
        () => [],
      ];

      for (const badFields of invalidFieldsProps) {
        it(`rejects schema with invalid fields property: ${JSON.stringify(badFields)}`, () => {
          const schema = { entity: 'order', fields: badFields };
          const res = entitySchemaAllowedFields(schema);
          expect(isErr(res)).toBe(true);
          if (res.ok) throw new Error('Expected failure for invalid fields prop');
          expect(res.error).toBeInstanceOf(ValidationError);
          expect(res.error.details).toEqual({
            field: 'fields',
            reason: 'invalid_type',
          });
        });
      }

      it('rejects schema missing fields property entirely', () => {
        const schema = { entity: 'order' };
        const res = entitySchemaAllowedFields(schema);
        expect(isErr(res)).toBe(true);
        if (res.ok) throw new Error('Expected failure for missing fields');
        expect(res.error).toBeInstanceOf(ValidationError);
        expect(res.error.details).toEqual({
          field: 'fields',
          reason: 'invalid_type',
        });
      });
    });

    describe('Invalid elements within fields array', () => {
      const malformedElements: unknown[] = [
        null,
        undefined,
        123,
        'title',
        true,
        false,
        [],
        {},
        { type: 'text' },
        { label: 'Title' },
        { key: null },
        { key: undefined },
        { key: 123 },
        { key: true },
        { key: {} },
        { key: [] },
        { key: '' },
        { key: '   ' },
        { key: '\t' },
      ];

      for (const badEl of malformedElements) {
        it(`rejects field element without valid key: ${JSON.stringify(badEl)}`, () => {
          const schema = {
            entity: 'order',
            fields: [{ key: 'valid_field' }, badEl],
          };
          const res = entitySchemaAllowedFields(schema);
          expect(isErr(res)).toBe(true);
          if (res.ok) throw new Error('Expected failure for malformed field element');
          expect(res.error).toBeInstanceOf(ValidationError);
          expect(res.error.details).toEqual({
            field: 'fields',
            reason: 'invalid_definition',
          });
        });
      }
    });
  });

  describe('Requirement 2: Stable order preservation', () => {
    it('preserves the exact original order of fields without sorting', () => {
      const schema = {
        entity: 'order',
        fields: [
          { key: 'zebra' },
          { key: 'alpha' },
          { key: 'middle' },
          { key: 'beta' },
          { key: 'charlie' },
        ],
      };
      const res = entitySchemaAllowedFields(schema);
      expect(isOk(res)).toBe(true);
      if (!res.ok) throw new Error(`Unexpected failure: ${JSON.stringify(res.error.details)}`);
      expect(res.value).toEqual(['zebra', 'alpha', 'middle', 'beta', 'charlie']);
      expect(res.value).not.toEqual(['alpha', 'beta', 'charlie', 'middle', 'zebra']);
    });

    it('preserves system fields order followed by custom fields from buildEntitySchema', () => {
      const schema = createValidSchema('invoice', [
        sampleSystemField3,
        sampleSystemField1,
        sampleSystemField2,
      ], [
        sampleCustomFieldC,
        sampleCustomFieldA,
        sampleCustomFieldB,
      ]);

      const res = entitySchemaAllowedFields(schema);
      expect(isOk(res)).toBe(true);
      if (!res.ok) throw new Error(`Unexpected failure: ${JSON.stringify(res.error.details)}`);
      expect(res.value).toEqual([
        'total_amount',
        'title',
        'status',
        'approval_notes',
        'billing_code',
        'external_id',
      ]);
    });

    it('preserves reverse alphabetical order when given in schema', () => {
      const schema = {
        entity: 'test',
        fields: [
          { key: 'z' },
          { key: 'y' },
          { key: 'x' },
          { key: 'c' },
          { key: 'b' },
          { key: 'a' },
        ],
      };
      const res = entitySchemaAllowedFields(schema);
      expect(isOk(res)).toBe(true);
      if (!res.ok) throw new Error(`Unexpected failure: ${JSON.stringify(res.error.details)}`);
      expect(res.value).toEqual(['z', 'y', 'x', 'c', 'b', 'a']);
    });
  });

  describe('Requirement 3: Duplicate key rejection', () => {
    it('rejects adjacent duplicate keys with fields/duplicate_key', () => {
      const schema = {
        entity: 'order',
        fields: [
          { key: 'title' },
          { key: 'title' },
          { key: 'status' },
        ],
      };
      const res = entitySchemaAllowedFields(schema);
      expect(isErr(res)).toBe(true);
      if (res.ok) throw new Error('Expected failure for adjacent duplicates');
      expect(res.error).toBeInstanceOf(ValidationError);
      expect(res.error.details).toEqual({
        field: 'fields',
        reason: 'duplicate_key',
      });
    });

    it('rejects non-adjacent duplicate keys with fields/duplicate_key', () => {
      const schema = {
        entity: 'order',
        fields: [
          { key: 'title' },
          { key: 'status' },
          { key: 'amount' },
          { key: 'title' },
        ],
      };
      const res = entitySchemaAllowedFields(schema);
      expect(isErr(res)).toBe(true);
      if (res.ok) throw new Error('Expected failure for non-adjacent duplicates');
      expect(res.error).toBeInstanceOf(ValidationError);
      expect(res.error.details).toEqual({
        field: 'fields',
        reason: 'duplicate_key',
      });
    });

    it('rejects duplicate keys even if definition types differ', () => {
      const schema = {
        entity: 'order',
        fields: [
          { key: 'code', type: 'text' },
          { key: 'code', type: 'integer' },
        ],
      };
      const res = entitySchemaAllowedFields(schema);
      expect(isErr(res)).toBe(true);
      if (res.ok) throw new Error('Expected failure for duplicate key with different types');
      expect(res.error).toBeInstanceOf(ValidationError);
      expect(res.error.details).toEqual({
        field: 'fields',
        reason: 'duplicate_key',
      });
    });

    it('rejects duplicate reserved keys with fields/duplicate_key before or during filtering', () => {
      const schema = {
        entity: 'order',
        fields: [
          { key: 'id' },
          { key: 'name' },
          { key: 'id' },
        ],
      };
      const res = entitySchemaAllowedFields(schema);
      expect(isErr(res)).toBe(true);
      if (res.ok) throw new Error('Expected failure for duplicate reserved keys');
      expect(res.error).toBeInstanceOf(ValidationError);
      expect(res.error.details).toEqual({
        field: 'fields',
        reason: 'duplicate_key',
      });
    });
  });

  describe('Requirement 4: Service / Reserved keys exclusion', () => {
    for (const reserved of reservedKeys) {
      it(`excludes reserved key "${reserved}" from allowed fields`, () => {
        const schema = {
          entity: 'order',
          fields: [
            { key: 'title' },
            { key: reserved },
            { key: 'status' },
          ],
        };
        const res = entitySchemaAllowedFields(schema);
        expect(isOk(res)).toBe(true);
        if (!res.ok) throw new Error(`Unexpected failure: ${JSON.stringify(res.error.details)}`);
        expect(res.value).toEqual(['title', 'status']);
        expect(res.value.includes(reserved)).toBe(false);
      });
    }

    it('excludes all reserved keys when all are present in schema', () => {
      const schema = {
        entity: 'order',
        fields: [
          { key: 'id' },
          { key: 'tenant_id' },
          { key: 'order_number' },
          { key: 'created_at' },
          { key: 'customer_name' },
          { key: 'updated_at' },
          { key: 'deleted_at' },
          { key: 'version' },
          { key: 'total_minor' },
        ],
      };
      const res = entitySchemaAllowedFields(schema);
      expect(isOk(res)).toBe(true);
      if (!res.ok) throw new Error(`Unexpected failure: ${JSON.stringify(res.error.details)}`);
      expect(res.value).toEqual(['order_number', 'customer_name', 'total_minor']);
      for (const reserved of reservedKeys) {
        expect(res.value.includes(reserved)).toBe(false);
      }
    });

    it('returns empty array when schema contains exclusively reserved keys', () => {
      const schema = {
        entity: 'audit_record',
        fields: [
          { key: 'id' },
          { key: 'tenant_id' },
          { key: 'created_at' },
          { key: 'updated_at' },
          { key: 'deleted_at' },
          { key: 'version' },
        ],
      };
      const res = entitySchemaAllowedFields(schema);
      expect(isOk(res)).toBe(true);
      if (!res.ok) throw new Error(`Unexpected failure: ${JSON.stringify(res.error.details)}`);
      expect(res.value).toEqual([]);
    });

    it('does NOT exclude keys that contain reserved words as prefixes or substrings', () => {
      const allowedSubstringKeys = [
        'identity',
        'identifier',
        'subtenant_id',
        'my_tenant_id',
        'created_at_date',
        'pre_updated_at',
        'deleted_at_epoch',
        'version_number',
        'version2',
        'schema_version',
        'id_code',
      ];
      const schema = {
        entity: 'order',
        fields: allowedSubstringKeys.map((key) => ({ key })),
      };
      const res = entitySchemaAllowedFields(schema);
      expect(isOk(res)).toBe(true);
      if (!res.ok) throw new Error(`Unexpected failure: ${JSON.stringify(res.error.details)}`);
      expect(res.value).toEqual(allowedSubstringKeys);
    });
  });

  describe('Requirement 5: SQL-free result format', () => {
    it('returns pure field keys as strings without SQL identifiers or quoting', () => {
      const schema = createValidSchema('item', [sampleSystemField1], [sampleCustomFieldA]);
      const res = entitySchemaAllowedFields(schema);
      expect(isOk(res)).toBe(true);
      if (!res.ok) throw new Error(`Unexpected failure: ${JSON.stringify(res.error.details)}`);
      for (const col of res.value) {
        expect(typeof col).toBe('string');
        expect(col.includes('"')).toBe(false);
        expect(col.includes('`')).toBe(false);
        expect(col.includes(' ')).toBe(false);
        expect(col.includes('SELECT')).toBe(false);
      }
    });
  });

  describe('Requirement 6: Result immutability (Object.freeze)', () => {
    it('freezes the returned array so mutations throw in strict mode', () => {
      const schema = createValidSchema('document', [sampleSystemField1], [sampleCustomFieldA]);
      const res = entitySchemaAllowedFields(schema);
      expect(isOk(res)).toBe(true);
      if (!res.ok) throw new Error(`Unexpected failure: ${JSON.stringify(res.error.details)}`);

      expect(Object.isFrozen(res.value)).toBe(true);
      expect(() => {
        (res.value as string[]).push('evil_column');
      }).toThrow();
      expect(() => {
        (res.value as string[])[0] = 'tampered';
      }).toThrow();
    });

    it('freezes empty results as well', () => {
      const schema = {
        entity: 'empty_entity',
        fields: [],
      };
      const res = entitySchemaAllowedFields(schema);
      expect(isOk(res)).toBe(true);
      if (!res.ok) throw new Error(`Unexpected failure: ${JSON.stringify(res.error.details)}`);
      expect(Object.isFrozen(res.value)).toBe(true);
      expect(res.value).toEqual([]);
    });
  });

  describe('Prototype pollution safety', () => {
    it('works with schema and field definitions created via Object.create(null)', () => {
      const field1 = Object.create(null) as { key: string };
      field1.key = 'null_proto_title';
      const field2 = Object.create(null) as { key: string };
      field2.key = 'null_proto_notes';

      const nullProtoSchema = Object.create(null) as { entity: string; fields: unknown[] };
      nullProtoSchema.entity = 'null_proto_entity';
      nullProtoSchema.fields = [field1, field2];

      const res = entitySchemaAllowedFields(nullProtoSchema);
      expect(isOk(res)).toBe(true);
      if (!res.ok) throw new Error(`Unexpected failure: ${JSON.stringify(res.error.details)}`);
      expect(res.value).toEqual(['null_proto_title', 'null_proto_notes']);
    });

    it('ignores prototype properties and does not leak prototype values', () => {
      const prototypeWithExtra = {
        polluted_field: { key: 'polluted_in_proto' },
        entity: 'polluted_entity',
      };
      const schemaObj = Object.create(prototypeWithExtra) as {
        entity: string;
        fields: Array<{ key: string }>;
      };
      schemaObj.entity = 'real_entity';
      schemaObj.fields = [{ key: 'real_field_1' }, { key: 'real_field_2' }];

      const res = entitySchemaAllowedFields(schemaObj);
      expect(isOk(res)).toBe(true);
      if (!res.ok) throw new Error(`Unexpected failure: ${JSON.stringify(res.error.details)}`);
      expect(res.value).toEqual(['real_field_1', 'real_field_2']);
      expect(res.value.includes('polluted_in_proto')).toBe(false);
    });
  });

  describe('Determinism & Idempotence', () => {
    it('returns identical result arrays across multiple calls with same schema', () => {
      const schema = createValidSchema('contract');
      const r1 = entitySchemaAllowedFields(schema);
      const r2 = entitySchemaAllowedFields(schema);

      expect(isOk(r1)).toBe(true);
      expect(isOk(r2)).toBe(true);
      if (!r1.ok || !r2.ok) throw new Error('Both calls must succeed');
      expect(r1.value).toEqual(r2.value);
    });
  });

  describe('Acceptance Criteria: Mutation resistance proofs', () => {
    it('retains all custom fields in output (mutation: custom field lost)', () => {
      const schema = createValidSchema(
        'product',
        [sampleSystemField1],
        [sampleCustomFieldA, sampleCustomFieldB, sampleCustomFieldC]
      );
      const res = entitySchemaAllowedFields(schema);
      expect(isOk(res)).toBe(true);
      if (!res.ok) throw new Error(`Unexpected failure: ${JSON.stringify(res.error.details)}`);
      expect(res.value.includes('approval_notes')).toBe(true);
      expect(res.value.includes('billing_code')).toBe(true);
      expect(res.value.includes('external_id')).toBe(true);
      expect(res.value).toEqual([
        'title',
        'approval_notes',
        'billing_code',
        'external_id',
      ]);
    });

    it('rejects field missing key property (mutation: invalid field element passes)', () => {
      const schemaWithKeylessField = {
        entity: 'task',
        fields: [
          { key: 'valid_header' },
          { missing_key: 'foo' },
          { key: 'valid_footer' },
        ],
      };
      const res = entitySchemaAllowedFields(schemaWithKeylessField);
      expect(isErr(res)).toBe(true);
      if (res.ok) throw new Error('Expected failure for missing key property in field');
      expect(res.error).toBeInstanceOf(ValidationError);
      expect(res.error.details).toEqual({
        field: 'fields',
        reason: 'invalid_definition',
      });
    });

    it('rejects repeated key (mutation: duplicate key allowed)', () => {
      const schemaWithDuplicate = {
        entity: 'task',
        fields: [
          { key: 'dup_key' },
          { key: 'other_field' },
          { key: 'dup_key' },
        ],
      };
      const res = entitySchemaAllowedFields(schemaWithDuplicate);
      expect(isErr(res)).toBe(true);
      if (res.ok) throw new Error('Expected failure for duplicate key');
      expect(res.error).toBeInstanceOf(ValidationError);
      expect(res.error.details).toEqual({
        field: 'fields',
        reason: 'duplicate_key',
      });
    });

    it('keeps unsorted order intact (mutation: fields order sorted)', () => {
      const schemaUnsorted = {
        entity: 'report',
        fields: [
          { key: 'omega' },
          { key: 'alpha' },
          { key: 'gamma' },
        ],
      };
      const res = entitySchemaAllowedFields(schemaUnsorted);
      expect(isOk(res)).toBe(true);
      if (!res.ok) throw new Error(`Unexpected failure: ${JSON.stringify(res.error.details)}`);
      expect(res.value[0]).toBe('omega');
      expect(res.value[1]).toBe('alpha');
      expect(res.value[2]).toBe('gamma');
    });

    it('does not include tenant_id or id in result (mutation: service keys allowed)', () => {
      const schemaWithServiceKeys = {
        entity: 'membership',
        fields: [
          { key: 'tenant_id' },
          { key: 'role' },
          { key: 'id' },
          { key: 'created_at' },
          { key: 'email' },
          { key: 'version' },
        ],
      };
      const res = entitySchemaAllowedFields(schemaWithServiceKeys);
      expect(isOk(res)).toBe(true);
      if (!res.ok) throw new Error(`Unexpected failure: ${JSON.stringify(res.error.details)}`);
      expect(res.value).toEqual(['role', 'email']);
      expect(res.value.includes('tenant_id')).toBe(false);
      expect(res.value.includes('id')).toBe(false);
    });
  });
});
