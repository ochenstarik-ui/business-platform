import { describe, it, expect } from 'vitest';
import {
  validateFieldDefinition,
  isOk,
  isErr,
  type CoreFieldType,
  ValidationError,
} from '../src/index';
import { KEY_RE, RESERVED_KEYS } from '../src/field-definition.js';

function errorOf(input: unknown): { field?: string; reason?: string } | undefined {
  const r = validateFieldDefinition(input);
  if (r.ok) return undefined;
  const details = r.error.details;
  return {
    field: typeof details?.field === 'string' ? details.field : undefined,
    reason: typeof details?.reason === 'string' ? details.reason : undefined,
  };
}

describe('validateFieldDefinition', () => {
  describe('Requirement 1: Input structure & non-objects (Prototype-safe)', () => {
    it('rejects null, undefined, primitives, functions and arrays with definition/invalid_type', () => {
      const nonObjects: unknown[] = [
        null,
        undefined,
        42,
        0,
        -1,
        NaN,
        Infinity,
        'string',
        '',
        true,
        false,
        Symbol('test'),
        () => {},
        [],
        [1, 2, 3],
        [{ key: 'valid_key', type: 'text', label: 'Valid' }],
      ];

      for (const input of nonObjects) {
        const r = validateFieldDefinition(input);
        expect(isErr(r), `Expected isErr for input ${String(input)}`).toBe(true);
        if (!r.ok) {
          expect(r.error).toBeInstanceOf(ValidationError);
          expect(r.error.details?.field).toBe('definition');
          expect(r.error.details?.reason).toBe('invalid_type');
        }
      }
    });

    it('accepts valid input created with Object.create(null)', () => {
      const input = Object.create(null);
      input.key = 'safe_field';
      input.type = 'text';
      input.label = 'Safe Field';
      input.required = false;

      const r = validateFieldDefinition(input);
      expect(isOk(r)).toBe(true);
      if (r.ok) {
        expect(r.value.key).toBe('safe_field');
        expect(r.value.type).toBe('text');
        expect(r.value.label).toBe('Safe Field');
        expect(r.value.required).toBe(false);
      }
    });

    it('is safe against prototype pollution attempts', () => {
      const malicious = JSON.parse(
        '{"key":"valid_key","type":"text","label":"Label","__proto__":{"polluted":"true"}}'
      );
      const r = validateFieldDefinition(malicious);
      expect(isOk(r)).toBe(true);
      if (r.ok) {
        expect((r.value as Record<string, unknown>).polluted).toBeUndefined();
      }
      expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    });
  });

  describe('Requirement 2: key validation (^[a-z][a-z0-9_]{0,62}$)', () => {
    it('accepts valid keys matching the regex', () => {
      const validKeys = [
        'a',
        'z',
        'k1',
        'key_1',
        'contract_number',
        'custom_field_name',
        'field_with_numbers_123',
        'a_b_c_d_e_f_0_1_2',
        'a' + '0'.repeat(62), // exactly 63 chars
      ];

      for (const key of validKeys) {
        const r = validateFieldDefinition({
          key,
          type: 'text',
          label: 'Valid Label',
        });
        expect(isOk(r), `Expected key "${key}" to be valid`).toBe(true);
        if (r.ok) {
          expect(r.value.key).toBe(key);
        }
      }
    });

    it('rejects keys exceeding 63 characters (PostgreSQL column limit)', () => {
      const key63 = 'a' + '0'.repeat(62); // 63 chars: valid
      const key64 = 'a' + '0'.repeat(63); // 64 chars: invalid
      const key100 = 'a' + 'x'.repeat(99); // 100 chars: invalid

      expect(isOk(validateFieldDefinition({ key: key63, type: 'text', label: 'L' }))).toBe(true);

      expect(errorOf({ key: key64, type: 'text', label: 'L' })).toEqual({
        field: 'key',
        reason: 'invalid_key',
      });
      expect(errorOf({ key: key100, type: 'text', label: 'L' })).toEqual({
        field: 'key',
        reason: 'invalid_key',
      });
    });

    it('rejects keys not starting with lowercase latin letter', () => {
      const invalidStarts = [
        '',
        '1field',
        '0custom',
        '9test',
        '_field',
        '_custom',
        'Field',
        'Contract',
        'ContractNumber',
        '-field',
        ' поле',
        'поле',
      ];

      for (const key of invalidStarts) {
        expect(errorOf({ key, type: 'text', label: 'Label' })).toEqual({
          field: 'key',
          reason: 'invalid_key',
        });
      }
    });

    it('rejects keys with uppercase, hyphens, spaces, dots or special characters', () => {
      const invalidChars = [
        'contractNumber',
        'fieldName',
        'field-name',
        'field name',
        'field.name',
        'field$name',
        'field@name',
        'field!name',
        'field?name',
        'field/name',
      ];

      for (const key of invalidChars) {
        expect(errorOf({ key, type: 'text', label: 'Label' })).toEqual({
          field: 'key',
          reason: 'invalid_key',
        });
      }
    });

    it('rejects non-string key types', () => {
      const badKeys: unknown[] = [
        undefined,
        null,
        123,
        0,
        true,
        false,
        {},
        [],
        Symbol('key'),
      ];

      for (const key of badKeys) {
        expect(errorOf({ key, type: 'text', label: 'Label' })).toEqual({
          field: 'key',
          reason: 'invalid_key',
        });
      }
    });
  });

  describe('Requirement 3: Reserved system keys', () => {
    const reservedKeys = [
      'id',
      'tenant_id',
      'created_at',
      'updated_at',
      'deleted_at',
      'version',
    ];

    for (const reserved of reservedKeys) {
      it(`rejects reserved key "${reserved}" with key/reserved_key`, () => {
        expect(errorOf({ key: reserved, type: 'text', label: 'Label' })).toEqual({
          field: 'key',
          reason: 'reserved_key',
        });
      });
    }

    it('allows keys that contain reserved words as prefixes or substrings', () => {
      const nonReserved = [
        'identity',
        'identifier',
        'id_code',
        'tenant_id_ref',
        'created_at_time',
        'updated_at_epoch',
        'deleted_at_reason',
        'version_number',
        'is_version',
        'my_version',
      ];

      for (const key of nonReserved) {
        const r = validateFieldDefinition({ key, type: 'text', label: 'Label' });
        expect(isOk(r), `Expected non-reserved key "${key}" to be valid`).toBe(true);
      }
    });
  });

  describe('Requirement 4: type validation (CoreFieldType)', () => {
    it('accepts all 7 valid CoreFieldType values', () => {
      const validTypes: CoreFieldType[] = [
        'text',
        'integer',
        'boolean',
        'date',
        'datetime',
        'money',
        'json',
      ];

      for (const type of validTypes) {
        const r = validateFieldDefinition({
          key: 'custom_field',
          type,
          label: 'Custom Field',
        });
        expect(isOk(r), `Expected type "${type}" to be accepted`).toBe(true);
        if (r.ok) {
          expect(r.value.type).toBe(type);
        }
      }
    });

    it('rejects invalid or unknown types with type/unknown_type', () => {
      const unknownTypes: unknown[] = [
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
        'MONEY',
        '',
        ' ',
        null,
        undefined,
        123,
        true,
        {},
        [],
      ];

      for (const type of unknownTypes) {
        expect(errorOf({ key: 'valid_field', type, label: 'Label' })).toEqual({
          field: 'type',
          reason: 'unknown_type',
        });
      }
    });
  });

  describe('Requirement 5: label validation (non-empty string after trim)', () => {
    it('accepts valid labels and trims leading/trailing whitespace', () => {
      const cases: Array<{ raw: string; expected: string }> = [
        { raw: 'Name', expected: 'Name' },
        { raw: ' Contract Number ', expected: 'Contract Number' },
        { raw: '\t\n Order Details \n\t', expected: 'Order Details' },
        { raw: 'A', expected: 'A' },
        { raw: 'Поле заказа (RU)', expected: 'Поле заказа (RU)' },
      ];

      for (const c of cases) {
        const r = validateFieldDefinition({
          key: 'custom_field',
          type: 'text',
          label: c.raw,
        });
        expect(isOk(r)).toBe(true);
        if (r.ok) {
          expect(r.value.label).toBe(c.expected);
        }
      }
    });

    it('rejects missing, empty, whitespace-only or non-string label with label/invalid_label', () => {
      const badLabels: unknown[] = [
        '',
        ' ',
        '   ',
        '\t',
        '\n',
        '\r\n',
        '  \t\n  ',
        null,
        undefined,
        123,
        0,
        true,
        false,
        {},
        [],
      ];

      for (const label of badLabels) {
        expect(errorOf({ key: 'custom_field', type: 'text', label })).toEqual({
          field: 'label',
          reason: 'invalid_label',
        });
      }
    });
  });

  describe('Requirement 6: required flag validation', () => {
    it('defaults required to false when omitted or undefined', () => {
      const omitted = validateFieldDefinition({
        key: 'field_one',
        type: 'text',
        label: 'Field One',
      });
      expect(isOk(omitted)).toBe(true);
      if (omitted.ok) {
        expect(omitted.value.required).toBe(false);
      }

      const explicitUndef = validateFieldDefinition({
        key: 'field_two',
        type: 'text',
        label: 'Field Two',
        required: undefined,
      });
      expect(isOk(explicitUndef)).toBe(true);
      if (explicitUndef.ok) {
        expect(explicitUndef.value.required).toBe(false);
      }
    });

    it('accepts explicit boolean values true and false', () => {
      const reqTrue = validateFieldDefinition({
        key: 'req_field',
        type: 'text',
        label: 'Required Field',
        required: true,
      });
      expect(isOk(reqTrue)).toBe(true);
      if (reqTrue.ok) {
        expect(reqTrue.value.required).toBe(true);
      }

      const reqFalse = validateFieldDefinition({
        key: 'opt_field',
        type: 'text',
        label: 'Optional Field',
        required: false,
      });
      expect(isOk(reqFalse)).toBe(true);
      if (reqFalse.ok) {
        expect(reqFalse.value.required).toBe(false);
      }
    });

    it('strictly rejects non-boolean required values with required/invalid_type', () => {
      const nonBooleans: unknown[] = [
        'true',
        'false',
        '0',
        '1',
        1,
        0,
        null,
        {},
        [],
        () => true,
      ];

      for (const required of nonBooleans) {
        expect(errorOf({
          key: 'custom_field',
          type: 'text',
          label: 'Label',
          required,
        })).toEqual({
          field: 'required',
          reason: 'invalid_type',
        });
      }
    });
  });

  describe('Requirement 7: defaultValue validation', () => {
    it('allows absent or undefined defaultValue', () => {
      const r1 = validateFieldDefinition({
        key: 'field_one',
        type: 'text',
        label: 'Field One',
      });
      expect(isOk(r1)).toBe(true);
      if (r1.ok) {
        expect(r1.value.defaultValue).toBeUndefined();
      }

      const r2 = validateFieldDefinition({
        key: 'field_two',
        type: 'text',
        label: 'Field Two',
        defaultValue: undefined,
      });
      expect(isOk(r2)).toBe(true);
      if (r2.ok) {
        expect(r2.value.defaultValue).toBeUndefined();
      }
    });

    it('accepts valid defaultValue strings for each CoreFieldType', () => {
      const validCases: Array<{ type: CoreFieldType; defaultValue: string }> = [
        { type: 'text', defaultValue: 'default text' },
        { type: 'text', defaultValue: '' }, // allowed when required is false
        { type: 'integer', defaultValue: '42' },
        { type: 'integer', defaultValue: '-10' },
        { type: 'integer', defaultValue: '0' },
        { type: 'boolean', defaultValue: 'true' },
        { type: 'boolean', defaultValue: 'false' },
        { type: 'boolean', defaultValue: '1' },
        { type: 'boolean', defaultValue: '0' },
        { type: 'date', defaultValue: '2026-09-14' },
        { type: 'datetime', defaultValue: '2026-09-14T00:00:00Z' },
        { type: 'money', defaultValue: '1500' },
        { type: 'money', defaultValue: '-100' },
        { type: 'money', defaultValue: '0' },
        { type: 'json', defaultValue: '{"key":"value"}' },
        { type: 'json', defaultValue: '[1,2,3]' },
        { type: 'json', defaultValue: 'null' },
      ];

      for (const { type, defaultValue } of validCases) {
        const r = validateFieldDefinition({
          key: 'custom_field',
          type,
          label: 'Label',
          required: false,
          defaultValue,
        });
        expect(isOk(r), `Expected defaultValue "${defaultValue}" for type "${type}" to be valid`).toBe(true);
        if (r.ok) {
          expect(r.value.defaultValue).toBe(defaultValue);
        }
      }
    });

    it('returns coerceFieldValue error as is when defaultValue fails coercion', () => {
      const invalidCases: Array<{
        type: CoreFieldType;
        defaultValue: string;
        expectedReason: string;
      }> = [
        { type: 'money', defaultValue: 'abc', expectedReason: 'invalid_money' },
        { type: 'money', defaultValue: '12.50', expectedReason: 'invalid_money' },
        { type: 'money', defaultValue: '1e4', expectedReason: 'invalid_money' },
        { type: 'money', defaultValue: '', expectedReason: 'empty' },
        { type: 'integer', defaultValue: '1.5', expectedReason: 'invalid_integer' },
        { type: 'integer', defaultValue: 'abc', expectedReason: 'invalid_integer' },
        { type: 'integer', defaultValue: '', expectedReason: 'empty' },
        { type: 'boolean', defaultValue: 'maybe', expectedReason: 'invalid_boolean' },
        { type: 'boolean', defaultValue: '2', expectedReason: 'invalid_boolean' },
        { type: 'boolean', defaultValue: '', expectedReason: 'empty' },
        { type: 'date', defaultValue: '2024-02-30', expectedReason: 'invalid_date' },
        { type: 'date', defaultValue: 'not-a-date', expectedReason: 'invalid_date' },
        { type: 'date', defaultValue: '', expectedReason: 'empty' },
        { type: 'datetime', defaultValue: '2026-09-14', expectedReason: 'invalid_datetime' },
        { type: 'datetime', defaultValue: 'invalid-dt', expectedReason: 'invalid_datetime' },
        { type: 'datetime', defaultValue: '', expectedReason: 'empty' },
        { type: 'json', defaultValue: '{invalid_json', expectedReason: 'invalid_json' },
        { type: 'json', defaultValue: '', expectedReason: 'empty' },
      ];

      for (const { type, defaultValue, expectedReason } of invalidCases) {
        const err = errorOf({
          key: 'field_test',
          type,
          label: 'Label',
          required: false,
          defaultValue,
        });
        expect(err?.reason, `For type ${type} with defaultValue ${defaultValue}`).toBe(expectedReason);
      }
    });

    it('rejects empty string defaultValue when required is true with defaultValue/invalid_value', () => {
      const r = validateFieldDefinition({
        key: 'required_text',
        type: 'text',
        label: 'Notes',
        required: true,
        defaultValue: '',
      });
      expect(isErr(r)).toBe(true);
      if (!r.ok) {
        expect(r.error.details?.field).toBe('defaultValue');
        expect(r.error.details?.reason).toBe('invalid_value');
      }
    });

    it('rejects non-string defaultValue types', () => {
      const nonStringDefaults: unknown[] = [
        123,
        0,
        true,
        false,
        null,
        {},
        [],
        () => 'val',
      ];

      for (const defaultValue of nonStringDefaults) {
        const r = validateFieldDefinition({
          key: 'custom_field',
          type: 'text',
          label: 'Label',
          defaultValue,
        });
        expect(isErr(r)).toBe(true);
        if (!r.ok) {
          expect(r.error.details?.field).toBe('defaultValue');
        }
      }
    });
  });

  describe('Requirement 8: Normalization, Immutability & Object.freeze', () => {
    it('returns a frozen object (Object.isFrozen)', () => {
      const r = validateFieldDefinition({
        key: 'user_score',
        type: 'integer',
        label: 'User Score',
      });
      expect(isOk(r)).toBe(true);
      if (r.ok) {
        expect(Object.isFrozen(r.value)).toBe(true);
        expect(() => {
          (r.value as unknown as Record<string, unknown>).key = 'other_key';
        }).toThrow();
      }
    });

    it('strips extraneous properties from input', () => {
      const input = {
        key: 'field_name',
        type: 'text',
        label: '  Field Label  ',
        required: true,
        defaultValue: 'default',
        extra1: 'malicious',
        extra2: 999,
        nested: { a: 1 },
      };

      const r = validateFieldDefinition(input);
      expect(isOk(r)).toBe(true);
      if (r.ok) {
        expect(Object.keys(r.value).sort()).toEqual(
          ['defaultValue', 'key', 'label', 'required', 'type'].sort()
        );
        expect('extra1' in r.value).toBe(false);
        expect('extra2' in r.value).toBe(false);
        expect('nested' in r.value).toBe(false);
      }
    });

    it('does not mutate the input object', () => {
      const input = {
        key: 'status_code',
        type: 'text' as const,
        label: '  Raw Status  ',
        extraKey: 'keep_me',
      };
      const snapshot = JSON.stringify(input);

      const r = validateFieldDefinition(input);
      expect(isOk(r)).toBe(true);
      expect(JSON.stringify(input)).toBe(snapshot);
      expect(input.label).toBe('  Raw Status  ');
      expect((input as Record<string, unknown>).extraKey).toBe('keep_me');
    });
  });

  describe('Requirement 9: Error precedence, information hiding & no throw', () => {
    it('returns the first error encountered in validation order', () => {
      // 1. Definition error precedes key error
      expect(errorOf([])).toEqual({ field: 'definition', reason: 'invalid_type' });

      // 2. Key error precedes type error
      expect(errorOf({
        key: 'INVALID-KEY',
        type: 'unknown_type',
        label: '',
        required: 'bad',
      })).toEqual({ field: 'key', reason: 'invalid_key' });

      // 3. Reserved key precedes type error
      expect(errorOf({
        key: 'id',
        type: 'unknown_type',
        label: '',
      })).toEqual({ field: 'key', reason: 'reserved_key' });

      // 4. Type error precedes label error
      expect(errorOf({
        key: 'valid_key',
        type: 'unknown_type',
        label: '',
      })).toEqual({ field: 'type', reason: 'unknown_type' });

      // 5. Label error precedes required error
      expect(errorOf({
        key: 'valid_key',
        type: 'text',
        label: '   ',
        required: 'not-bool',
      })).toEqual({ field: 'label', reason: 'invalid_label' });

      // 6. Required error precedes defaultValue error
      expect(errorOf({
        key: 'valid_key',
        type: 'text',
        label: 'Valid Label',
        required: 'not-bool',
        defaultValue: 123,
      })).toEqual({ field: 'required', reason: 'invalid_type' });
    });

    it('does not reflect defaultValue value in error details or error message', () => {
      const secretToken = 'SECRET_TOKEN_SUPER_CONFIDENTIAL_123456';
      const r = validateFieldDefinition({
        key: 'api_token',
        type: 'money',
        label: 'API Token',
        required: false,
        defaultValue: secretToken,
      });

      expect(isErr(r)).toBe(true);
      if (!r.ok) {
        expect(r.error).toBeInstanceOf(ValidationError);
        const errorJson = JSON.stringify(r.error);
        expect(errorJson.includes(secretToken)).toBe(false);
        expect(r.error.message.includes(secretToken)).toBe(false);
      }
    });

    it('never throws on any arbitrary malformed input and returns a Result', () => {
      const weirdInputs: unknown[] = [
        {},
        { a: 1 },
        { key: null },
        { key: {} },
        { key: 'ok', type: [] },
        { key: 'ok', type: 'text', label: null },
        { key: 'ok', type: 'text', label: 'ok', required: {} },
        { key: 'ok', type: 'text', label: 'ok', defaultValue: Symbol('sym') },
        new Date(),
        /regex/,
        new Error('fail'),
      ];

      for (const input of weirdInputs) {
        let result: unknown;
        expect(() => {
          result = validateFieldDefinition(input);
        }).not.toThrow();
        expect(isErr(result as ReturnType<typeof validateFieldDefinition>)).toBe(true);
      }
    });
  });

  describe('KEY_RE and RESERVED_KEYS exports (FND-CORE-64)', () => {
    describe('RESERVED_KEYS', () => {
      it('contains exactly the 6 canonical system keys', () => {
        expect(RESERVED_KEYS).toBeInstanceOf(Set);
        expect(RESERVED_KEYS.size).toBe(6);
        expect(RESERVED_KEYS.has('id')).toBe(true);
        expect(RESERVED_KEYS.has('tenant_id')).toBe(true);
        expect(RESERVED_KEYS.has('created_at')).toBe(true);
        expect(RESERVED_KEYS.has('updated_at')).toBe(true);
        expect(RESERVED_KEYS.has('deleted_at')).toBe(true);
        expect(RESERVED_KEYS.has('version')).toBe(true);
        expect(Array.from(RESERVED_KEYS).sort()).toEqual([
          'created_at',
          'deleted_at',
          'id',
          'tenant_id',
          'updated_at',
          'version',
        ]);
      });

      it('does not contain non-reserved entity keys', () => {
        const nonReserved = ['title', 'status', 'name', 'user_id', 'is_active', 'amount'];
        for (const key of nonReserved) {
          expect(RESERVED_KEYS.has(key)).toBe(false);
        }
      });
    });

    describe('KEY_RE', () => {
      it('rejects keys starting with uppercase latin letter', () => {
        const uppercaseStarts = ['Field', 'Key', 'Contract', 'A', 'Z', 'Name_1'];
        for (const key of uppercaseStarts) {
          expect(KEY_RE.test(key)).toBe(false);
        }
      });

      it('rejects keys containing uppercase latin letters anywhere', () => {
        const uppercaseInside = ['contractNumber', 'field_Name', 'keyA', 'myKey', 'aB'];
        for (const key of uppercaseInside) {
          expect(KEY_RE.test(key)).toBe(false);
        }
      });

      it('accepts valid lowercase keys with numbers and underscores up to 63 chars', () => {
        expect(KEY_RE.test('a')).toBe(true);
        expect(KEY_RE.test('z')).toBe(true);
        expect(KEY_RE.test('key_1')).toBe(true);
        expect(KEY_RE.test('contract_number')).toBe(true);
        expect(KEY_RE.test('a' + '0'.repeat(62))).toBe(true);
      });

      it('rejects keys exceeding 63 characters', () => {
        expect(KEY_RE.test('a' + '0'.repeat(63))).toBe(false);
        expect(KEY_RE.test('a' + 'x'.repeat(100))).toBe(false);
      });

      it('rejects keys starting with digits, underscores, spaces or special chars', () => {
        const badStarts = ['1key', '0field', '_key', '-key', ' key', ''];
        for (const key of badStarts) {
          expect(KEY_RE.test(key)).toBe(false);
        }
      });

      it('rejects keys containing non-alphanumeric/non-underscore characters', () => {
        const badChars = ['field-name', 'field name', 'field.name', 'field$name', 'field@key'];
        for (const key of badChars) {
          expect(KEY_RE.test(key)).toBe(false);
        }
      });
    });
  });
});

