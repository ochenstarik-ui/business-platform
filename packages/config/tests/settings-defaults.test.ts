import { describe, it, expect } from 'vitest';
import { isOk, isErr, ValidationError } from '@krona/core';
import type { Result } from '@krona/core';
import {
  extractSettingsDefaults,
  applySettingsDefaults,
  validateSettingsValues,
  isUnsafeKey,
  type SettingsValue,
  type NormalizedSettingsSchema,
} from '../src/index.js';

describe('FND-CFG-5 — extractSettingsDefaults / applySettingsDefaults', () => {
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

  function getDetails(err: ValidationError): { field?: string; reason?: string; [k: string]: unknown } {
    const errRecord = err as unknown as Record<string, unknown>;
    const details = (err.details ?? errRecord) as Record<string, unknown>;
    return {
      field: (details.field ?? errRecord.field) as string | undefined,
      reason: (details.reason ?? errRecord.reason) as string | undefined,
      ...details,
    };
  }

  const sampleAllOptionalSchema: NormalizedSettingsSchema = {
    groups: [
      {
        key: 'general',
        label: 'General',
        fields: [
          { key: 'site_title', type: 'text', label: 'Site Title', required: false },
          { key: 'max_retries', type: 'integer', label: 'Max Retries', required: false },
          { key: 'default_fee', type: 'money', label: 'Default Fee', required: false },
          { key: 'enable_notify', type: 'boolean', label: 'Enable Notify', required: false },
          { key: 'start_date', type: 'date', label: 'Start Date', required: false },
          { key: 'scheduled_at', type: 'datetime', label: 'Scheduled At', required: false },
          {
            key: 'theme',
            type: 'select',
            label: 'Theme',
            required: false,
            options: [
              { value: 'light', label: 'Light' },
              { value: 'dark', label: 'Dark' },
            ],
          },
          {
            key: 'tags',
            type: 'multiselect',
            label: 'Tags',
            required: false,
            options: [
              { value: 'urgent', label: 'Urgent' },
              { value: 'internal', label: 'Internal' },
            ],
          },
          { key: 'raw_config', type: 'json', label: 'Raw Config', required: false },
        ],
      },
    ],
  };

  const sampleAllRequiredSchema: NormalizedSettingsSchema = {
    groups: [
      {
        key: 'mandatory',
        label: 'Mandatory Settings',
        fields: [
          { key: 'tenant_name', type: 'text', label: 'Tenant Name', required: true },
          { key: 'quota', type: 'integer', label: 'Quota', required: true },
          { key: 'monthly_price', type: 'money', label: 'Monthly Price', required: true },
          { key: 'is_active', type: 'boolean', label: 'Is Active', required: true },
          { key: 'expiry_date', type: 'date', label: 'Expiry Date', required: true },
          { key: 'published_at', type: 'datetime', label: 'Published At', required: true },
          {
            key: 'currency',
            type: 'select',
            label: 'Currency',
            required: true,
            options: [
              { value: 'RUB', label: 'Russian Ruble' },
              { value: 'USD', label: 'US Dollar' },
            ],
          },
          {
            key: 'categories',
            type: 'multiselect',
            label: 'Categories',
            required: true,
            options: [
              { value: 'retail', label: 'Retail' },
              { value: 'wholesale', label: 'Wholesale' },
            ],
          },
          { key: 'policy', type: 'json', label: 'Policy', required: true },
        ],
      },
    ],
  };

  describe('Surface & exports', () => {
    it('exports extractSettingsDefaults as a function', () => {
      expect(typeof extractSettingsDefaults).toBe('function');
    });

    it('exports applySettingsDefaults as a function', () => {
      expect(typeof applySettingsDefaults).toBe('function');
    });

    it('supports SettingsValue type variants', () => {
      const str: SettingsValue = 'hello';
      const bool: SettingsValue = true;
      const arr: SettingsValue = ['a', 'b'];
      expect(typeof str).toBe('string');
      expect(typeof bool).toBe('boolean');
      expect(Array.isArray(arr)).toBe(true);
    });
  });

  describe('Requirement 1: Schema validation', () => {
    it('extractSettingsDefaults: returns err(field: "schema", reason: "invalid_type") for non-objects', () => {
      for (const invalid of [null, undefined, 123, 'str', true, false, 0n, Symbol('schema')]) {
        const err = expectError(extractSettingsDefaults(invalid));
        const details = getDetails(err);
        expect(details.field).toBe('schema');
        expect(details.reason).toBe('invalid_type');
      }
    });

    it('extractSettingsDefaults: returns err(field: "schema", reason: "invalid_type") for arrays', () => {
      const err = expectError(extractSettingsDefaults([]));
      const details = getDetails(err);
      expect(details.field).toBe('schema');
      expect(details.reason).toBe('invalid_type');
    });

    it('extractSettingsDefaults: returns err(field: "schema", reason: "invalid_type") when groups is missing or not an array', () => {
      for (const invalid of [{}, { groups: null }, { groups: 'groups' }, { groups: 123 }, { groups: {} }]) {
        const err = expectError(extractSettingsDefaults(invalid));
        const details = getDetails(err);
        expect(details.field).toBe('schema');
        expect(details.reason).toBe('invalid_type');
      }
    });

    it('applySettingsDefaults: returns err(field: "schema", reason: "invalid_type") for invalid schema', () => {
      for (const invalid of [null, undefined, 42, 'str', [], {}, { groups: null }]) {
        const err = expectError(applySettingsDefaults(invalid, {}));
        const details = getDetails(err);
        expect(details.field).toBe('schema');
        expect(details.reason).toBe('invalid_type');
      }
    });
  });

  describe('Requirement 2: Default values table & key omission for required text/dates', () => {
    it('produces valid defaults for all optional fields per the rule table', () => {
      const defaults = expectOk(extractSettingsDefaults(sampleAllOptionalSchema));

      expect(defaults.site_title).toBe('');
      expect(defaults.max_retries).toBe('0');
      expect(defaults.default_fee).toBe('0');
      expect(defaults.enable_notify).toBe(false);
      expect(defaults.start_date).toBe('');
      expect(defaults.scheduled_at).toBe('');
      expect(defaults.theme).toBe('light'); // first option
      expect(defaults.tags).toEqual([]);
      expect(defaults.raw_config).toBe('{}');
    });

    it('omits required text, date, and datetime fields from defaults', () => {
      const defaults = expectOk(extractSettingsDefaults(sampleAllRequiredSchema));

      // Key must be omitted (not present as own property)
      expect(Object.prototype.hasOwnProperty.call(defaults, 'tenant_name')).toBe(false);
      expect(Object.prototype.hasOwnProperty.call(defaults, 'expiry_date')).toBe(false);
      expect(Object.prototype.hasOwnProperty.call(defaults, 'published_at')).toBe(false);

      // Other required fields MUST have valid defaults per table
      expect(defaults.quota).toBe('0');
      expect(defaults.monthly_price).toBe('0');
      expect(defaults.is_active).toBe(false);
      expect(defaults.currency).toBe('RUB'); // first option
      expect(defaults.categories).toEqual([]);
      expect(defaults.policy).toBe('{}');
    });

    it('returns err(field: <key>, reason: "missing_options") when select field has no options', () => {
      const schemaNoOptions = {
        groups: [
          {
            key: 'g1',
            label: 'G1',
            fields: [
              { key: 'bad_select', type: 'select', label: 'Bad Select', required: false, options: [] },
            ],
          },
        ],
      };

      const err1 = expectError(extractSettingsDefaults(schemaNoOptions));
      const details1 = getDetails(err1);
      expect(details1.field).toBe('bad_select');
      expect(details1.reason).toBe('missing_options');

      const schemaUndefinedOptions = {
        groups: [
          {
            key: 'g1',
            label: 'G1',
            fields: [
              { key: 'missing_opts', type: 'select', label: 'Missing', required: true },
            ],
          },
        ],
      };

      const err2 = expectError(extractSettingsDefaults(schemaUndefinedOptions));
      const details2 = getDetails(err2);
      expect(details2.field).toBe('missing_opts');
      expect(details2.reason).toBe('missing_options');
    });

    it('traverses all groups in order and collects fields across multiple groups', () => {
      const multiGroupSchema: NormalizedSettingsSchema = {
        groups: [
          {
            key: 'group_a',
            label: 'Group A',
            fields: [
              { key: 'a_field', type: 'text', label: 'A', required: false },
              { key: 'b_field', type: 'boolean', label: 'B', required: false },
            ],
          },
          {
            key: 'group_b',
            label: 'Group B',
            fields: [
              { key: 'c_field', type: 'money', label: 'C', required: false },
              { key: 'd_field', type: 'integer', label: 'D', required: false },
            ],
          },
        ],
      };

      const defaults = expectOk(extractSettingsDefaults(multiGroupSchema));
      expect(defaults.a_field).toBe('');
      expect(defaults.b_field).toBe(false);
      expect(defaults.c_field).toBe('0');
      expect(defaults.d_field).toBe('0');
    });
  });

  describe('Requirement 3: Numbers and money are strictly strings of minor units', () => {
    it('returns string "0" for integer and money, never number 0', () => {
      const defaults = expectOk(extractSettingsDefaults(sampleAllOptionalSchema));

      expect(typeof defaults.max_retries).toBe('string');
      expect(defaults.max_retries).toBe('0');
      expect(defaults.max_retries).not.toBe(0);

      expect(typeof defaults.default_fee).toBe('string');
      expect(defaults.default_fee).toBe('0');
      expect(defaults.default_fee).not.toBe(0);
    });
  });

  describe('Requirement 4: applySettingsDefaults(schema, provided)', () => {
    it('returns err(field: "provided", reason: "invalid_type") when provided is not a plain object', () => {
      for (const invalid of [null, undefined, 123, 'string', true, false, [], 42n, Symbol('val')]) {
        const err = expectError(applySettingsDefaults(sampleAllOptionalSchema, invalid));
        const details = getDetails(err);
        expect(details.field).toBe('provided');
        expect(details.reason).toBe('invalid_type');
      }
    });

    it('returns err(field: <key>, reason: "unknown_key") when provided contains a key not in schema', () => {
      const err = expectError(
        applySettingsDefaults(sampleAllOptionalSchema, {
          site_title: 'Valid Title',
          unrecognized_param: 'some_value',
        }),
      );
      const details = getDetails(err);
      expect(details.field).toBe('unrecognized_param');
      expect(details.reason).toBe('unknown_key');
    });

    it('preserves provided values as-is and fills missing ones from defaults', () => {
      const provided = {
        site_title: 'Custom Brand',
        enable_notify: true,
        default_fee: '5000',
        tags: ['urgent'],
      };

      const res = expectOk(applySettingsDefaults(sampleAllOptionalSchema, provided));

      // Provided values preserved
      expect(res.site_title).toBe('Custom Brand');
      expect(res.enable_notify).toBe(true);
      expect(res.default_fee).toBe('5000');
      expect(res.tags).toEqual(['urgent']);

      // Missing values populated from defaults
      expect(res.max_retries).toBe('0');
      expect(res.start_date).toBe('');
      expect(res.scheduled_at).toBe('');
      expect(res.theme).toBe('light');
      expect(res.raw_config).toBe('{}');
    });

    it('preserves provided values for required fields that would otherwise be omitted', () => {
      const provided = {
        tenant_name: 'Acme Corp',
        expiry_date: '2027-12-31',
        published_at: '2026-09-13T12:00:00Z',
      };

      const res = expectOk(applySettingsDefaults(sampleAllRequiredSchema, provided));

      // User-supplied required fields are kept
      expect(res.tenant_name).toBe('Acme Corp');
      expect(res.expiry_date).toBe('2027-12-31');
      expect(res.published_at).toBe('2026-09-13T12:00:00Z');

      // Other required fields are populated from defaults
      expect(res.quota).toBe('0');
      expect(res.monthly_price).toBe('0');
      expect(res.is_active).toBe(false);
      expect(res.currency).toBe('RUB');
      expect(res.categories).toEqual([]);
      expect(res.policy).toBe('{}');
    });

    it('when provided is empty object {}, populates defaults and leaves required text/dates omitted', () => {
      const res = expectOk(applySettingsDefaults(sampleAllRequiredSchema, {}));

      expect(Object.prototype.hasOwnProperty.call(res, 'tenant_name')).toBe(false);
      expect(Object.prototype.hasOwnProperty.call(res, 'expiry_date')).toBe(false);
      expect(Object.prototype.hasOwnProperty.call(res, 'published_at')).toBe(false);

      expect(res.quota).toBe('0');
      expect(res.monthly_price).toBe('0');
      expect(res.is_active).toBe(false);
      expect(res.currency).toBe('RUB');
      expect(res.categories).toEqual([]);
      expect(res.policy).toBe('{}');
    });

    it('returns err(field: <key>, reason: "missing_options") when select in schema has no options in applySettingsDefaults', () => {
      const schemaNoOpts = {
        groups: [
          {
            key: 'g',
            label: 'G',
            fields: [
              { key: 'select_bad', type: 'select', label: 'Bad', required: false, options: [] },
            ],
          },
        ],
      };

      const err = expectError(applySettingsDefaults(schemaNoOpts, {}));
      const details = getDetails(err);
      expect(details.field).toBe('select_bad');
      expect(details.reason).toBe('missing_options');
    });
  });

  describe('Requirement 5: Deterministic key ordering in result (< and > order)', () => {
    it('orders keys in extractSettingsDefaults in ascending ASCII order', () => {
      const unsortedSchema: NormalizedSettingsSchema = {
        groups: [
          {
            key: 'g1',
            label: 'G1',
            fields: [
              { key: 'z_field', type: 'text', label: 'Z', required: false },
              { key: 'a_field', type: 'boolean', label: 'A', required: false },
              { key: 'm_field', type: 'money', label: 'M', required: false },
              { key: '_alpha', type: 'integer', label: 'Alpha', required: false },
              { key: 'Beta', type: 'json', label: 'Beta', required: false },
            ],
          },
        ],
      };

      const res = expectOk(extractSettingsDefaults(unsortedSchema));
      const actualKeys = Object.keys(res);
      const expectedKeys = [...actualKeys].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
      expect(actualKeys).toEqual(expectedKeys);
    });

    it('orders keys in applySettingsDefaults in ascending ASCII order regardless of provided key order', () => {
      const schema: NormalizedSettingsSchema = {
        groups: [
          {
            key: 'g1',
            label: 'G1',
            fields: [
              { key: 'z_field', type: 'text', label: 'Z', required: false },
              { key: 'a_field', type: 'boolean', label: 'A', required: false },
              { key: 'm_field', type: 'money', label: 'M', required: false },
              { key: 'd_field', type: 'integer', label: 'D', required: false },
            ],
          },
        ],
      };

      // Provided with reverse order
      const provided = {
        z_field: 'custom_z',
        d_field: '100',
        a_field: true,
      };

      const res = expectOk(applySettingsDefaults(schema, provided));
      const actualKeys = Object.keys(res);
      const expectedKeys = [...actualKeys].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
      expect(actualKeys).toEqual(expectedKeys);
      expect(actualKeys).toEqual(['a_field', 'd_field', 'm_field', 'z_field']);
    });
  });

  describe('Requirement 6: Inputs immutability, prototype safety, and result freezing', () => {
    it('does not mutate schema or provided inputs (verified with Object.freeze)', () => {
      const frozenSchema: NormalizedSettingsSchema = Object.freeze({
        groups: Object.freeze([
          Object.freeze({
            key: 'g1',
            label: 'G1',
            fields: Object.freeze([
              Object.freeze({ key: 'title', type: 'text' as const, label: 'Title', required: false }),
              Object.freeze({ key: 'flag', type: 'boolean' as const, label: 'Flag', required: false }),
            ]),
          }),
        ]),
      });

      const frozenProvided = Object.freeze({
        title: 'Immutable Title',
      });

      expect(() => extractSettingsDefaults(frozenSchema)).not.toThrow();
      expect(() => applySettingsDefaults(frozenSchema, frozenProvided)).not.toThrow();
    });

    it('result object is frozen for both extractSettingsDefaults and applySettingsDefaults', () => {
      const defaults = expectOk(extractSettingsDefaults(sampleAllOptionalSchema));
      expect(Object.isFrozen(defaults)).toBe(true);

      const applied = expectOk(applySettingsDefaults(sampleAllOptionalSchema, { site_title: 'Test' }));
      expect(Object.isFrozen(applied)).toBe(true);
    });

    it('handles Object.create(null) cleanly for provided values without prototype collision', () => {
      const cleanProvided = Object.create(null) as Record<string, unknown>;
      cleanProvided.site_title = 'Clean Object';

      const res = expectOk(applySettingsDefaults(sampleAllOptionalSchema, cleanProvided));
      expect(res.site_title).toBe('Clean Object');
    });

    it('ignores inherited prototype properties on provided', () => {
      const proto = { evil_inherited_key: 'malicious' };
      const providedWithProto = Object.create(proto) as Record<string, unknown>;
      providedWithProto.site_title = 'Safe Title';

      // If it checked inherited keys, it would fail with unknown_key for 'evil_inherited_key'
      const res = expectOk(applySettingsDefaults(sampleAllOptionalSchema, providedWithProto));
      expect(res.site_title).toBe('Safe Title');
      expect(Object.prototype.hasOwnProperty.call(res, 'evil_inherited_key')).toBe(false);
    });

    it('does not pollute Object.prototype', () => {
      const schema: NormalizedSettingsSchema = {
        groups: [
          {
            key: 'g',
            label: 'G',
            fields: [{ key: 'regular', type: 'text', label: 'R', required: false }],
          },
        ],
      };

      const res = expectOk(extractSettingsDefaults(schema));
      expect(res.regular).toBe('');
      expect((Object.prototype as Record<string, unknown>).regular).toBeUndefined();
      expect((Object.prototype as Record<string, unknown>).polluted).toBeUndefined();
    });
  });

  describe('Requirement 7: Result return without throw & no secret reflection in errors', () => {
    it('returns err rather than throwing when an accessor throws', () => {
      const throwingSchema = {
        get groups() {
          throw new Error('Access error');
        },
      };

      const result = extractSettingsDefaults(throwingSchema);
      expect(isErr(result)).toBe(true);
    });

    it('does not reflect raw values or secrets in ValidationError details or message', () => {
      const secretToken = 'SECRET_TOKEN_XYZ_123456789';
      const provided = {
        unknown_secret_field: secretToken,
      };

      const err = expectError(applySettingsDefaults(sampleAllOptionalSchema, provided));
      const details = getDetails(err);
      expect(details.reason).toBe('unknown_key');
      expect(details.field).toBe('unknown_secret_field');

      const serialized = JSON.stringify(err);
      expect(serialized).not.toContain(secretToken);
      expect(err.message).not.toContain(secretToken);
    });
  });

  describe('Requirement 8: End-to-end integration check with validateSettingsValues', () => {
    it('mandatory check 1: schema WITHOUT required text/dates -> applySettingsDefaults(schema, {}) passes validateSettingsValues without errors', () => {
      const defaultsResult = applySettingsDefaults(sampleAllOptionalSchema, {});
      const defaults = expectOk(defaultsResult);

      const valResult = validateSettingsValues(sampleAllOptionalSchema, defaults);
      const val = expectOk(valResult);
      expect(val.values.site_title).toBe('');
      expect(val.values.max_retries).toBe('0');
      expect(val.values.default_fee).toBe('0');
      expect(val.values.enable_notify).toBe(false);
      expect(val.values.start_date).toBe('');
      expect(val.values.scheduled_at).toBe('');
      expect(val.values.theme).toBe('light');
      expect(val.values.tags).toEqual([]);
      expect(val.values.raw_config).toBe('{}');
    });

    it('mandatory check 2: schema WITH required text -> applySettingsDefaults(schema, {}) causes validateSettingsValues to report reason: "required" on that key', () => {
      const schemaWithReqText: NormalizedSettingsSchema = {
        groups: [
          {
            key: 'g1',
            label: 'G1',
            fields: [
              { key: 'req_title', type: 'text', label: 'Required Title', required: true },
              { key: 'opt_flag', type: 'boolean', label: 'Optional Flag', required: false },
            ],
          },
        ],
      };

      const defaultsResult = applySettingsDefaults(schemaWithReqText, {});
      const defaults = expectOk(defaultsResult);

      // Verify req_title was honestly omitted in defaults
      expect(Object.prototype.hasOwnProperty.call(defaults, 'req_title')).toBe(false);
      expect(defaults.opt_flag).toBe(false);

      // validateSettingsValues must reject with reason: "required" on req_title
      const valResult = validateSettingsValues(schemaWithReqText, defaults);
      const err = expectError(valResult);
      const details = getDetails(err);
      expect(details.field).toBe('req_title');
      expect(details.reason).toBe('required');
    });

    it('mandatory check 3: schema WITH required date/datetime -> applySettingsDefaults(schema, {}) causes validateSettingsValues to report reason: "required"', () => {
      const schemaWithReqDate: NormalizedSettingsSchema = {
        groups: [
          {
            key: 'g1',
            label: 'G1',
            fields: [
              { key: 'req_date', type: 'date', label: 'Required Date', required: true },
              { key: 'req_datetime', type: 'datetime', label: 'Required Datetime', required: true },
            ],
          },
        ],
      };

      const defaultsResult = applySettingsDefaults(schemaWithReqDate, {});
      const defaults = expectOk(defaultsResult);

      expect(Object.prototype.hasOwnProperty.call(defaults, 'req_date')).toBe(false);
      expect(Object.prototype.hasOwnProperty.call(defaults, 'req_datetime')).toBe(false);

      const valResult = validateSettingsValues(schemaWithReqDate, defaults);
      const err = expectError(valResult);
      const details = getDetails(err);
      expect(details.reason).toBe('required');
      expect(['req_date', 'req_datetime']).toContain(details.field);
    });

    it('mandatory check 4: when user provides required text and dates, validateSettingsValues succeeds', () => {
      const provided = {
        tenant_name: 'Acme Corporation',
        expiry_date: '2030-01-01',
        published_at: '2026-09-13T10:00:00Z',
      };

      const defaultsResult = applySettingsDefaults(sampleAllRequiredSchema, provided);
      const values = expectOk(defaultsResult);

      const valResult = validateSettingsValues(sampleAllRequiredSchema, values);
      const val = expectOk(valResult);
      expect(val.values.tenant_name).toBe('Acme Corporation');
      expect(val.values.expiry_date).toBe('2030-01-01');
      expect(val.values.published_at).toBe('2026-09-13T10:00:00Z');
      expect(val.values.quota).toBe('0');
      expect(val.values.monthly_price).toBe('0');
      expect(val.values.is_active).toBe(false);
      expect(val.values.currency).toBe('RUB');
      expect(val.values.categories).toEqual([]);
      expect(val.values.policy).toBe('{}');
    });
  });

  describe('Requirement 9: isUnsafeKey prototype pollution guard (FND-CFG-32)', () => {
    it('returns true for prototype pollution dangerous keys: __proto__, constructor, prototype', () => {
      expect(isUnsafeKey('__proto__')).toBe(true);
      expect(isUnsafeKey('constructor')).toBe(true);
      expect(isUnsafeKey('prototype')).toBe(true);
    });

    it('returns false for safe application, configuration, and regular keys', () => {
      expect(isUnsafeKey('site_title')).toBe(false);
      expect(isUnsafeKey('theme')).toBe(false);
      expect(isUnsafeKey('enabled')).toBe(false);
      expect(isUnsafeKey('max_retries')).toBe(false);
      expect(isUnsafeKey('quota')).toBe(false);
      expect(isUnsafeKey('toString')).toBe(false);
      expect(isUnsafeKey('valueOf')).toBe(false);
      expect(isUnsafeKey('hasOwnProperty')).toBe(false);
      expect(isUnsafeKey('')).toBe(false);
      expect(isUnsafeKey('proto')).toBe(false);
      expect(isUnsafeKey('__proto')).toBe(false);
      expect(isUnsafeKey('constructor_name')).toBe(false);
    });
  });
});

