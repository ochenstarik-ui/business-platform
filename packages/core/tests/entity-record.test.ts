import { describe, it, expect } from 'vitest';
import {
  validateEntityRecord,
  type ValidatedRecord,
  buildEntitySchema,
  isOk,
  isErr,
  ValidationError,
  type EntitySchema,
  type CoreFieldType,
} from '../src/index';

function createSchema(
  fields: Array<{
    key: string;
    type: CoreFieldType;
    label?: string;
    required?: boolean;
    system?: boolean;
  }>,
  entity = 'order'
): EntitySchema {
  return {
    entity,
    fields: fields.map((f) => ({
      key: f.key,
      type: f.type,
      label: f.label ?? f.key,
      required: f.required ?? false,
      system: f.system ?? false,
    })),
  } as EntitySchema;
}

describe('validateEntityRecord (FND-CORE-3)', () => {
  describe('Requirement 1: Schema and Input Argument Validation', () => {
    const validSchema = createSchema([
      { key: 'name', type: 'text', required: true },
    ]);
    const validInput = { name: 'Acme' };

    it('rejects invalid schema: non-object or null/undefined', () => {
      const invalidSchemas: unknown[] = [
        null,
        undefined,
        123,
        'not-a-schema',
        true,
        false,
        Symbol('schema'),
        [validSchema],
      ];

      for (const invalid of invalidSchemas) {
        const res = validateEntityRecord(invalid, validInput);
        expect(isErr(res), `Expected isErr for schema: ${String(invalid)}`).toBe(true);
        if (!res.ok) {
          expect(res.error).toBeInstanceOf(ValidationError);
          expect(res.error.details).toEqual({
            field: 'schema',
            reason: 'invalid_type',
          });
        }
      }
    });

    it('rejects schema missing entity or entity not a string', () => {
      const invalidSchemas = [
        {},
        { fields: [] },
        { entity: null, fields: [] },
        { entity: 123, fields: [] },
        { entity: true, fields: [] },
        { entity: {}, fields: [] },
        { entity: [], fields: [] },
      ];

      for (const invalid of invalidSchemas) {
        const res = validateEntityRecord(invalid, validInput);
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error).toBeInstanceOf(ValidationError);
          expect(res.error.details).toEqual({
            field: 'schema',
            reason: 'invalid_type',
          });
        }
      }
    });

    it('rejects schema missing fields or fields not an array', () => {
      const invalidSchemas = [
        { entity: 'deal' },
        { entity: 'deal', fields: null },
        { entity: 'deal', fields: 'not-an-array' },
        { entity: 'deal', fields: 123 },
        { entity: 'deal', fields: {} },
        { entity: 'deal', fields: true },
      ];

      for (const invalid of invalidSchemas) {
        const res = validateEntityRecord(invalid, validInput);
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error).toBeInstanceOf(ValidationError);
          expect(res.error.details).toEqual({
            field: 'schema',
            reason: 'invalid_type',
          });
        }
      }
    });

    it('rejects invalid input: non-object, null, undefined, array, or function', () => {
      const invalidInputs: unknown[] = [
        null,
        undefined,
        123,
        '{"name":"Acme"}',
        true,
        false,
        Symbol('input'),
        [],
        ['name', 'Acme'],
        [{ name: 'Acme' }],
        () => ({ name: 'Acme' }),
      ];

      for (const invalid of invalidInputs) {
        const res = validateEntityRecord(validSchema, invalid);
        expect(isErr(res), `Expected isErr for input: ${String(invalid)}`).toBe(true);
        if (!res.ok) {
          expect(res.error).toBeInstanceOf(ValidationError);
          expect(res.error.details).toEqual({
            field: 'input',
            reason: 'invalid_type',
          });
        }
      }
    });
  });

  describe('Requirement 2: Coercion Across All Supported Field Types', () => {
    it('coerces text fields (including preserving empty text when optional)', () => {
      const schema = createSchema([
        { key: 'title', type: 'text', required: true },
        { key: 'notes', type: 'text', required: false },
      ]);
      const res = validateEntityRecord(schema, {
        title: 'Hello World',
        notes: '',
      });

      expect(isOk(res)).toBe(true);
      if (res.ok) {
        const record: ValidatedRecord = res.value;
        expect(record.values.title).toBe('Hello World');
        expect(record.values.notes).toBe('');
        expect(record.missingOptional).toEqual([]);
      }
    });

    it('coerces integer fields into bigint', () => {
      const schema = createSchema([
        { key: 'count', type: 'integer', required: true },
        { key: 'negative', type: 'integer', required: true },
        { key: 'zero', type: 'integer', required: true },
      ]);
      const res = validateEntityRecord(schema, {
        count: '42',
        negative: '-100',
        zero: '0',
      });

      expect(isOk(res)).toBe(true);
      if (res.ok) {
        expect(res.value.values.count).toBe(42n);
        expect(res.value.values.negative).toBe(-100n);
        expect(res.value.values.zero).toBe(0n);
      }
    });

    it('coerces boolean fields into boolean', () => {
      const schema = createSchema([
        { key: 'b1', type: 'boolean', required: true },
        { key: 'b2', type: 'boolean', required: true },
        { key: 'b3', type: 'boolean', required: true },
        { key: 'b4', type: 'boolean', required: true },
      ]);
      const res = validateEntityRecord(schema, {
        b1: 'true',
        b2: '0',
        b3: 'yes',
        b4: 'OFF',
      });

      expect(isOk(res)).toBe(true);
      if (res.ok) {
        expect(res.value.values.b1).toBe(true);
        expect(res.value.values.b2).toBe(false);
        expect(res.value.values.b3).toBe(true);
        expect(res.value.values.b4).toBe(false);
      }
    });

    it('coerces date fields into normalized YYYY-MM-DD string', () => {
      const schema = createSchema([
        { key: 'birthday', type: 'date', required: true },
      ]);
      const res = validateEntityRecord(schema, { birthday: '2026-09-14' });

      expect(isOk(res)).toBe(true);
      if (res.ok) {
        expect(res.value.values.birthday).toBe('2026-09-14');
      }
    });

    it('coerces datetime fields into normalized ISO UTC string', () => {
      const schema = createSchema([
        { key: 'created_at', type: 'datetime', required: true },
      ]);
      const res = validateEntityRecord(schema, {
        created_at: '2026-09-14T10:00:00+03:00',
      });

      expect(isOk(res)).toBe(true);
      if (res.ok) {
        expect(res.value.values.created_at).toBe('2026-09-14T07:00:00.000Z');
      }
    });

    it('coerces money fields into bigint minor units', () => {
      const schema = createSchema([
        { key: 'price', type: 'money', required: true },
        { key: 'discount', type: 'money', required: true },
      ]);
      const res = validateEntityRecord(schema, {
        price: '150000',
        discount: '-500',
      });

      expect(isOk(res)).toBe(true);
      if (res.ok) {
        expect(res.value.values.price).toBe(150000n);
        expect(res.value.values.discount).toBe(-500n);
      }
    });

    it('coerces json fields into validated raw string', () => {
      const rawJson = '{"foo":"bar","items":[1,2,3]}';
      const schema = createSchema([
        { key: 'payload', type: 'json', required: true },
      ]);
      const res = validateEntityRecord(schema, { payload: rawJson });

      expect(isOk(res)).toBe(true);
      if (res.ok) {
        expect(res.value.values.payload).toBe(rawJson);
      }
    });
  });

  describe('Requirement 3: Coercion Error Forwarding as-is', () => {
    it('returns invalid_integer reason as-is on integer parsing failure', () => {
      const schema = createSchema([{ key: 'age', type: 'integer', required: true }]);
      const res = validateEntityRecord(schema, { age: 'not-a-number' });

      expect(isErr(res)).toBe(true);
      if (!res.ok) {
        expect(res.error).toBeInstanceOf(ValidationError);
        expect(res.error.details).toEqual({
          field: 'input',
          reason: 'invalid_integer',
        });
      }
    });

    it('returns invalid_boolean reason as-is on boolean parsing failure', () => {
      const schema = createSchema([{ key: 'active', type: 'boolean', required: true }]);
      const res = validateEntityRecord(schema, { active: 'maybe' });

      expect(isErr(res)).toBe(true);
      if (!res.ok) {
        expect(res.error).toBeInstanceOf(ValidationError);
        expect(res.error.details).toEqual({
          field: 'input',
          reason: 'invalid_boolean',
        });
      }
    });

    it('returns invalid_date reason as-is on calendar or format failure', () => {
      const schema = createSchema([{ key: 'event_date', type: 'date', required: true }]);
      const res = validateEntityRecord(schema, { event_date: '2026-02-30' });

      expect(isErr(res)).toBe(true);
      if (!res.ok) {
        expect(res.error).toBeInstanceOf(ValidationError);
        expect(res.error.details).toEqual({
          field: 'input',
          reason: 'invalid_date',
        });
      }
    });

    it('returns invalid_datetime reason as-is on datetime failure', () => {
      const schema = createSchema([{ key: 'timestamp', type: 'datetime', required: true }]);
      const res = validateEntityRecord(schema, { timestamp: 'yesterday' });

      expect(isErr(res)).toBe(true);
      if (!res.ok) {
        expect(res.error).toBeInstanceOf(ValidationError);
        expect(res.error.details).toEqual({
          field: 'input',
          reason: 'invalid_datetime',
        });
      }
    });

    it('returns invalid_money reason as-is on money with decimal or scientific notation', () => {
      const schema = createSchema([{ key: 'amount', type: 'money', required: true }]);
      const res = validateEntityRecord(schema, { amount: '12.50' });

      expect(isErr(res)).toBe(true);
      if (!res.ok) {
        expect(res.error).toBeInstanceOf(ValidationError);
        expect(res.error.details).toEqual({
          field: 'input',
          reason: 'invalid_money',
        });
      }
    });

    it('returns invalid_json reason as-is on malformed JSON', () => {
      const schema = createSchema([{ key: 'config', type: 'json', required: true }]);
      const res = validateEntityRecord(schema, { config: '{bad json' });

      expect(isErr(res)).toBe(true);
      if (!res.ok) {
        expect(res.error).toBeInstanceOf(ValidationError);
        expect(res.error.details).toEqual({
          field: 'input',
          reason: 'invalid_json',
        });
      }
    });

    it('returns empty reason as-is when optional field with non-text type is given empty string', () => {
      const schema = createSchema([{ key: 'count', type: 'integer', required: false }]);
      const res = validateEntityRecord(schema, { count: '' });

      expect(isErr(res)).toBe(true);
      if (!res.ok) {
        expect(res.error).toBeInstanceOf(ValidationError);
        expect(res.error.details).toEqual({
          field: 'input',
          reason: 'empty',
        });
      }
    });
  });

  describe('Requirement 4: Unknown Fields in Input', () => {
    it('rejects input with unknown fields with unknown_field reason', () => {
      const schema = createSchema([
        { key: 'title', type: 'text', required: true },
      ]);
      const res = validateEntityRecord(schema, {
        title: 'Document',
        rogue_field: 'sneaky',
      });

      expect(isErr(res)).toBe(true);
      if (!res.ok) {
        expect(res.error).toBeInstanceOf(ValidationError);
        expect(res.error.details).toEqual({
          field: 'input',
          reason: 'unknown_field',
        });
      }
    });

    it('does not leak the unknown field name or value in error details', () => {
      const schema = createSchema([
        { key: 'id', type: 'text', required: true },
      ]);
      const res = validateEntityRecord(schema, {
        id: '123',
        secret_ssn: '000-11-2222',
      });

      expect(isErr(res)).toBe(true);
      if (!res.ok) {
        expect(res.error.details).toEqual({
          field: 'input',
          reason: 'unknown_field',
        });
        const detailsString = JSON.stringify(res.error.details);
        expect(detailsString.includes('secret_ssn')).toBe(false);
        expect(detailsString.includes('000-11-2222')).toBe(false);
      }
    });
  });

  describe('Requirement 5: Required Fields Validation', () => {
    it('rejects missing required field with required_field_missing', () => {
      const schema = createSchema([
        { key: 'name', type: 'text', required: true },
        { key: 'description', type: 'text', required: false },
      ]);
      const res = validateEntityRecord(schema, {
        description: 'Just a description',
      });

      expect(isErr(res)).toBe(true);
      if (!res.ok) {
        expect(res.error).toBeInstanceOf(ValidationError);
        expect(res.error.details).toEqual({
          field: 'input',
          reason: 'required_field_missing',
        });
      }
    });

    it('rejects empty string for required text field with required_field_missing', () => {
      const schema = createSchema([
        { key: 'name', type: 'text', required: true },
      ]);
      const res = validateEntityRecord(schema, { name: '' });

      expect(isErr(res)).toBe(true);
      if (!res.ok) {
        expect(res.error).toBeInstanceOf(ValidationError);
        expect(res.error.details).toEqual({
          field: 'input',
          reason: 'required_field_missing',
        });
      }
    });

    it('rejects empty string for required non-text field with required_field_missing', () => {
      const schema = createSchema([
        { key: 'amount', type: 'money', required: true },
      ]);
      const res = validateEntityRecord(schema, { amount: '' });

      expect(isErr(res)).toBe(true);
      if (!res.ok) {
        expect(res.error).toBeInstanceOf(ValidationError);
        expect(res.error.details).toEqual({
          field: 'input',
          reason: 'required_field_missing',
        });
      }
    });
  });

  describe('Requirement 6: Optional Fields Handling', () => {
    it('places missing optional field keys into missingOptional and NOT in values', () => {
      const schema = createSchema([
        { key: 'id', type: 'text', required: true },
        { key: 'memo', type: 'text', required: false },
        { key: 'priority', type: 'integer', required: false },
      ]);
      const res = validateEntityRecord(schema, { id: 'ord-1' });

      expect(isOk(res)).toBe(true);
      if (res.ok) {
        expect(res.value.values.id).toBe('ord-1');
        expect('memo' in res.value.values).toBe(false);
        expect('priority' in res.value.values).toBe(false);
        expect(res.value.missingOptional).toEqual(['memo', 'priority']);
      }
    });

    it('includes present optional fields in values and excludes them from missingOptional', () => {
      const schema = createSchema([
        { key: 'id', type: 'text', required: true },
        { key: 'tag', type: 'text', required: false },
        { key: 'archived', type: 'boolean', required: false },
      ]);
      const res = validateEntityRecord(schema, {
        id: 'ord-2',
        tag: 'urgent',
      });

      expect(isOk(res)).toBe(true);
      if (res.ok) {
        expect(res.value.values.id).toBe('ord-2');
        expect(res.value.values.tag).toBe('urgent');
        expect('archived' in res.value.values).toBe(false);
        expect(res.value.missingOptional).toEqual(['archived']);
      }
    });

    it('allows empty string in optional text field and puts it into values', () => {
      const schema = createSchema([
        { key: 'id', type: 'text', required: true },
        { key: 'comment', type: 'text', required: false },
      ]);
      const res = validateEntityRecord(schema, {
        id: 'ord-3',
        comment: '',
      });

      expect(isOk(res)).toBe(true);
      if (res.ok) {
        expect(res.value.values.id).toBe('ord-3');
        expect(res.value.values.comment).toBe('');
        expect(res.value.missingOptional).toEqual([]);
      }
    });
  });

  describe('Requirement 7: Non-string Input Values Rejected with invalid_type', () => {
    const fieldTypes: CoreFieldType[] = [
      'text',
      'integer',
      'boolean',
      'date',
      'datetime',
      'money',
      'json',
    ];

    for (const type of fieldTypes) {
      it(`rejects non-string input value for ${type} field before coercion`, () => {
        const schema = createSchema([{ key: 'field_test', type, required: true }]);
        const nonStringValues: unknown[] = [
          123,
          0,
          true,
          false,
          null,
          undefined,
          {},
          ['123'],
          Symbol('v'),
        ];

        for (const val of nonStringValues) {
          const res = validateEntityRecord(schema, { field_test: val });
          expect(isErr(res), `Expected isErr for type ${type} with value ${String(val)}`).toBe(true);
          if (!res.ok) {
            expect(res.error).toBeInstanceOf(ValidationError);
            expect(res.error.details).toEqual({
              field: 'input',
              reason: 'invalid_type',
            });
          }
        }
      });
    }
  });

  describe('Requirement 8: missingOptional Ordering via Code-Point Comparison (< / >)', () => {
    it('sorts missingOptional strictly ascending by code-point without localeCompare', () => {
      const fields = [
        { key: 'a_field', type: 'text' as const, required: false },
        { key: '_field', type: 'text' as const, required: false },
        { key: 'A_field', type: 'text' as const, required: false },
        { key: '9_field', type: 'text' as const, required: false },
      ];
      const schema = createSchema(fields);
      const res = validateEntityRecord(schema, {});

      expect(isOk(res)).toBe(true);
      if (res.ok) {
        expect(res.value.missingOptional).toEqual([
          '9_field',
          'A_field',
          '_field',
          'a_field',
        ]);
      }
    });

    it('missingOptional order is deterministic and does not depend on schema field order', () => {
      const keys = ['zeta', 'alpha', 'theta', 'beta', 'gamma'];
      const reversedFields = [...keys].reverse().map((key) => ({
        key,
        type: 'text' as const,
        required: false,
      }));
      const schema = createSchema(reversedFields);
      const res = validateEntityRecord(schema, {});

      expect(isOk(res)).toBe(true);
      if (res.ok) {
        expect(res.value.missingOptional).toEqual([
          'alpha',
          'beta',
          'gamma',
          'theta',
          'zeta',
        ]);
      }
    });
  });

  describe('Requirement 9: Schema-order Traversal', () => {
    it('evaluates fields in schema order so first schema field error takes precedence', () => {
      const schema = createSchema([
        { key: 'field_first', type: 'integer', required: true },
        { key: 'field_second', type: 'date', required: true },
      ]);

      const res = validateEntityRecord(schema, {
        field_second: 'bad-date',
        field_first: 'bad-integer',
      });

      expect(isErr(res)).toBe(true);
      if (!res.ok) {
        expect(res.error.details).toEqual({
          field: 'input',
          reason: 'invalid_integer',
        });
      }
    });

    it('returns first missing required field according to schema order regardless of input keys', () => {
      const schema = createSchema([
        { key: 'req_a', type: 'text', required: true },
        { key: 'req_b', type: 'text', required: true },
      ]);
      const res = validateEntityRecord(schema, {});

      expect(isErr(res)).toBe(true);
      if (!res.ok) {
        expect(res.error.details).toEqual({
          field: 'input',
          reason: 'required_field_missing',
        });
      }
    });
  });

  describe('Requirement 10: Privacy and No Data Leakage in Error Details', () => {
    it('details contains only field and reason, nothing else', () => {
      const schema = createSchema([
        { key: 'credit_card', type: 'text', required: true },
        { key: 'balance', type: 'money', required: true },
      ]);

      const testCases: unknown[] = [
        { credit_card: '4111222233334444', balance: 'invalid-money-value' },
        { credit_card: '', balance: '100' },
        { credit_card: 12345, balance: '100' },
        { credit_card: '4111222233334444', balance: '100', extra_token: 'secret123' },
      ];

      for (const input of testCases) {
        const res = validateEntityRecord(schema, input);
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          const keys = Object.keys(res.error.details ?? {}).sort();
          expect(keys).toEqual(['field', 'reason']);

          const json = JSON.stringify(res.error.details);
          expect(json.includes('4111222233334444')).toBe(false);
          expect(json.includes('secret123')).toBe(false);
          expect(json.includes('credit_card')).toBe(false);
          expect(json.includes('balance')).toBe(false);
        }
      }
    });
  });

  describe('Requirement 11: No Throw, Input Immutability, Deep Freezing', () => {
    it('never throws exceptions, always returns Result', () => {
      expect(() => validateEntityRecord(null, null)).not.toThrow();
      expect(() => validateEntityRecord({}, {})).not.toThrow();
      expect(() => validateEntityRecord(undefined, undefined)).not.toThrow();
    });

    it('does not mutate the input object', () => {
      const schema = createSchema([
        { key: 'name', type: 'text', required: true },
        { key: 'amount', type: 'money', required: false },
      ]);
      const originalInput = {
        name: 'Item A',
        amount: '500',
      };
      const inputCopy = { ...originalInput };

      const res = validateEntityRecord(schema, originalInput);
      expect(isOk(res)).toBe(true);
      expect(originalInput).toEqual(inputCopy);
    });

    it('deeply freezes the result structure', () => {
      const schema = createSchema([
        { key: 'code', type: 'text', required: true },
        { key: 'opt', type: 'text', required: false },
      ]);
      const res = validateEntityRecord(schema, { code: 'ABC' });

      expect(isOk(res)).toBe(true);
      if (res.ok) {
        expect(Object.isFrozen(res.value)).toBe(true);
        expect(Object.isFrozen(res.value.values)).toBe(true);
        expect(Object.isFrozen(res.value.missingOptional)).toBe(true);

        expect(() => {
          (res.value as { values: Record<string, unknown> }).values.code = 'NEW';
        }).toThrow();

        expect(() => {
          (res.value.missingOptional as string[]).push('something');
        }).toThrow();
      }
    });
  });

  describe('Requirement 12: Own-property Reading and Prototype Safety', () => {
    it('ignores inherited prototype properties on input as unknown fields', () => {
      const schema = createSchema([
        { key: 'real_field', type: 'text', required: true },
      ]);
      const proto = { prototype_field: 'should_be_ignored' };
      const input = Object.create(proto);
      input.real_field = 'valid';

      const res = validateEntityRecord(schema, input);
      expect(isOk(res)).toBe(true);
      if (res.ok) {
        expect(res.value.values.real_field).toBe('valid');
        expect('prototype_field' in res.value.values).toBe(false);
      }
    });

    it('does not satisfy required field check via prototype property', () => {
      const schema = createSchema([
        { key: 'req_field', type: 'text', required: true },
      ]);
      const proto = { req_field: 'inherited_value' };
      const input = Object.create(proto);

      const res = validateEntityRecord(schema, input);
      expect(isErr(res)).toBe(true);
      if (!res.ok) {
        expect(res.error.details).toEqual({
          field: 'input',
          reason: 'required_field_missing',
        });
      }
    });

    it('safely handles input with null prototype (Object.create(null))', () => {
      const schema = createSchema([
        { key: 'title', type: 'text', required: true },
      ]);
      const input = Object.create(null);
      input.title = 'Clean Object';

      const res = validateEntityRecord(schema, input);
      expect(isOk(res)).toBe(true);
      if (res.ok) {
        expect(res.value.values.title).toBe('Clean Object');
      }
    });

    it('safely handles input shadowing hasOwnProperty', () => {
      const schema = createSchema([
        { key: 'title', type: 'text', required: true },
      ]);
      const input = {
        title: 'Shadowed',
        hasOwnProperty: 'not-a-function',
      };

      const res = validateEntityRecord(schema, input);
      expect(isErr(res)).toBe(true);
      if (!res.ok) {
        expect(res.error.details).toEqual({
          field: 'input',
          reason: 'unknown_field',
        });
      }
    });
  });

  describe('Requirement 13 & Gate: Money and Integer Safe Precision Beyond MAX_SAFE_INTEGER', () => {
    it('money field preserves values larger than Number.MAX_SAFE_INTEGER as bigint', () => {
      const schema = createSchema([
        { key: 'huge_money', type: 'money', required: true },
        { key: 'negative_huge_money', type: 'money', required: true },
      ]);

      const res = validateEntityRecord(schema, {
        huge_money: '9007199254740993',
        negative_huge_money: '-9007199254740993',
      });

      expect(isOk(res)).toBe(true);
      if (res.ok) {
        expect(res.value.values.huge_money).toBe(9007199254740993n);
        expect(res.value.values.huge_money.toString()).toBe('9007199254740993');
        expect(res.value.values.negative_huge_money).toBe(-9007199254740993n);
        expect(res.value.values.negative_huge_money.toString()).toBe('-9007199254740993');
      }
    });

    it('integer field preserves values larger than Number.MAX_SAFE_INTEGER as bigint', () => {
      const schema = createSchema([
        { key: 'huge_int', type: 'integer', required: true },
      ]);

      const res = validateEntityRecord(schema, {
        huge_int: '9007199254740995',
      });

      expect(isOk(res)).toBe(true);
      if (res.ok) {
        expect(res.value.values.huge_int).toBe(9007199254740995n);
        expect(res.value.values.huge_int.toString()).toBe('9007199254740995');
      }
    });

    it('64-bit maximum integer preserves precision without truncation', () => {
      const schema = createSchema([
        { key: 'int64_max', type: 'money', required: true },
      ]);

      const res = validateEntityRecord(schema, {
        int64_max: '9223372036854775807',
      });

      expect(isOk(res)).toBe(true);
      if (res.ok) {
        expect(res.value.values.int64_max).toBe(9223372036854775807n);
      }
    });
  });

  describe('Integration with buildEntitySchema', () => {
    it('validates record against schema built via buildEntitySchema', () => {
      const builtResult = buildEntitySchema(
        'contract',
        [
          { key: 'contract_no', type: 'text', label: 'Contract #', required: true },
          { key: 'total_minor', type: 'money', label: 'Total Amount', required: true },
        ],
        [
          { key: 'department', type: 'text', label: 'Department', required: false },
        ]
      );
      expect(isOk(builtResult)).toBe(true);
      if (!builtResult.ok) return;

      const entitySchema = builtResult.value;

      const recordRes = validateEntityRecord(entitySchema, {
        contract_no: 'CTR-2026-001',
        total_minor: '10000000',
      });

      expect(isOk(recordRes)).toBe(true);
      if (recordRes.ok) {
        expect(recordRes.value.values.contract_no).toBe('CTR-2026-001');
        expect(recordRes.value.values.total_minor).toBe(10000000n);
        expect(recordRes.value.missingOptional).toEqual(['department']);
      }
    });
  });
});
