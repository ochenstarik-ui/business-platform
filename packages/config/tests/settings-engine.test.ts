import { describe, it, expect } from 'vitest';
import { isOk, isErr, ValidationError } from '@krona/core';
import type { Result } from '@krona/core';
import {
  createSettingsEngine,
  type SettingsEngine,
  type SettingsValue,
  type NormalizedSettingsSchema,
} from '../src/index.js';

describe('FND-CFG-6 — createSettingsEngine', () => {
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

  const validRawSchema = {
    groups: [
      {
        key: 'general',
        label: 'General Settings',
        fields: [
          { key: 'site_title', type: 'text', label: 'Site Title', required: true },
          { key: 'site_desc', type: 'text', label: 'Site Description', required: false },
          { key: 'dark_mode', type: 'boolean', label: 'Dark Mode', required: false },
          { key: 'max_users', type: 'integer', label: 'Max Users', required: true },
          { key: 'subscription_fee', type: 'money', label: 'Fee', required: false },
          {
            key: 'theme',
            type: 'select',
            label: 'Theme',
            required: true,
            options: [
              { value: 'light', label: 'Light' },
              { value: 'dark', label: 'Dark' },
            ],
          },
          {
            key: 'features',
            type: 'multiselect',
            label: 'Features',
            required: false,
            options: [
              { value: 'audit', label: 'Audit' },
              { value: 'billing', label: 'Billing' },
            ],
          },
        ],
      },
    ],
  };

  const schemaWithoutRequiredText = {
    groups: [
      {
        key: 'defaults_only',
        label: 'Defaults Group',
        fields: [
          { key: 'auto_renew', type: 'boolean', label: 'Auto Renew', required: false },
          { key: 'item_limit', type: 'integer', label: 'Item Limit', required: true },
          { key: 'cost', type: 'money', label: 'Cost', required: false },
          {
            key: 'status',
            type: 'select',
            label: 'Status',
            required: true,
            options: [
              { value: 'active', label: 'Active' },
              { value: 'paused', label: 'Paused' },
            ],
          },
          { key: 'optional_desc', type: 'text', label: 'Desc', required: false },
        ],
      },
    ],
  };

  describe('Surface & exports', () => {
    it('exports createSettingsEngine as a function', () => {
      expect(typeof createSettingsEngine).toBe('function');
    });

    it('type coverage for SettingsEngine, SettingsValue, NormalizedSettingsSchema', () => {
      const valStr: SettingsValue = 'minor_cents_1000';
      const valBool: SettingsValue = true;
      const valArr: SettingsValue = ['a', 'b'];
      expect(typeof valStr).toBe('string');
      expect(typeof valBool).toBe('boolean');
      expect(Array.isArray(valArr)).toBe(true);

      const engine: SettingsEngine = {
        schema: { groups: [] },
        defaults: () => ({ ok: true, value: {} }),
        accept: () => ({ ok: true, value: {} }),
        changes: () => ({ ok: true, value: { changes: [] } }),
        store: () => ({ ok: true, value: '{}' }),
        load: () => ({ ok: true, value: {} }),
      };
      const schema: NormalizedSettingsSchema = engine.schema;
      expect(schema.groups).toEqual([]);
    });

    it('returns frozen SettingsEngine object with all required properties', () => {
      const engine = expectOk(createSettingsEngine(validRawSchema));
      expect(Object.isFrozen(engine)).toBe(true);
      expect(typeof engine.schema).toBe('object');
      expect(typeof engine.defaults).toBe('function');
      expect(typeof engine.accept).toBe('function');
      expect(typeof engine.changes).toBe('function');
      expect(typeof engine.store).toBe('function');
      expect(typeof engine.load).toBe('function');
    });
  });

  describe('Requirement 1 & 7: Schema normalization & one-time processing', () => {
    it('normalizes valid schema and provides access to normalized schema', () => {
      const engine = expectOk(createSettingsEngine(validRawSchema));
      expect(engine.schema.groups).toHaveLength(1);
      expect(engine.schema.groups[0].key).toBe('general');
      expect(engine.schema.groups[0].fields).toHaveLength(7);
    });

    it('returns error directly from normalizeSettingsSchema for invalid schema', () => {
      const invalidSchemas = [
        null,
        undefined,
        123,
        'not a schema',
        [],
        {},
        { groups: 'invalid' },
        { groups: [{ key: '' }] },
        { groups: [{ key: 'g1', label: 'G', fields: [{ key: 'f1', type: 'unsupported_type' }] }] },
      ];

      for (const invalid of invalidSchemas) {
        const err = expectError(createSettingsEngine(invalid));
        const details = getDetails(err);
        expect(details.field).toBeDefined();
        expect(details.reason).toBeDefined();
      }
    });

    it('normalizes schema once; mutating input rawSchema does not affect engine behavior', () => {
      const rawMutable = JSON.parse(JSON.stringify(validRawSchema));
      const engine = expectOk(createSettingsEngine(rawMutable));

      rawMutable.groups[0].key = 'mutated_key';
      rawMutable.groups[0].fields.push({
        key: 'injected_field',
        type: 'text',
        label: 'Injected',
        required: false,
      });

      expect(engine.schema.groups[0].key).toBe('general');
      expect(engine.schema.groups[0].fields).toHaveLength(7);

      const err = expectError(engine.accept({
        site_title: 'Title',
        injected_field: 'bad',
      }));
      expect(getDetails(err).reason).toBe('unknown_key');
    });
  });

  describe('Requirement 2: defaults()', () => {
    it('returns defaults via applySettingsDefaults(schema, {})', () => {
      const engine = expectOk(createSettingsEngine(validRawSchema));
      const defs = expectOk(engine.defaults());

      expect(defs.dark_mode).toBe(false);
      expect(defs.max_users).toBe('0');
      expect(defs.subscription_fee).toBe('0');
      expect(defs.theme).toBe('light');
      expect(defs.features).toEqual([]);
      expect(defs.site_desc).toBe('');
      // Required text field without default is omitted from defaults
      expect(Object.prototype.hasOwnProperty.call(defs, 'site_title')).toBe(false);
    });

    it('defaults() on schema without required text fields passes accept', () => {
      const engine = expectOk(createSettingsEngine(schemaWithoutRequiredText));
      const defs = expectOk(engine.defaults());
      const accepted = expectOk(engine.accept(defs));
      expect(accepted).toEqual(defs);
    });

    it('calling defaults() multiple times returns fresh objects that can be used safely', () => {
      const engine = expectOk(createSettingsEngine(validRawSchema));
      const defs1 = expectOk(engine.defaults());
      const defs2 = expectOk(engine.defaults());
      expect(defs1).toEqual(defs2);
    });
  });

  describe('Requirement 3: accept(incoming)', () => {
    it('fills in missing defaults and validates complete record', () => {
      const engine = expectOk(createSettingsEngine(validRawSchema));
      const result = expectOk(engine.accept({
        site_title: 'My Custom Title',
      }));

      expect(result.site_title).toBe('My Custom Title');
      expect(result.site_desc).toBe('');
      expect(result.dark_mode).toBe(false);
      expect(result.max_users).toBe('0');
      expect(result.subscription_fee).toBe('0');
      expect(result.theme).toBe('light');
      expect(result.features).toEqual([]);
    });

    it('accepts incoming with overrides for defaulted fields', () => {
      const engine = expectOk(createSettingsEngine(validRawSchema));
      const result = expectOk(engine.accept({
        site_title: 'Custom Title',
        site_desc: 'Custom Desc',
        dark_mode: true,
        max_users: '500',
        subscription_fee: '9900',
        theme: 'dark',
        features: ['audit', 'billing'],
      }));

      expect(result.site_title).toBe('Custom Title');
      expect(result.site_desc).toBe('Custom Desc');
      expect(result.dark_mode).toBe(true);
      expect(result.max_users).toBe('500');
      expect(result.subscription_fee).toBe('9900');
      expect(result.theme).toBe('dark');
      expect(result.features).toEqual(['audit', 'billing']);
    });

    it('returns unknown_key error when incoming contains an unconfigured key', () => {
      const engine = expectOk(createSettingsEngine(validRawSchema));
      const err = expectError(engine.accept({
        site_title: 'Valid',
        unrecognized_param: 'unexpected',
      }));

      const details = getDetails(err);
      expect(details.reason).toBe('unknown_key');
      expect(details.field).toBe('unrecognized_param');
    });

    it('returns required error when required text field without default is missing or empty', () => {
      const engine = expectOk(createSettingsEngine(validRawSchema));
      const err = expectError(engine.accept({}));

      const details = getDetails(err);
      expect(details.reason).toBe('required');
      expect(details.field).toBe('site_title');
    });

    it('returns validation error for invalid field type (e.g. non-boolean for boolean field)', () => {
      const engine = expectOk(createSettingsEngine(validRawSchema));
      const err = expectError(engine.accept({
        site_title: 'Valid',
        dark_mode: 'yes',
      }));

      const details = getDetails(err);
      expect(details.field).toBe('dark_mode');
    });

    it('does not mutate incoming object', () => {
      const engine = expectOk(createSettingsEngine(validRawSchema));
      const incoming = Object.freeze({ site_title: 'Protected Title' });
      expect(() => engine.accept(incoming)).not.toThrow();
      expectOk(engine.accept(incoming));
      expect(incoming.site_title).toBe('Protected Title');
    });

    it('handles non-object garbage inputs safely without throw', () => {
      const engine = expectOk(createSettingsEngine(validRawSchema));
      for (const garbage of [null, undefined, 123, 'string', [], true, NaN]) {
        const err = expectError(engine.accept(garbage));
        expect(err).toBeInstanceOf(ValidationError);
      }
    });

    it('does not reflect sensitive values in error details', () => {
      const secretSchema = {
        groups: [
          {
            key: 'auth',
            label: 'Auth',
            fields: [
              { key: 'api_token', type: 'text', label: 'API Token', required: true },
            ],
          },
        ],
      };
      const engine = expectOk(createSettingsEngine(secretSchema));
      const secretValue = 'super_secret_bearer_token_xyz123';
      const err = expectError(engine.accept({
        api_token: secretValue,
        secret_unknown_key: 'confidential_password',
      }));

      const strErr = JSON.stringify(err);
      expect(strErr).not.toContain('confidential_password');
      expect(strErr).not.toContain(secretValue);
    });
  });

  describe('Requirement 4: changes(previous, next)', () => {
    it('calls diffSettingsValues and detects added, changed, removed keys', () => {
      const engine = expectOk(createSettingsEngine(validRawSchema));
      const previous = {
        site_title: 'Old Title',
        site_desc: 'Old Desc',
        dark_mode: false,
      };
      const next = {
        site_title: 'New Title',
        dark_mode: false,
        extra_key: 'new_val',
      };

      const diffResult = expectOk(engine.changes(previous, next)) as {
        changes: Array<{ key: string; change: string }>;
      };

      expect(diffResult).toBeDefined();
      expect(Array.isArray(diffResult.changes)).toBe(true);

      const changeMap = new Map(diffResult.changes.map((c) => [c.key, c.change]));
      expect(changeMap.get('site_title')).toBe('changed');
      expect(changeMap.get('site_desc')).toBe('removed');
      expect(changeMap.get('extra_key')).toBe('added');
      expect(changeMap.has('dark_mode')).toBe(false);
    });

    it('changes result contains only keys and change kind, NO values', () => {
      const engine = expectOk(createSettingsEngine(validRawSchema));
      const previous = { token: 'old_secret_token_123' };
      const next = { token: 'new_secret_token_456' };

      const diffResult = expectOk(engine.changes(previous, next)) as {
        changes: Array<Record<string, unknown>>;
      };

      for (const item of diffResult.changes) {
        expect(item).toHaveProperty('key');
        expect(item).toHaveProperty('change');
        expect(item).not.toHaveProperty('value');
        expect(item).not.toHaveProperty('oldValue');
        expect(item).not.toHaveProperty('newValue');
        expect(item).not.toHaveProperty('previousValue');
        expect(item).not.toHaveProperty('nextValue');
      }

      const str = JSON.stringify(diffResult);
      expect(str).not.toContain('old_secret_token_123');
      expect(str).not.toContain('new_secret_token_456');
    });

    it('handles garbage inputs to changes safely without throw', () => {
      const engine = expectOk(createSettingsEngine(validRawSchema));
      for (const [p, n] of [
        [null, {}],
        [{}, null],
        [undefined, undefined],
        [123, 'str'],
        [[], {}],
      ]) {
        const err = expectError(engine.changes(p, n));
        expect(err).toBeInstanceOf(ValidationError);
      }
    });

    it('does not mutate previous or next objects in changes()', () => {
      const engine = expectOk(createSettingsEngine(validRawSchema));
      const prev = Object.freeze({ key1: 'val1' });
      const next = Object.freeze({ key1: 'val2' });
      expect(() => engine.changes(prev, next)).not.toThrow();
    });
  });

  describe('Requirement 5: store(values) and load(raw)', () => {
    it('store serializes values into JSON string and load deserializes it back', () => {
      const engine = expectOk(createSettingsEngine(validRawSchema));
      const values: Record<string, SettingsValue> = {
        site_title: 'Demo Store',
        dark_mode: true,
        max_users: '100',
        features: ['audit'],
      };

      const stored = expectOk(engine.store(values));
      expect(typeof stored).toBe('string');

      const loaded = expectOk(engine.load(stored));
      expect(loaded).toEqual(values);
    });

    it('handles garbage inputs to store without throw', () => {
      const engine = expectOk(createSettingsEngine(validRawSchema));
      for (const garbage of [null, undefined, 123, 'str', []]) {
        const err = expectError(engine.store(garbage));
        expect(err).toBeInstanceOf(ValidationError);
      }
    });

    it('handles garbage inputs to load without throw', () => {
      const engine = expectOk(createSettingsEngine(validRawSchema));
      for (const garbage of [null, undefined, 123, '{broken_json', '', []]) {
        const err = expectError(engine.load(garbage));
        expect(err).toBeInstanceOf(ValidationError);
      }
    });
  });

  describe('Requirement 6: Roundtrip invariant load(store(accept(x))) === accept(x)', () => {
    it('satisfies load(store(accept(x))) === accept(x) with all supported field types', () => {
      const engine = expectOk(createSettingsEngine(validRawSchema));
      const incoming = {
        site_title: 'End-to-End Store Test',
        site_desc: 'Custom Description For Invariant',
        dark_mode: true,
        max_users: '999999999999999',
        subscription_fee: '123456789',
        theme: 'dark',
        features: ['audit', 'billing'],
      };

      const accepted = expectOk(engine.accept(incoming));
      const stored = expectOk(engine.store(accepted));
      const loaded = expectOk(engine.load(stored));

      expect(loaded).toEqual(accepted);
    });

    it('satisfies invariant on minimal input with defaults applied', () => {
      const engine = expectOk(createSettingsEngine(validRawSchema));
      const accepted = expectOk(engine.accept({ site_title: 'Minimal' }));
      const stored = expectOk(engine.store(accepted));
      const loaded = expectOk(engine.load(stored));

      expect(loaded).toEqual(accepted);
    });
  });

  describe('Requirement 9 & 10: Money & Integer as strings, prototype safety', () => {
    it('money and integers remain string minor units throughout accept, defaults, load', () => {
      const engine = expectOk(createSettingsEngine(validRawSchema));
      const accepted = expectOk(engine.accept({
        site_title: 'String Minor Units',
        max_users: '9007199254740993',
        subscription_fee: '100000000000',
      }));

      expect(typeof accepted.max_users).toBe('string');
      expect(typeof accepted.subscription_fee).toBe('string');
      expect(accepted.max_users).toBe('9007199254740993');
      expect(accepted.subscription_fee).toBe('100000000000');

      const stored = expectOk(engine.store(accepted));
      const loaded = expectOk(engine.load(stored));

      expect(typeof loaded.max_users).toBe('string');
      expect(typeof loaded.subscription_fee).toBe('string');
      expect(loaded.max_users).toBe('9007199254740993');
      expect(loaded.subscription_fee).toBe('100000000000');
    });

    it('protects against prototype pollution attempts in schema, accept, changes', () => {
      const engine = expectOk(createSettingsEngine(validRawSchema));

      const proto = { polluted: 'yes' };
      const prev = Object.create(proto);
      prev.site_title = 'Clean';
      const next = Object.create(proto);
      next.site_title = 'Clean';

      const diff = expectOk(engine.changes(prev, next)) as { changes: unknown[] };
      expect(({} as Record<string, unknown>).polluted).toBeUndefined();
      expect(diff.changes).toEqual([]);

      const incoming = Object.create(proto);
      incoming.site_title = 'Title';
      const accepted = expectOk(engine.accept(incoming));
      expect(({} as Record<string, unknown>).polluted).toBeUndefined();
      expect(accepted.site_title).toBe('Title');
    });
  });
});
