import { describe, it, expect } from 'vitest';
import { isOk, isErr, ValidationError } from '@krona/core';
import type { Result } from '@krona/core';
import {
  validateSettingsValues,
  type ValidatedSettingsValues,
  type NormalizedSettingsSchema,
} from '../src/index.js';

describe('FND-CFG-2 — validateSettingsValues', () => {
  function expectOk(result: Result<ValidatedSettingsValues, ValidationError>): ValidatedSettingsValues {
    expect(isOk(result)).toBe(true);
    if (!isOk(result)) {
      throw new Error(`Expected ok result, got error: ${JSON.stringify(result.error)}`);
    }
    return result.value;
  }

  function expectError(result: Result<ValidatedSettingsValues, ValidationError>): ValidationError {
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

  const sampleSchema: NormalizedSettingsSchema = {
    groups: [
      {
        key: 'general',
        label: 'General Settings',
        fields: [
          { key: 'app_title', type: 'text', label: 'App Title', required: true },
          { key: 'description', type: 'text', label: 'Description', required: false },
          { key: 'max_users', type: 'integer', label: 'Max Users', required: true },
          { key: 'min_amount', type: 'money', label: 'Min Amount', required: true },
          { key: 'dark_mode', type: 'boolean', label: 'Dark Mode', required: true },
          { key: 'launch_date', type: 'date', label: 'Launch Date', required: false },
          { key: 'updated_at', type: 'datetime', label: 'Updated At', required: false },
          {
            key: 'theme',
            type: 'select',
            label: 'Theme',
            required: true,
            options: [
              { value: 'light', label: 'Light' },
              { value: 'dark', label: 'Dark' },
              { value: 'system', label: 'System' },
            ],
          },
          {
            key: 'features',
            type: 'multiselect',
            label: 'Features',
            required: false,
            options: [
              { value: 'analytics', label: 'Analytics' },
              { value: 'notifications', label: 'Notifications' },
              { value: 'billing', label: 'Billing' },
            ],
          },
          { key: 'meta_payload', type: 'json', label: 'Meta Payload', required: false },
        ],
      },
    ],
  };

  describe('Requirement 1: Input type validation & prototype safety', () => {
    it('returns err(field: "values", reason: "invalid_type") for null', () => {
      const err = expectError(validateSettingsValues(sampleSchema, null));
      const details = getDetails(err);
      expect(details.field).toBe('values');
      expect(details.reason).toBe('invalid_type');
    });

    it('returns err(field: "values", reason: "invalid_type") for undefined', () => {
      const err = expectError(validateSettingsValues(sampleSchema, undefined));
      const details = getDetails(err);
      expect(details.field).toBe('values');
      expect(details.reason).toBe('invalid_type');
    });

    it('returns err(field: "values", reason: "invalid_type") for primitives', () => {
      for (const primitive of [123, 0, -5, NaN, Infinity, 'string', true, false, 42n, Symbol('val')]) {
        const err = expectError(validateSettingsValues(sampleSchema, primitive));
        const details = getDetails(err);
        expect(details.field).toBe('values');
        expect(details.reason).toBe('invalid_type');
      }
    });

    it('returns err(field: "values", reason: "invalid_type") for array input', () => {
      const err = expectError(validateSettingsValues(sampleSchema, []));
      const details = getDetails(err);
      expect(details.field).toBe('values');
      expect(details.reason).toBe('invalid_type');
    });

    it('is prototype-safe: ignores inherited properties from prototype', () => {
      const proto = { unknown_proto_field: 'should_be_ignored' };
      const input = Object.create(proto);
      input.app_title = 'My App';
      input.max_users = '100';
      input.min_amount = '500';
      input.dark_mode = true;
      input.theme = 'light';

      const result = expectOk(validateSettingsValues(sampleSchema, input));
      expect(result.values.app_title).toBe('My App');
      expect((result.values as Record<string, unknown>).unknown_proto_field).toBeUndefined();
    });

    it('handles Object.create(null) without failing on hasOwnProperty', () => {
      const input = Object.create(null);
      input.app_title = 'My App';
      input.max_users = '50';
      input.min_amount = '1000';
      input.dark_mode = false;
      input.theme = 'dark';

      const result = expectOk(validateSettingsValues(sampleSchema, input));
      expect(result.values.app_title).toBe('My App');
      expect(result.values.max_users).toBe('50');
    });
  });

  describe('Requirement 2: Keys in schema and required fields', () => {
    it('returns err(field: <key>, reason: "unknown_key") when key is not in schema', () => {
      const input = {
        app_title: 'My App',
        max_users: '100',
        min_amount: '500',
        dark_mode: true,
        theme: 'light',
        extra_unknown_key: 'value',
      };
      const err = expectError(validateSettingsValues(sampleSchema, input));
      const details = getDetails(err);
      expect(details.field).toBe('extra_unknown_key');
      expect(details.reason).toBe('unknown_key');
    });

    it('returns err(field: <key>, reason: "required") when required field is missing', () => {
      const input = {
        // app_title is missing
        max_users: '100',
        min_amount: '500',
        dark_mode: true,
        theme: 'light',
      };
      const err = expectError(validateSettingsValues(sampleSchema, input));
      const details = getDetails(err);
      expect(details.field).toBe('app_title');
      expect(details.reason).toBe('required');
    });

    it('returns err(field: <key>, reason: "required") when required field is explicitly undefined', () => {
      const input = {
        app_title: undefined,
        max_users: '100',
        min_amount: '500',
        dark_mode: true,
        theme: 'light',
      };
      const err = expectError(validateSettingsValues(sampleSchema, input));
      const details = getDetails(err);
      expect(details.field).toBe('app_title');
      expect(details.reason).toBe('required');
    });

    it('allows missing optional fields', () => {
      const input = {
        app_title: 'My App',
        max_users: '10',
        min_amount: '0',
        dark_mode: false,
        theme: 'system',
        // description, launch_date, updated_at, features, meta_payload omitted
      };
      const res = expectOk(validateSettingsValues(sampleSchema, input));
      expect(res.values.app_title).toBe('My App');
      expect(res.values.theme).toBe('system');
    });

    it('succeeds for empty schema with empty input', () => {
      const emptySchema: NormalizedSettingsSchema = { groups: [] };
      const res = expectOk(validateSettingsValues(emptySchema, {}));
      expect(res.values).toEqual({});
    });
  });

  describe('Requirement 3: Field types validation', () => {
    describe('Type: text', () => {
      it('accepts non-empty string for required text', () => {
        const schema: NormalizedSettingsSchema = {
          groups: [{ key: 'g', label: 'G', fields: [{ key: 't', type: 'text', label: 'T', required: true }] }],
        };
        const res = expectOk(validateSettingsValues(schema, { t: 'valid text' }));
        expect(res.values.t).toBe('valid text');
      });

      it('rejects empty string for required text with invalid_value', () => {
        const schema: NormalizedSettingsSchema = {
          groups: [{ key: 'g', label: 'G', fields: [{ key: 't', type: 'text', label: 'T', required: true }] }],
        };
        const err = expectError(validateSettingsValues(schema, { t: '' }));
        const details = getDetails(err);
        expect(details.field).toBe('t');
        expect(details.reason).toBe('invalid_value');
      });

      it('accepts empty string for optional text', () => {
        const schema: NormalizedSettingsSchema = {
          groups: [{ key: 'g', label: 'G', fields: [{ key: 't', type: 'text', label: 'T', required: false }] }],
        };
        const res = expectOk(validateSettingsValues(schema, { t: '' }));
        expect(res.values.t).toBe('');
      });

      it('rejects non-string values for text', () => {
        const schema: NormalizedSettingsSchema = {
          groups: [{ key: 'g', label: 'G', fields: [{ key: 't', type: 'text', label: 'T', required: false }] }],
        };
        for (const bad of [123, true, false, {}, [], null]) {
          const err = expectError(validateSettingsValues(schema, { t: bad }));
          const details = getDetails(err);
          expect(details.field).toBe('t');
          expect(details.reason).toBe('invalid_value');
        }
      });
    });

    describe('Type: integer', () => {
      const intSchema: NormalizedSettingsSchema = {
        groups: [{ key: 'g', label: 'G', fields: [{ key: 'n', type: 'integer', label: 'N', required: true }] }],
      };

      it('accepts integer strings matching ^-?\\d+$', () => {
        for (const validInt of ['0', '1', '-1', '1234567890', '-9876543210']) {
          const res = expectOk(validateSettingsValues(intSchema, { n: validInt }));
          expect(res.values.n).toBe(validInt);
        }
      });

      it('accepts arbitrarily large integer strings without precision loss', () => {
        const huge = '9999999999999999999999999999999999999999999999999999999999999999';
        const res = expectOk(validateSettingsValues(intSchema, { n: huge }));
        expect(res.values.n).toBe(huge);
      });

      it('rejects numbers, floats, plus-signs, spaces, and invalid formats', () => {
        for (const bad of [123, 0, -1, '12.34', '-12.34', '+123', ' 123', '123 ', '1e5', 'abc', '', null, true]) {
          const err = expectError(validateSettingsValues(intSchema, { n: bad }));
          const details = getDetails(err);
          expect(details.field).toBe('n');
          expect(details.reason).toBe('invalid_value');
        }
      });
    });

    describe('Type: money', () => {
      const moneySchema: NormalizedSettingsSchema = {
        groups: [{ key: 'g', label: 'G', fields: [{ key: 'm', type: 'money', label: 'M', required: true }] }],
      };

      it('accepts non-negative integer strings matching ^\\d+$ (minor units)', () => {
        for (const validMoney of ['0', '1', '100', '150000000', '9999999999999999999999999999999999999999']) {
          const res = expectOk(validateSettingsValues(moneySchema, { m: validMoney }));
          expect(res.values.m).toBe(validMoney);
        }
      });

      it('rejects negative numbers, decimals, plus-sign, and non-strings', () => {
        for (const bad of ['-1', '-100', '+100', '100.50', '0.00', 100, 0, -50, '', 'abc', ' 100', null, true]) {
          const err = expectError(validateSettingsValues(moneySchema, { m: bad }));
          const details = getDetails(err);
          expect(details.field).toBe('m');
          expect(details.reason).toBe('invalid_value');
        }
      });
    });

    describe('Type: boolean', () => {
      const boolSchema: NormalizedSettingsSchema = {
        groups: [{ key: 'g', label: 'G', fields: [{ key: 'b', type: 'boolean', label: 'B', required: true }] }],
      };

      it('accepts strictly true and false', () => {
        const resTrue = expectOk(validateSettingsValues(boolSchema, { b: true }));
        expect(resTrue.values.b).toBe(true);

        const resFalse = expectOk(validateSettingsValues(boolSchema, { b: false }));
        expect(resFalse.values.b).toBe(false);
      });

      it('rejects strings, numbers, and null for boolean', () => {
        for (const bad of ['true', 'false', '1', '0', 1, 0, null, undefined, {}, []]) {
          const err = expectError(validateSettingsValues(boolSchema, { b: bad }));
          const details = getDetails(err);
          expect(details.field).toBe('b');
          expect(details.reason).toBe('invalid_value');
        }
      });
    });

    describe('Type: date', () => {
      const dateSchema: NormalizedSettingsSchema = {
        groups: [{ key: 'g', label: 'G', fields: [{ key: 'd', type: 'date', label: 'D', required: true }] }],
      };

      it('accepts dates matching ^\\d{4}-\\d{2}-\\d{2}$', () => {
        for (const validDate of ['2026-09-12', '1999-01-01', '2030-12-31']) {
          const res = expectOk(validateSettingsValues(dateSchema, { d: validDate }));
          expect(res.values.d).toBe(validDate);
        }
      });

      it('rejects invalid date formats', () => {
        for (const bad of ['2026-9-1', '2026/09/12', '12-09-2026', '2026-09-12T00:00:00', 'not-a-date', '', 123, null]) {
          const err = expectError(validateSettingsValues(dateSchema, { d: bad }));
          const details = getDetails(err);
          expect(details.field).toBe('d');
          expect(details.reason).toBe('invalid_value');
        }
      });
    });

    describe('Type: datetime', () => {
      const dtSchema: NormalizedSettingsSchema = {
        groups: [{ key: 'g', label: 'G', fields: [{ key: 'dt', type: 'datetime', label: 'DT', required: true }] }],
      };

      it('accepts ISO datetimes matching ^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}(:\\d{2})?', () => {
        for (const validDt of [
          '2026-09-12T15:30',
          '2026-09-12T15:30:45',
          '2026-09-12T15:30:45Z',
          '2026-09-12T15:30:45.123Z',
          '2026-09-12T15:30:45+03:00',
        ]) {
          const res = expectOk(validateSettingsValues(dtSchema, { dt: validDt }));
          expect(res.values.dt).toBe(validDt);
        }
      });

      it('rejects invalid datetime formats', () => {
        for (const bad of ['2026-09-12 15:30', '2026-09-12', '15:30:00', 'not-datetime', '', 123, null]) {
          const err = expectError(validateSettingsValues(dtSchema, { dt: bad }));
          const details = getDetails(err);
          expect(details.field).toBe('dt');
          expect(details.reason).toBe('invalid_value');
        }
      });
    });

    describe('Type: select', () => {
      const selectSchema: NormalizedSettingsSchema = {
        groups: [
          {
            key: 'g',
            label: 'G',
            fields: [
              {
                key: 'mode',
                type: 'select',
                label: 'Mode',
                required: true,
                options: [
                  { value: 'auto', label: 'Auto' },
                  { value: 'manual', label: 'Manual' },
                ],
              },
            ],
          },
        ],
      };

      it('accepts string present in options', () => {
        const res1 = expectOk(validateSettingsValues(selectSchema, { mode: 'auto' }));
        expect(res1.values.mode).toBe('auto');

        const res2 = expectOk(validateSettingsValues(selectSchema, { mode: 'manual' }));
        expect(res2.values.mode).toBe('manual');
      });

      it('returns value_not_in_options when value is not in options', () => {
        const err = expectError(validateSettingsValues(selectSchema, { mode: 'unknown_mode' }));
        const details = getDetails(err);
        expect(details.field).toBe('mode');
        expect(details.reason).toBe('value_not_in_options');
      });

      it('returns value_not_in_options when value is not a string', () => {
        for (const bad of [123, true, null, ['auto'], {}]) {
          const err = expectError(validateSettingsValues(selectSchema, { mode: bad }));
          const details = getDetails(err);
          expect(details.field).toBe('mode');
          expect(details.reason).toBe('value_not_in_options');
        }
      });
    });

    describe('Type: multiselect', () => {
      const multiSchema: NormalizedSettingsSchema = {
        groups: [
          {
            key: 'g',
            label: 'G',
            fields: [
              {
                key: 'tags',
                type: 'multiselect',
                label: 'Tags',
                required: true,
                options: [
                  { value: 'alpha', label: 'Alpha' },
                  { value: 'beta', label: 'Beta' },
                  { value: 'gamma', label: 'Gamma' },
                ],
              },
            ],
          },
        ],
      };

      it('accepts array of strings from options without duplicates', () => {
        const res1 = expectOk(validateSettingsValues(multiSchema, { tags: ['alpha', 'beta'] }));
        expect(res1.values.tags).toEqual(['alpha', 'beta']);

        const res2 = expectOk(validateSettingsValues(multiSchema, { tags: [] }));
        expect(res2.values.tags).toEqual([]);
      });

      it('returns value_not_in_options when array contains unknown value', () => {
        const err = expectError(validateSettingsValues(multiSchema, { tags: ['alpha', 'delta'] }));
        const details = getDetails(err);
        expect(details.field).toBe('tags');
        expect(details.reason).toBe('value_not_in_options');
      });

      it('returns value_not_in_options when array contains duplicates', () => {
        const err = expectError(validateSettingsValues(multiSchema, { tags: ['alpha', 'beta', 'alpha'] }));
        const details = getDetails(err);
        expect(details.field).toBe('tags');
        expect(details.reason).toBe('value_not_in_options');
      });

      it('returns value_not_in_options when value is not an array', () => {
        for (const bad of ['alpha', 123, true, null, {}]) {
          const err = expectError(validateSettingsValues(multiSchema, { tags: bad }));
          const details = getDetails(err);
          expect(details.field).toBe('tags');
          expect(details.reason).toBe('value_not_in_options');
        }
      });

      it('returns value_not_in_options when array contains non-string elements', () => {
        for (const badArr of [['alpha', 123], [null], [true], [{}]]) {
          const err = expectError(validateSettingsValues(multiSchema, { tags: badArr }));
          const details = getDetails(err);
          expect(details.field).toBe('tags');
          expect(details.reason).toBe('value_not_in_options');
        }
      });
    });

    describe('Type: json', () => {
      const jsonSchema: NormalizedSettingsSchema = {
        groups: [{ key: 'g', label: 'G', fields: [{ key: 'cfg', type: 'json', label: 'Config', required: true }] }],
      };

      it('accepts valid JSON string', () => {
        for (const validJson of [
          '{"key": "val", "arr": [1, 2]}',
          '[1, 2, 3]',
          '"string value"',
          '123',
          'true',
          'null',
        ]) {
          const res = expectOk(validateSettingsValues(jsonSchema, { cfg: validJson }));
          expect(res.values.cfg).toBe(validJson);
        }
      });

      it('returns invalid_json for invalid JSON string without throwing', () => {
        for (const badJson of ['{invalid_json}', '{"unclosed": "string', '', 'undefined', '<html>']) {
          const err = expectError(validateSettingsValues(jsonSchema, { cfg: badJson }));
          const details = getDetails(err);
          expect(details.field).toBe('cfg');
          expect(details.reason).toBe('invalid_json');
        }
      });

      it('returns invalid_json for non-string values', () => {
        for (const nonStr of [{ key: 'val' }, [1, 2], 123, true, null]) {
          const err = expectError(validateSettingsValues(jsonSchema, { cfg: nonStr }));
          const details = getDetails(err);
          expect(details.field).toBe('cfg');
          expect(details.reason).toBe('invalid_json');
        }
      });
    });
  });

  describe('Requirement 4: Result values structure & immutability', () => {
    it('normalizes result: boolean as boolean, multiselect as array, others as strings', () => {
      const input = {
        app_title: 'Title',
        description: 'Desc',
        max_users: '42',
        min_amount: '99',
        dark_mode: true,
        launch_date: '2026-09-12',
        updated_at: '2026-09-12T10:00:00Z',
        theme: 'dark',
        features: ['analytics', 'billing'],
        meta_payload: '{"ok": true}',
      };

      const res = expectOk(validateSettingsValues(sampleSchema, input));
      expect(typeof res.values.app_title).toBe('string');
      expect(typeof res.values.max_users).toBe('string');
      expect(typeof res.values.min_amount).toBe('string');
      expect(typeof res.values.dark_mode).toBe('boolean');
      expect(Array.isArray(res.values.features)).toBe(true);
      expect(typeof res.values.theme).toBe('string');
      expect(typeof res.values.meta_payload).toBe('string');
    });

    it('does not mutate input object or array values', () => {
      const input = Object.freeze({
        app_title: 'Frozen App',
        max_users: '10',
        min_amount: '100',
        dark_mode: false,
        theme: 'light',
        features: Object.freeze(['analytics']) as unknown as string[],
      });

      const res = expectOk(validateSettingsValues(sampleSchema, input));
      expect(res.values.app_title).toBe('Frozen App');
      expect(res.values.features).toEqual(['analytics']);
    });
  });

  describe('Requirement 5: First error and no raw value leaks', () => {
    it('returns the first error encountered', () => {
      const input = {
        app_title: '', // invalid_value (empty text)
        max_users: 'not_number', // also invalid
        min_amount: '-50', // also invalid
        dark_mode: 'yes', // also invalid
        theme: 'invalid_theme', // also invalid
      };

      const err = expectError(validateSettingsValues(sampleSchema, input));
      const details = getDetails(err);
      expect(details.field).toBe('app_title');
      expect(details.reason).toBe('invalid_value');
    });

    it('does not leak raw sensitive values into error details', () => {
      const secretValue = 'SECRET_PASSWORD_12345';
      const schema: NormalizedSettingsSchema = {
        groups: [{ key: 'g', label: 'G', fields: [{ key: 'api_key', type: 'integer', label: 'Key', required: true }] }],
      };

      const err = expectError(validateSettingsValues(schema, { api_key: secretValue }));
      const details = getDetails(err);
      expect(details.field).toBe('api_key');
      expect(details.reason).toBe('invalid_value');

      // Verify no field in details contains secretValue
      for (const val of Object.values(details)) {
        expect(String(val)).not.toContain(secretValue);
      }
      expect(err.message).not.toContain(secretValue);
    });
  });

  describe('Multiple groups handling', () => {
    it('correctly validates fields spread across multiple groups', () => {
      const multiGroupSchema: NormalizedSettingsSchema = {
        groups: [
          {
            key: 'group1',
            label: 'Group 1',
            fields: [{ key: 'f1', type: 'text', label: 'F1', required: true }],
          },
          {
            key: 'group2',
            label: 'Group 2',
            fields: [{ key: 'f2', type: 'boolean', label: 'F2', required: true }],
          },
          {
            key: 'group3',
            label: 'Group 3',
            fields: [{ key: 'f3', type: 'integer', label: 'F3', required: true }],
          },
        ],
      };

      const validRes = expectOk(
        validateSettingsValues(multiGroupSchema, {
          f1: 'hello',
          f2: true,
          f3: '123',
        }),
      );
      expect(validRes.values).toEqual({
        f1: 'hello',
        f2: true,
        f3: '123',
      });

      const errRes = expectError(
        validateSettingsValues(multiGroupSchema, {
          f1: 'hello',
          f2: true,
          f3: 'not_an_int',
        }),
      );
      const details = getDetails(errRes);
      expect(details.field).toBe('f3');
      expect(details.reason).toBe('invalid_value');
    });
  });
});
