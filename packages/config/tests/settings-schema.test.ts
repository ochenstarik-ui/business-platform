import { describe, it, expect } from 'vitest';
import { isOk, isErr, ValidationError } from '@krona/core';
import type { Result } from '@krona/core';
import {
  normalizeSettingsSchema,
  type SettingsField,
  type SettingsGroup,
  type NormalizedSettingsSchema,
  type SettingsFieldType,
} from '../src/index.js';

describe('FND-CFG-1 — normalizeSettingsSchema', () => {
  function expectOk<T>(result: Result<T, ValidationError>): T {
    expect(isOk(result)).toBe(true);
    if (!isOk(result)) {
      throw new Error(`Expected ok result, got error: ${JSON.stringify(result.error)}`);
    }
    return result.value;
  }

  function expectError<T>(result: Result<T, ValidationError>): ValidationError {
    expect(isErr(result)).toBe(true);
    if (isOk(result)) {
      throw new Error(`Expected error result, got value: ${JSON.stringify(result.value)}`);
    }
    expect(result.error).toBeInstanceOf(ValidationError);
    return result.error;
  }

  function getDetails(err: ValidationError): Record<string, unknown> {
    const errRecord = err as unknown as Record<string, unknown>;
    const details = (err.details ?? errRecord) as Record<string, unknown>;
    return {
      field: details.field ?? errRecord.field,
      reason: details.reason ?? errRecord.reason,
      ...details,
    };
  }

  describe('Requirement 1: Non-object or missing groups array', () => {
    it('returns err(field: "settings_schema", reason: "invalid_type") for null', () => {
      const err = expectError(normalizeSettingsSchema(null));
      const details = getDetails(err);
      expect(details.field).toBe('settings_schema');
      expect(details.reason).toBe('invalid_type');
    });

    it('returns err(field: "settings_schema", reason: "invalid_type") for undefined', () => {
      const err = expectError(normalizeSettingsSchema(undefined));
      const details = getDetails(err);
      expect(details.field).toBe('settings_schema');
      expect(details.reason).toBe('invalid_type');
    });

    it('returns err(field: "settings_schema", reason: "invalid_type") for primitive values', () => {
      for (const primitive of [123, 'string', true, false, 42n, Symbol('schema')]) {
        const err = expectError(normalizeSettingsSchema(primitive));
        const details = getDetails(err);
        expect(details.field).toBe('settings_schema');
        expect(details.reason).toBe('invalid_type');
      }
    });

    it('returns err(field: "settings_schema", reason: "invalid_type") for functions and arrays', () => {
      const fnErr = expectError(normalizeSettingsSchema(() => ({})));
      expect(getDetails(fnErr).field).toBe('settings_schema');
      expect(getDetails(fnErr).reason).toBe('invalid_type');

      const arrErr = expectError(normalizeSettingsSchema([]));
      expect(getDetails(arrErr).field).toBe('settings_schema');
      expect(getDetails(arrErr).reason).toBe('invalid_type');
    });

    it('returns err(field: "settings_schema", reason: "invalid_type") for object without groups', () => {
      const err = expectError(normalizeSettingsSchema({}));
      const details = getDetails(err);
      expect(details.field).toBe('settings_schema');
      expect(details.reason).toBe('invalid_type');
    });

    it('returns err(field: "settings_schema", reason: "invalid_type") when groups is not an array', () => {
      for (const invalidGroups of [null, undefined, 'not-array', 123, {}, true, false]) {
        const err = expectError(normalizeSettingsSchema({ groups: invalidGroups }));
        const details = getDetails(err);
        expect(details.field).toBe('settings_schema');
        expect(details.reason).toBe('invalid_type');
      }
    });
  });

  describe('Requirement 2: Group validation (non-empty key, label, array fields)', () => {
    it('accepts schema with empty groups array', () => {
      const val = expectOk(normalizeSettingsSchema({ groups: [] }));
      expect(val).toEqual({ groups: [] });
    });

    it('accepts group with empty fields array', () => {
      const input = {
        groups: [
          { key: 'general', label: 'General Settings', fields: [] },
        ],
      };
      const val = expectOk(normalizeSettingsSchema(input));
      expect(val.groups).toHaveLength(1);
      expect(val.groups[0].key).toBe('general');
      expect(val.groups[0].label).toBe('General Settings');
      expect(val.groups[0].fields).toEqual([]);
    });

    it('rejects non-object items in groups array with reason "invalid_group"', () => {
      for (const item of [null, undefined, 42, 'group', true, []]) {
        const err = expectError(normalizeSettingsSchema({ groups: [item] }));
        expect(getDetails(err).reason).toBe('invalid_group');
      }
    });

    it('rejects group with missing, empty or non-string key with reason "invalid_group"', () => {
      const missingKey = { label: 'General', fields: [] };
      expect(getDetails(expectError(normalizeSettingsSchema({ groups: [missingKey] }))).reason).toBe('invalid_group');

      const emptyKey = { key: '', label: 'General', fields: [] };
      expect(getDetails(expectError(normalizeSettingsSchema({ groups: [emptyKey] }))).reason).toBe('invalid_group');

      const whitespaceKey = { key: '   ', label: 'General', fields: [] };
      expect(getDetails(expectError(normalizeSettingsSchema({ groups: [whitespaceKey] }))).reason).toBe('invalid_group');

      const numericKey = { key: 123, label: 'General', fields: [] };
      expect(getDetails(expectError(normalizeSettingsSchema({ groups: [numericKey] }))).reason).toBe('invalid_group');
    });

    it('rejects group with missing, empty or non-string label with reason "invalid_group"', () => {
      const missingLabel = { key: 'general', fields: [] };
      expect(getDetails(expectError(normalizeSettingsSchema({ groups: [missingLabel] }))).reason).toBe('invalid_group');

      const emptyLabel = { key: 'general', label: '', fields: [] };
      expect(getDetails(expectError(normalizeSettingsSchema({ groups: [emptyLabel] }))).reason).toBe('invalid_group');

      const whitespaceLabel = { key: 'general', label: '   ', fields: [] };
      expect(getDetails(expectError(normalizeSettingsSchema({ groups: [whitespaceLabel] }))).reason).toBe('invalid_group');

      const numericLabel = { key: 'general', label: 456, fields: [] };
      expect(getDetails(expectError(normalizeSettingsSchema({ groups: [numericLabel] }))).reason).toBe('invalid_group');
    });

    it('rejects group with missing or non-array fields with reason "invalid_group"', () => {
      const missingFields = { key: 'general', label: 'General' };
      expect(getDetails(expectError(normalizeSettingsSchema({ groups: [missingFields] }))).reason).toBe('invalid_group');

      const nullFields = { key: 'general', label: 'General', fields: null };
      expect(getDetails(expectError(normalizeSettingsSchema({ groups: [nullFields] }))).reason).toBe('invalid_group');

      const stringFields = { key: 'general', label: 'General', fields: 'invalid' };
      expect(getDetails(expectError(normalizeSettingsSchema({ groups: [stringFields] }))).reason).toBe('invalid_group');

      const objFields = { key: 'general', label: 'General', fields: {} };
      expect(getDetails(expectError(normalizeSettingsSchema({ groups: [objFields] }))).reason).toBe('invalid_group');
    });
  });

  describe('Requirement 3: Field validation and FIELD_TYPES', () => {
    it('rejects non-object elements in fields array', () => {
      for (const badField of [null, undefined, 42, 'field', true, []]) {
        const input = {
          groups: [{ key: 'g1', label: 'Group 1', fields: [badField] }],
        };
        const err = expectError(normalizeSettingsSchema(input));
        expect(err).toBeInstanceOf(ValidationError);
      }
    });

    it('rejects field with missing or empty key', () => {
      const missingKey = { type: 'text', label: 'Host' };
      expectError(normalizeSettingsSchema({ groups: [{ key: 'g1', label: 'G1', fields: [missingKey] }] }));

      const emptyKey = { key: '', type: 'text', label: 'Host' };
      expectError(normalizeSettingsSchema({ groups: [{ key: 'g1', label: 'G1', fields: [emptyKey] }] }));

      const wsKey = { key: '   ', type: 'text', label: 'Host' };
      expectError(normalizeSettingsSchema({ groups: [{ key: 'g1', label: 'G1', fields: [wsKey] }] }));
    });

    it('rejects field with missing or empty label', () => {
      const missingLabel = { key: 'host', type: 'text' };
      expectError(normalizeSettingsSchema({ groups: [{ key: 'g1', label: 'G1', fields: [missingLabel] }] }));

      const emptyLabel = { key: 'host', type: 'text', label: '' };
      expectError(normalizeSettingsSchema({ groups: [{ key: 'g1', label: 'G1', fields: [emptyLabel] }] }));

      const wsLabel = { key: 'host', type: 'text', label: '   ' };
      expectError(normalizeSettingsSchema({ groups: [{ key: 'g1', label: 'G1', fields: [wsLabel] }] }));
    });

    it('accepts all 9 valid FIELD_TYPES', () => {
      const validTypes: SettingsFieldType[] = [
        'text',
        'integer',
        'boolean',
        'date',
        'datetime',
        'money',
        'select',
        'multiselect',
        'json',
      ];

      const fields = validTypes.map((t, idx) => {
        const field: Record<string, unknown> = {
          key: `field_${idx}`,
          type: t,
          label: `Label for ${t}`,
        };
        if (t === 'select' || t === 'multiselect') {
          field.options = [{ value: 'v1', label: 'Option 1' }];
        }
        return field;
      });

      const schema = {
        groups: [{ key: 'all_types', label: 'All Types', fields }],
      };

      const val = expectOk(normalizeSettingsSchema(schema));
      expect(val.groups[0].fields).toHaveLength(9);
      for (let i = 0; i < validTypes.length; i++) {
        expect(val.groups[0].fields[i].type).toBe(validTypes[i]);
      }
    });

    it('rejects unknown field type with reason "invalid_field_type"', () => {
      const invalidTypes = ['string', 'number', 'float', 'bool', 'array', 'object', 'unknown', '', 123, null];
      for (const t of invalidTypes) {
        const input = {
          groups: [
            {
              key: 'g1',
              label: 'Group 1',
              fields: [{ key: 'f1', type: t, label: 'Field 1' }],
            },
          ],
        };
        const err = expectError(normalizeSettingsSchema(input));
        expect(getDetails(err).reason).toBe('invalid_field_type');
      }
    });

    it('defaults required to false when not provided', () => {
      const input = {
        groups: [
          {
            key: 'g1',
            label: 'Group 1',
            fields: [{ key: 'host', type: 'text', label: 'Host' }],
          },
        ],
      };
      const val = expectOk(normalizeSettingsSchema(input));
      expect(val.groups[0].fields[0].required).toBe(false);
    });

    it('preserves required: true and required: false when specified as boolean', () => {
      const input = {
        groups: [
          {
            key: 'g1',
            label: 'Group 1',
            fields: [
              { key: 'host', type: 'text', label: 'Host', required: true },
              { key: 'port', type: 'integer', label: 'Port', required: false },
            ],
          },
        ],
      };
      const val = expectOk(normalizeSettingsSchema(input));
      expect(val.groups[0].fields[0].required).toBe(true);
      expect(val.groups[0].fields[1].required).toBe(false);
    });
  });

  describe('Requirement 4: select / multiselect options validation', () => {
    it('rejects select field with missing options with reason "missing_options"', () => {
      const input = {
        groups: [
          {
            key: 'g1',
            label: 'G1',
            fields: [{ key: 's1', type: 'select', label: 'Select Field' }],
          },
        ],
      };
      const err = expectError(normalizeSettingsSchema(input));
      expect(getDetails(err).reason).toBe('missing_options');
    });

    it('rejects select field with empty options array with reason "missing_options"', () => {
      const input = {
        groups: [
          {
            key: 'g1',
            label: 'G1',
            fields: [{ key: 's1', type: 'select', label: 'Select Field', options: [] }],
          },
        ],
      };
      const err = expectError(normalizeSettingsSchema(input));
      expect(getDetails(err).reason).toBe('missing_options');
    });

    it('rejects select field when options is not an array with reason "missing_options"', () => {
      for (const badOpts of ['options', null, 123, {}, false]) {
        const input = {
          groups: [
            {
              key: 'g1',
              label: 'G1',
              fields: [{ key: 's1', type: 'select', label: 'Select Field', options: badOpts }],
            },
          ],
        };
        const err = expectError(normalizeSettingsSchema(input));
        expect(getDetails(err).reason).toBe('missing_options');
      }
    });

    it('rejects multiselect field with missing or empty options with reason "missing_options"', () => {
      const missingOpts = {
        groups: [
          {
            key: 'g1',
            label: 'G1',
            fields: [{ key: 'ms1', type: 'multiselect', label: 'Multi Field' }],
          },
        ],
      };
      expect(getDetails(expectError(normalizeSettingsSchema(missingOpts))).reason).toBe('missing_options');

      const emptyOpts = {
        groups: [
          {
            key: 'g1',
            label: 'G1',
            fields: [{ key: 'ms1', type: 'multiselect', label: 'Multi Field', options: [] }],
          },
        ],
      };
      expect(getDetails(expectError(normalizeSettingsSchema(emptyOpts))).reason).toBe('missing_options');
    });

    it('rejects select/multiselect when options entries have missing or empty value/label with reason "missing_options"', () => {
      const badEntries = [
        [null],
        [undefined],
        ['string'],
        [{ value: 'v1' }], // missing label
        [{ label: 'L1' }], // missing value
        [{ value: '', label: 'L1' }], // empty value
        [{ value: 'v1', label: '' }], // empty label
        [{ value: 123, label: 'L1' }], // non-string value
      ];

      for (const badOptions of badEntries) {
        const input = {
          groups: [
            {
              key: 'g1',
              label: 'G1',
              fields: [{ key: 's1', type: 'select', label: 'S1', options: badOptions }],
            },
          ],
        };
        const err = expectError(normalizeSettingsSchema(input));
        expect(getDetails(err).reason).toBe('missing_options');
      }
    });

    it('accepts select and multiselect with valid options', () => {
      const input = {
        groups: [
          {
            key: 'g1',
            label: 'G1',
            fields: [
              {
                key: 'theme',
                type: 'select',
                label: 'Theme',
                options: [
                  { value: 'light', label: 'Light' },
                  { value: 'dark', label: 'Dark' },
                ],
              },
              {
                key: 'tags',
                type: 'multiselect',
                label: 'Tags',
                options: [
                  { value: 'tag1', label: 'Tag 1' },
                  { value: 'tag2', label: 'Tag 2' },
                ],
              },
            ],
          },
        ],
      };
      const val = expectOk(normalizeSettingsSchema(input));
      expect(val.groups[0].fields[0].options).toEqual([
        { value: 'light', label: 'Light' },
        { value: 'dark', label: 'Dark' },
      ]);
      expect(val.groups[0].fields[1].options).toEqual([
        { value: 'tag1', label: 'Tag 1' },
        { value: 'tag2', label: 'Tag 2' },
      ]);
    });
  });

  describe('Requirement 5: Duplicate key detection', () => {
    it('rejects duplicate group key with reason "duplicate_group_key"', () => {
      const input = {
        groups: [
          { key: 'general', label: 'General 1', fields: [] },
          { key: 'general', label: 'General 2', fields: [] },
        ],
      };
      const err = expectError(normalizeSettingsSchema(input));
      expect(getDetails(err).reason).toBe('duplicate_group_key');
    });

    it('rejects duplicate group key among multiple groups', () => {
      const input = {
        groups: [
          { key: 'group_a', label: 'A', fields: [] },
          { key: 'group_b', label: 'B', fields: [] },
          { key: 'group_a', label: 'A duplicate', fields: [] },
        ],
      };
      const err = expectError(normalizeSettingsSchema(input));
      expect(getDetails(err).reason).toBe('duplicate_group_key');
    });

    it('rejects duplicate field key within the same group with reason "duplicate_field_key"', () => {
      const input = {
        groups: [
          {
            key: 'general',
            label: 'General',
            fields: [
              { key: 'api_url', type: 'text', label: 'API URL' },
              { key: 'timeout', type: 'integer', label: 'Timeout' },
              { key: 'api_url', type: 'text', label: 'API URL Duplicate' },
            ],
          },
        ],
      };
      const err = expectError(normalizeSettingsSchema(input));
      expect(getDetails(err).reason).toBe('duplicate_field_key');
    });

    it('allows same field key in different groups', () => {
      const input = {
        groups: [
          {
            key: 'group_1',
            label: 'Group 1',
            fields: [{ key: 'name', type: 'text', label: 'Name 1' }],
          },
          {
            key: 'group_2',
            label: 'Group 2',
            fields: [{ key: 'name', type: 'text', label: 'Name 2' }],
          },
        ],
      };
      const val = expectOk(normalizeSettingsSchema(input));
      expect(val.groups).toHaveLength(2);
      expect(val.groups[0].fields[0].key).toBe('name');
      expect(val.groups[1].fields[0].key).toBe('name');
    });
  });

  describe('Requirement 6: Normalization, extra keys stripping & immutability', () => {
    it('strips extraneous top-level properties', () => {
      const input = {
        groups: [{ key: 'g1', label: 'Group 1', fields: [] }],
        extraProp: 'should be stripped',
        version: 1.0,
        metadata: { author: 'test' },
      };
      const val = expectOk(normalizeSettingsSchema(input));
      expect(Object.keys(val)).toEqual(['groups']);
    });

    it('strips extraneous group-level properties', () => {
      const input = {
        groups: [
          {
            key: 'g1',
            label: 'Group 1',
            fields: [],
            extraGroupProp: 42,
            collapsed: false,
          },
        ],
      };
      const val = expectOk(normalizeSettingsSchema(input));
      expect(Object.keys(val.groups[0]).sort()).toEqual(['fields', 'key', 'label'].sort());
    });

    it('strips extraneous field-level properties and retains only allowed fields', () => {
      const input = {
        groups: [
          {
            key: 'g1',
            label: 'Group 1',
            fields: [
              {
                key: 'f1',
                type: 'text',
                label: 'Field 1',
                description: 'A helpful description',
                extraProperty: 'discarded',
                hidden: true,
                validationRegex: '.*',
              },
            ],
          },
        ],
      };
      const val = expectOk(normalizeSettingsSchema(input));
      const field = val.groups[0].fields[0];
      expect(field).toEqual({
        key: 'f1',
        type: 'text',
        label: 'Field 1',
        required: false,
        description: 'A helpful description',
      });
      expect(Object.keys(field).sort()).toEqual(['description', 'key', 'label', 'required', 'type'].sort());
    });

    it('preserves optional description when provided', () => {
      const input = {
        groups: [
          {
            key: 'g1',
            label: 'Group 1',
            fields: [
              { key: 'f1', type: 'text', label: 'Field 1', description: 'Some description' },
            ],
          },
        ],
      };
      const val = expectOk(normalizeSettingsSchema(input));
      expect(val.groups[0].fields[0].description).toBe('Some description');
    });

    it('does not mutate the input object', () => {
      const input = Object.freeze({
        groups: Object.freeze([
          Object.freeze({
            key: 'g1',
            label: 'Group 1',
            fields: Object.freeze([
              Object.freeze({
                key: 'f1',
                type: 'text',
                label: 'Field 1',
              }),
            ]),
          }),
        ]),
      });

      const cloneBefore = JSON.parse(JSON.stringify(input));
      const val = expectOk(normalizeSettingsSchema(input));

      expect(input).toEqual(cloneBefore);
      expect(val.groups).not.toBe(input.groups);
      expect(val.groups[0]).not.toBe(input.groups[0]);
      expect(val.groups[0].fields).not.toBe(input.groups[0].fields);
      expect(val.groups[0].fields[0]).not.toBe(input.groups[0].fields[0]);
    });
  });

  describe('Requirement 7: Result, Error format, Security & Prototype safety', () => {
    it('never throws on unexpected inputs, always returns Result', () => {
      const weirdInputs = [
        undefined,
        null,
        NaN,
        Infinity,
        -Infinity,
        {},
        { groups: 'bad' },
        { groups: [1, 2, 3] },
        { groups: [{}] },
      ];

      for (const weird of weirdInputs) {
        expect(() => {
          const res = normalizeSettingsSchema(weird);
          expect(isErr(res) || isOk(res)).toBe(true);
        }).not.toThrow();
      }
    });

    it('does not reflect arbitrary input payload in error details', () => {
      const maliciousPayload = '<script>alert("xss")</script>';
      const input = {
        groups: [
          {
            key: 'g1',
            label: 'G1',
            fields: [{ key: 'f1', type: maliciousPayload, label: 'L1' }],
          },
        ],
      };
      const err = expectError(normalizeSettingsSchema(input));
      const details = getDetails(err);
      expect(details.reason).toBe('invalid_field_type');
      // Ensure raw malicious payload is not reflected as reason
      expect(details.reason).not.toContain('<script>');
    });

    it('is prototype-safe: works with Object.create(null)', () => {
      const nullProtoSchema = Object.create(null);
      const nullProtoGroup = Object.create(null);
      const nullProtoField = Object.create(null);

      nullProtoField.key = 'safe_field';
      nullProtoField.type = 'text';
      nullProtoField.label = 'Safe Field';

      nullProtoGroup.key = 'safe_group';
      nullProtoGroup.label = 'Safe Group';
      nullProtoGroup.fields = [nullProtoField];

      nullProtoSchema.groups = [nullProtoGroup];

      const val = expectOk(normalizeSettingsSchema(nullProtoSchema));
      expect(val.groups[0].key).toBe('safe_group');
      expect(val.groups[0].fields[0].key).toBe('safe_field');
      expect(val.groups[0].fields[0].required).toBe(false);
    });

    it('is prototype-safe: does not read fields or groups from prototype chain', () => {
      const proto = {
        key: 'inherited_key',
        label: 'Inherited Label',
        type: 'text',
      };
      const fieldWithProto = Object.create(proto);
      // fieldWithProto has no own key or label
      const input = {
        groups: [
          {
            key: 'g1',
            label: 'G1',
            fields: [fieldWithProto],
          },
        ],
      };
      // Should reject because own key/label are missing
      const err = expectError(normalizeSettingsSchema(input));
      expect(err).toBeInstanceOf(ValidationError);
    });

    it('is prototype-safe: handles overridden hasOwnProperty property', () => {
      const poisoned = {
        hasOwnProperty: 'broken',
        groups: [
          {
            hasOwnProperty: 123,
            key: 'g1',
            label: 'G1',
            fields: [
              {
                hasOwnProperty: null,
                key: 'f1',
                type: 'text',
                label: 'F1',
              },
            ],
          },
        ],
      };
      expect(() => {
        const val = expectOk(normalizeSettingsSchema(poisoned));
        expect(val.groups[0].fields[0].key).toBe('f1');
      }).not.toThrow();
    });
  });

  describe('Contract types and Full scenario', () => {
    it('satisfies NormalizedSettingsSchema, SettingsGroup, and SettingsField interfaces', () => {
      const field: SettingsField = {
        key: 'f1',
        type: 'text',
        label: 'Field 1',
        required: true,
        description: 'desc',
        options: [{ value: 'v', label: 'l' }],
      };
      const group: SettingsGroup = {
        key: 'g1',
        label: 'Group 1',
        fields: [field],
      };
      const schema: NormalizedSettingsSchema = {
        groups: [group],
      };
      expect(schema.groups[0].fields[0].key).toBe('f1');
    });

    it('validates a complete realistic settings schema matching docs/109 §4', () => {
      const realisticSchema = {
        groups: [
          {
            key: 'channels',
            label: 'Каналы',
            fields: [
              {
                key: 'default_signature',
                type: 'text',
                label: 'Подпись по умолчанию',
                description: 'Добавляется в конец каждого исходящего сообщения',
                required: false,
              },
              {
                key: 'auto_assign',
                type: 'boolean',
                label: 'Автоназначение ответственного',
                required: true,
              },
              {
                key: 'delivery_mode',
                type: 'select',
                label: 'Режим доставки',
                required: true,
                options: [
                  { value: 'immediate', label: 'Немедленно' },
                  { value: 'batched', label: 'Пакетный' },
                ],
              },
            ],
          },
          {
            key: 'limits',
            label: 'Лимиты и пороги',
            fields: [
              {
                key: 'max_messages_per_day',
                type: 'integer',
                label: 'Максимум сообщений в день',
              },
              {
                key: 'min_deposit_amount',
                type: 'money',
                label: 'Минимальный депозит',
              },
              {
                key: 'notification_targets',
                type: 'multiselect',
                label: 'Получатели уведомлений',
                options: [
                  { value: 'email', label: 'Email' },
                  { value: 'sms', label: 'SMS' },
                  { value: 'telegram', label: 'Telegram' },
                ],
              },
              {
                key: 'custom_config',
                type: 'json',
                label: 'Пользовательская конфигурация',
              },
            ],
          },
        ],
      };

      const val = expectOk(normalizeSettingsSchema(realisticSchema));
      expect(val.groups).toHaveLength(2);
      expect(val.groups[0].key).toBe('channels');
      expect(val.groups[0].fields).toHaveLength(3);
      expect(val.groups[1].key).toBe('limits');
      expect(val.groups[1].fields).toHaveLength(4);
      expect(val.groups[1].fields[0].required).toBe(false);
    });
  });
});
