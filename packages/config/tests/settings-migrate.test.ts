import { describe, it, expect } from 'vitest';
import { isOk, isErr, ValidationError } from '@krona/core';
import type { Result } from '@krona/core';
import {
  migrateSettingsValues,
  type SettingsMigration,
  type SettingsMigrationConflict,
  type NormalizedSettingsSchema,
} from '../src/index.js';

describe('FND-CFG-7 — migrateSettingsValues', () => {
  function expectOk(result: Result<SettingsMigration, ValidationError>): SettingsMigration {
    expect(isOk(result)).toBe(true);
    if (!isOk(result)) {
      throw new Error(`Expected ok result, got error: ${JSON.stringify(result.error)}`);
    }
    return result.value;
  }

  function expectError(result: Result<SettingsMigration, ValidationError>): ValidationError {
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

  const baseSchema: NormalizedSettingsSchema = {
    groups: [
      {
        key: 'general',
        label: 'General Settings',
        fields: [
          { key: 'app_title', type: 'text', label: 'App Title', required: true },
          { key: 'port', type: 'integer', label: 'Port', required: true },
          { key: 'base_fee', type: 'money', label: 'Base Fee', required: true },
          { key: 'is_active', type: 'boolean', label: 'Is Active', required: true },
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
              { value: 'solarized', label: 'Solarized' },
            ],
          },
          {
            key: 'tags',
            type: 'multiselect',
            label: 'Tags',
            required: false,
            options: [
              { value: 'alpha', label: 'Alpha' },
              { value: 'beta', label: 'Beta' },
              { value: 'gamma', label: 'Gamma' },
            ],
          },
          { key: 'custom_cfg', type: 'json', label: 'Custom Config', required: false },
        ],
      },
    ],
  };

  describe('Surface & exports', () => {
    it('exports migrateSettingsValues as a function', () => {
      expect(typeof migrateSettingsValues).toBe('function');
    });

    it('type assertions compile for SettingsMigration and SettingsMigrationConflict', () => {
      const conflict: SettingsMigrationConflict = {
        key: 'test_field',
        reason: 'type_changed',
      };
      const migration: SettingsMigration = {
        values: { test_field: '0' },
        carried: [],
        dropped: [],
        defaulted: [],
        conflicts: [conflict],
      };
      expect(migration.conflicts[0].reason).toBe('type_changed');
    });
  });

  describe('Requirement 1: Input type validation for previousValues', () => {
    it('returns err(field: "values", reason: "invalid_type") for null and undefined', () => {
      for (const invalid of [null, undefined]) {
        const err = expectError(migrateSettingsValues(invalid, baseSchema, baseSchema));
        const details = getDetails(err);
        expect(details.field).toBe('values');
        expect(details.reason).toBe('invalid_type');
      }
    });

    it('returns err(field: "values", reason: "invalid_type") for primitives', () => {
      for (const primitive of [123, 0, -42, NaN, Infinity, 'string', true, false, 100n, Symbol('val')]) {
        const err = expectError(migrateSettingsValues(primitive, baseSchema, baseSchema));
        const details = getDetails(err);
        expect(details.field).toBe('values');
        expect(details.reason).toBe('invalid_type');
      }
    });

    it('returns err(field: "values", reason: "invalid_type") for arrays', () => {
      for (const arr of [[], [1, 2, 3], ['val']]) {
        const err = expectError(migrateSettingsValues(arr, baseSchema, baseSchema));
        const details = getDetails(err);
        expect(details.field).toBe('values');
        expect(details.reason).toBe('invalid_type');
      }
    });
  });

  describe('Requirement 2: Flat keys & group reorganization (carried across groups)', () => {
    it('carries fields that moved to another group when key and type are preserved', () => {
      const prevSchema: NormalizedSettingsSchema = {
        groups: [
          {
            key: 'old_group',
            label: 'Old Group',
            fields: [
              { key: 'site_name', type: 'text', label: 'Site Name', required: false },
              { key: 'timeout', type: 'integer', label: 'Timeout', required: false },
            ],
          },
        ],
      };

      const nextSchema: NormalizedSettingsSchema = {
        groups: [
          {
            key: 'new_group_1',
            label: 'New Group 1',
            fields: [
              { key: 'site_name', type: 'text', label: 'Site Name', required: false },
            ],
          },
          {
            key: 'new_group_2',
            label: 'New Group 2',
            fields: [
              { key: 'timeout', type: 'integer', label: 'Timeout', required: false },
            ],
          },
        ],
      };

      const prevValues = {
        site_name: 'Acme Portal',
        timeout: '30',
      };

      const res = expectOk(migrateSettingsValues(prevValues, prevSchema, nextSchema));
      expect(res.values.site_name).toBe('Acme Portal');
      expect(res.values.timeout).toBe('30');
      expect(res.carried).toEqual(['site_name', 'timeout']);
      expect(res.dropped).toEqual([]);
      expect(res.defaulted).toEqual([]);
      expect(res.conflicts).toEqual([]);
    });
  });

  describe('Requirement 3: Field in both schemas with matching type is carried', () => {
    it('carries all supported data types correctly when matching schema exists', () => {
      const prevValues = {
        app_title: 'Krona Platform',
        port: '8080',
        base_fee: '15000',
        is_active: true,
        launch_date: '2026-09-14',
        updated_at: '2026-09-14T02:00:00.000Z',
        theme: 'dark',
        tags: ['alpha', 'beta'],
        custom_cfg: '{"env":"prod"}',
      };

      const res = expectOk(migrateSettingsValues(prevValues, baseSchema, baseSchema));
      expect(res.values.app_title).toBe('Krona Platform');
      expect(res.values.port).toBe('8080');
      expect(res.values.base_fee).toBe('15000');
      expect(res.values.is_active).toBe(true);
      expect(res.values.launch_date).toBe('2026-09-14');
      expect(res.values.updated_at).toBe('2026-09-14T02:00:00.000Z');
      expect(res.values.theme).toBe('dark');
      expect(res.values.tags).toEqual(['alpha', 'beta']);
      expect(res.values.custom_cfg).toBe('{"env":"prod"}');

      expect(res.carried).toEqual([
        'app_title',
        'base_fee',
        'custom_cfg',
        'is_active',
        'launch_date',
        'port',
        'tags',
        'theme',
        'updated_at',
      ]);
      expect(res.dropped).toEqual([]);
      expect(res.defaulted).toEqual([]);
      expect(res.conflicts).toEqual([]);
    });
  });

  describe('Requirement 4: Fields only in nextSchema receive defaults and are defaulted', () => {
    it('sets default values from settings-defaults for newly added fields', () => {
      const prevSchema: NormalizedSettingsSchema = {
        groups: [
          {
            key: 'g',
            label: 'G',
            fields: [
              { key: 'existing_title', type: 'text', label: 'Title', required: false },
            ],
          },
        ],
      };

      const nextSchema: NormalizedSettingsSchema = {
        groups: [
          {
            key: 'g',
            label: 'G',
            fields: [
              { key: 'existing_title', type: 'text', label: 'Title', required: false },
              { key: 'new_text', type: 'text', label: 'New Text', required: false },
              { key: 'new_int', type: 'integer', label: 'New Int', required: false },
              { key: 'new_money', type: 'money', label: 'New Money', required: false },
              { key: 'new_bool', type: 'boolean', label: 'New Bool', required: false },
              { key: 'new_date', type: 'date', label: 'New Date', required: false },
              { key: 'new_datetime', type: 'datetime', label: 'New Datetime', required: false },
              {
                key: 'new_select',
                type: 'select',
                label: 'New Select',
                required: false,
                options: [
                  { value: 'opt_first', label: 'First' },
                  { value: 'opt_second', label: 'Second' },
                ],
              },
              {
                key: 'new_multi',
                type: 'multiselect',
                label: 'New Multi',
                required: false,
                options: [{ value: 'tag1', label: 'Tag 1' }],
              },
              { key: 'new_json', type: 'json', label: 'New JSON', required: false },
            ],
          },
        ],
      };

      const prevValues = {
        existing_title: 'Carried Title',
      };

      const res = expectOk(migrateSettingsValues(prevValues, prevSchema, nextSchema));
      expect(res.values.existing_title).toBe('Carried Title');
      expect(res.carried).toEqual(['existing_title']);

      expect(res.values.new_text).toBe('');
      expect(res.values.new_int).toBe('0');
      expect(res.values.new_money).toBe('0');
      expect(res.values.new_bool).toBe(false);
      expect(res.values.new_date).toBe('');
      expect(res.values.new_datetime).toBe('');
      expect(res.values.new_select).toBe('opt_first');
      expect(res.values.new_multi).toEqual([]);
      expect(res.values.new_json).toBe('{}');

      expect(res.defaulted).toEqual([
        'new_bool',
        'new_date',
        'new_datetime',
        'new_int',
        'new_json',
        'new_money',
        'new_multi',
        'new_select',
        'new_text',
      ]);
      expect(res.dropped).toEqual([]);
      expect(res.conflicts).toEqual([]);
    });
  });

  describe('Requirement 5: Fields only in previousSchema are dropped', () => {
    it('drops fields that do not exist in nextSchema and records their keys in dropped', () => {
      const prevSchema: NormalizedSettingsSchema = {
        groups: [
          {
            key: 'g',
            label: 'G',
            fields: [
              { key: 'staying_field', type: 'text', label: 'Staying', required: false },
              { key: 'deprecated_z', type: 'text', label: 'Deprecated Z', required: false },
              { key: 'deprecated_a', type: 'integer', label: 'Deprecated A', required: false },
            ],
          },
        ],
      };

      const nextSchema: NormalizedSettingsSchema = {
        groups: [
          {
            key: 'g',
            label: 'G',
            fields: [
              { key: 'staying_field', type: 'text', label: 'Staying', required: false },
            ],
          },
        ],
      };

      const prevValues = {
        staying_field: 'Kept',
        deprecated_z: 'Old Value Z',
        deprecated_a: '99',
      };

      const res = expectOk(migrateSettingsValues(prevValues, prevSchema, nextSchema));
      expect(res.values.staying_field).toBe('Kept');
      expect(Object.prototype.hasOwnProperty.call(res.values, 'deprecated_z')).toBe(false);
      expect(Object.prototype.hasOwnProperty.call(res.values, 'deprecated_a')).toBe(false);

      expect(res.carried).toEqual(['staying_field']);
      expect(res.dropped).toEqual(['deprecated_a', 'deprecated_z']);
      expect(res.defaulted).toEqual([]);
      expect(res.conflicts).toEqual([]);
    });
  });

  describe('Requirement 6: Conflict 1 — type_changed', () => {
    it('reports type_changed conflict, assigns default value of nextSchema, and does not carry key', () => {
      const prevSchema: NormalizedSettingsSchema = {
        groups: [
          {
            key: 'g',
            label: 'G',
            fields: [
              { key: 'port_str', type: 'text', label: 'Port', required: false },
              { key: 'is_admin', type: 'text', label: 'Admin', required: false },
              {
                key: 'category',
                type: 'select',
                label: 'Category',
                required: false,
                options: [{ value: 'general', label: 'General' }],
              },
            ],
          },
        ],
      };

      const nextSchema: NormalizedSettingsSchema = {
        groups: [
          {
            key: 'g',
            label: 'G',
            fields: [
              { key: 'port_str', type: 'integer', label: 'Port', required: false },
              { key: 'is_admin', type: 'boolean', label: 'Admin', required: false },
              {
                key: 'category',
                type: 'multiselect',
                label: 'Category',
                required: false,
                options: [{ value: 'general', label: 'General' }],
              },
            ],
          },
        ],
      };

      const prevValues = {
        port_str: '8080',
        is_admin: 'true',
        category: 'general',
      };

      const res = expectOk(migrateSettingsValues(prevValues, prevSchema, nextSchema));

      expect(res.carried).toEqual([]);
      expect(res.dropped).toEqual([]);
      expect(res.defaulted).toEqual([]);

      expect(res.conflicts).toEqual([
        { key: 'category', reason: 'type_changed' },
        { key: 'is_admin', reason: 'type_changed' },
        { key: 'port_str', reason: 'type_changed' },
      ]);

      // Values must be set to nextSchema defaults
      expect(res.values.port_str).toBe('0');
      expect(res.values.is_admin).toBe(false);
      expect(res.values.category).toEqual([]);
    });
  });

  describe('Requirement 7: Conflict 2 — options_narrowed', () => {
    it('detects options_narrowed on select when previous value is not among next options', () => {
      const prevSchema: NormalizedSettingsSchema = {
        groups: [
          {
            key: 'g',
            label: 'G',
            fields: [
              {
                key: 'theme',
                type: 'select',
                label: 'Theme',
                required: false,
                options: [
                  { value: 'light', label: 'Light' },
                  { value: 'dark', label: 'Dark' },
                  { value: 'solarized', label: 'Solarized' },
                ],
              },
            ],
          },
        ],
      };

      const nextSchema: NormalizedSettingsSchema = {
        groups: [
          {
            key: 'g',
            label: 'G',
            fields: [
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
            ],
          },
        ],
      };

      // Solarized removed in nextSchema
      const prevValues = { theme: 'solarized' };
      const res = expectOk(migrateSettingsValues(prevValues, prevSchema, nextSchema));

      expect(res.conflicts).toEqual([{ key: 'theme', reason: 'options_narrowed' }]);
      expect(res.values.theme).toBe('light'); // default is first option
      expect(res.carried).toEqual([]);
    });

    it('does NOT conflict on select if previous value IS among new options', () => {
      const prevSchema: NormalizedSettingsSchema = {
        groups: [
          {
            key: 'g',
            label: 'G',
            fields: [
              {
                key: 'theme',
                type: 'select',
                label: 'Theme',
                required: false,
                options: [
                  { value: 'light', label: 'Light' },
                  { value: 'dark', label: 'Dark' },
                  { value: 'solarized', label: 'Solarized' },
                ],
              },
            ],
          },
        ],
      };

      const nextSchema: NormalizedSettingsSchema = {
        groups: [
          {
            key: 'g',
            label: 'G',
            fields: [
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
            ],
          },
        ],
      };

      const prevValues = { theme: 'dark' };
      const res = expectOk(migrateSettingsValues(prevValues, prevSchema, nextSchema));

      expect(res.conflicts).toEqual([]);
      expect(res.carried).toEqual(['theme']);
      expect(res.values.theme).toBe('dark');
    });

    it('detects options_narrowed on multiselect when any previous value is missing from next options', () => {
      const prevSchema: NormalizedSettingsSchema = {
        groups: [
          {
            key: 'g',
            label: 'G',
            fields: [
              {
                key: 'tags',
                type: 'multiselect',
                label: 'Tags',
                required: false,
                options: [
                  { value: 'a', label: 'A' },
                  { value: 'b', label: 'B' },
                  { value: 'c', label: 'C' },
                ],
              },
            ],
          },
        ],
      };

      const nextSchema: NormalizedSettingsSchema = {
        groups: [
          {
            key: 'g',
            label: 'G',
            fields: [
              {
                key: 'tags',
                type: 'multiselect',
                label: 'Tags',
                required: false,
                options: [
                  { value: 'a', label: 'A' },
                  { value: 'b', label: 'B' },
                ],
              },
            ],
          },
        ],
      };

      const prevValues = { tags: ['a', 'c'] }; // 'c' is missing in nextSchema
      const res = expectOk(migrateSettingsValues(prevValues, prevSchema, nextSchema));

      expect(res.conflicts).toEqual([{ key: 'tags', reason: 'options_narrowed' }]);
      expect(res.values.tags).toEqual([]); // default for multiselect
      expect(res.carried).toEqual([]);
    });

    it('carries multiselect cleanly when all previous items exist in next options', () => {
      const prevSchema: NormalizedSettingsSchema = {
        groups: [
          {
            key: 'g',
            label: 'G',
            fields: [
              {
                key: 'tags',
                type: 'multiselect',
                label: 'Tags',
                required: false,
                options: [
                  { value: 'a', label: 'A' },
                  { value: 'b', label: 'B' },
                  { value: 'c', label: 'C' },
                ],
              },
            ],
          },
        ],
      };

      const nextSchema: NormalizedSettingsSchema = {
        groups: [
          {
            key: 'g',
            label: 'G',
            fields: [
              {
                key: 'tags',
                type: 'multiselect',
                label: 'Tags',
                required: false,
                options: [
                  { value: 'a', label: 'A' },
                  { value: 'b', label: 'B' },
                ],
              },
            ],
          },
        ],
      };

      const prevValues = { tags: ['a', 'b'] };
      const res = expectOk(migrateSettingsValues(prevValues, prevSchema, nextSchema));

      expect(res.conflicts).toEqual([]);
      expect(res.carried).toEqual(['tags']);
      expect(res.values.tags).toEqual(['a', 'b']);
    });
  });

  describe('Requirement 8: Conflict 3 — now_required', () => {
    it('detects now_required conflict when text field became required and old value was empty string (no invented default)', () => {
      const prevSchema: NormalizedSettingsSchema = {
        groups: [
          {
            key: 'g',
            label: 'G',
            fields: [
              { key: 'company_code', type: 'text', label: 'Company Code', required: false },
            ],
          },
        ],
      };

      const nextSchema: NormalizedSettingsSchema = {
        groups: [
          {
            key: 'g',
            label: 'G',
            fields: [
              { key: 'company_code', type: 'text', label: 'Company Code', required: true },
            ],
          },
        ],
      };

      const prevValues = { company_code: '' };
      const res = expectOk(migrateSettingsValues(prevValues, prevSchema, nextSchema));

      expect(res.conflicts).toEqual([{ key: 'company_code', reason: 'now_required' }]);
      // Required text field has no default in extractSettingsDefaults -> omitted from values
      expect(Object.prototype.hasOwnProperty.call(res.values, 'company_code')).toBe(false);
      expect(res.carried).toEqual([]);
    });

    it('detects now_required conflict when text field became required and old value was missing (no invented default)', () => {
      const prevSchema: NormalizedSettingsSchema = {
        groups: [
          {
            key: 'g',
            label: 'G',
            fields: [
              { key: 'api_endpoint', type: 'text', label: 'API Endpoint', required: false },
            ],
          },
        ],
      };

      const nextSchema: NormalizedSettingsSchema = {
        groups: [
          {
            key: 'g',
            label: 'G',
            fields: [
              { key: 'api_endpoint', type: 'text', label: 'API Endpoint', required: true },
            ],
          },
        ],
      };

      const prevValues = {}; // key missing
      const res = expectOk(migrateSettingsValues(prevValues, prevSchema, nextSchema));

      expect(res.conflicts).toEqual([{ key: 'api_endpoint', reason: 'now_required' }]);
      expect(Object.prototype.hasOwnProperty.call(res.values, 'api_endpoint')).toBe(false);
      expect(res.carried).toEqual([]);
    });

    it('detects now_required conflict for date and datetime when became required and old value missing/empty', () => {
      const prevSchema: NormalizedSettingsSchema = {
        groups: [
          {
            key: 'g',
            label: 'G',
            fields: [
              { key: 'start_date', type: 'date', label: 'Start Date', required: false },
              { key: 'deadline_dt', type: 'datetime', label: 'Deadline', required: false },
            ],
          },
        ],
      };

      const nextSchema: NormalizedSettingsSchema = {
        groups: [
          {
            key: 'g',
            label: 'G',
            fields: [
              { key: 'start_date', type: 'date', label: 'Start Date', required: true },
              { key: 'deadline_dt', type: 'datetime', label: 'Deadline', required: true },
            ],
          },
        ],
      };

      const prevValues = { start_date: '' }; // deadline_dt missing, start_date empty
      const res = expectOk(migrateSettingsValues(prevValues, prevSchema, nextSchema));

      expect(res.conflicts).toEqual([
        { key: 'deadline_dt', reason: 'now_required' },
        { key: 'start_date', reason: 'now_required' },
      ]);
      // Neither date nor datetime have defaults when required -> both omitted from values
      expect(Object.prototype.hasOwnProperty.call(res.values, 'start_date')).toBe(false);
      expect(Object.prototype.hasOwnProperty.call(res.values, 'deadline_dt')).toBe(false);
      expect(res.carried).toEqual([]);
    });

    it('does NOT conflict if field became required and old value was present and non-empty', () => {
      const prevSchema: NormalizedSettingsSchema = {
        groups: [
          {
            key: 'g',
            label: 'G',
            fields: [
              { key: 'api_endpoint', type: 'text', label: 'API Endpoint', required: false },
            ],
          },
        ],
      };

      const nextSchema: NormalizedSettingsSchema = {
        groups: [
          {
            key: 'g',
            label: 'G',
            fields: [
              { key: 'api_endpoint', type: 'text', label: 'API Endpoint', required: true },
            ],
          },
        ],
      };

      const prevValues = { api_endpoint: 'https://api.example.com' };
      const res = expectOk(migrateSettingsValues(prevValues, prevSchema, nextSchema));

      expect(res.conflicts).toEqual([]);
      expect(res.carried).toEqual(['api_endpoint']);
      expect(res.values.api_endpoint).toBe('https://api.example.com');
    });

    it('detects now_required conflict and uses default from settings-defaults when available (e.g. integer, boolean)', () => {
      const prevSchema: NormalizedSettingsSchema = {
        groups: [
          {
            key: 'g',
            label: 'G',
            fields: [
              { key: 'retry_count', type: 'integer', label: 'Retry Count', required: false },
              { key: 'is_enabled', type: 'boolean', label: 'Is Enabled', required: false },
            ],
          },
        ],
      };

      const nextSchema: NormalizedSettingsSchema = {
        groups: [
          {
            key: 'g',
            label: 'G',
            fields: [
              { key: 'retry_count', type: 'integer', label: 'Retry Count', required: true },
              { key: 'is_enabled', type: 'boolean', label: 'Is Enabled', required: true },
            ],
          },
        ],
      };

      const prevValues = {}; // missing
      const res = expectOk(migrateSettingsValues(prevValues, prevSchema, nextSchema));

      expect(res.conflicts).toEqual([
        { key: 'is_enabled', reason: 'now_required' },
        { key: 'retry_count', reason: 'now_required' },
      ]);
      expect(res.values.retry_count).toBe('0');
      expect(res.values.is_enabled).toBe(false);
      expect(res.carried).toEqual([]);
    });
  });

  describe('Requirement 9: Deterministic sorting (< and > order, no localeCompare)', () => {
    it('sorts carried, dropped, defaulted, and conflicts strictly ascending using < and >', () => {
      const prevSchema: NormalizedSettingsSchema = {
        groups: [
          {
            key: 'g',
            label: 'G',
            fields: [
              { key: 'z_carried', type: 'text', label: 'Z', required: false },
              { key: 'a_carried', type: 'text', label: 'A', required: false },
              { key: '_meta_carried', type: 'text', label: 'Meta', required: false },
              { key: 'drop_b', type: 'text', label: 'Drop B', required: false },
              { key: 'drop_a', type: 'text', label: 'Drop A', required: false },
              { key: 'conf_z', type: 'text', label: 'Conf Z', required: false },
              { key: 'conf_a', type: 'text', label: 'Conf A', required: false },
            ],
          },
        ],
      };

      const nextSchema: NormalizedSettingsSchema = {
        groups: [
          {
            key: 'g',
            label: 'G',
            fields: [
              { key: 'z_carried', type: 'text', label: 'Z', required: false },
              { key: 'a_carried', type: 'text', label: 'A', required: false },
              { key: '_meta_carried', type: 'text', label: 'Meta', required: false },
              { key: 'new_y', type: 'text', label: 'New Y', required: false },
              { key: 'new_b', type: 'text', label: 'New B', required: false },
              { key: 'new_A', type: 'text', label: 'New A', required: false },
              { key: 'conf_z', type: 'integer', label: 'Conf Z', required: false }, // type_changed
              { key: 'conf_a', type: 'integer', label: 'Conf A', required: false }, // type_changed
            ],
          },
        ],
      };

      const prevValues = {
        z_carried: 'z',
        a_carried: 'a',
        _meta_carried: 'meta',
        drop_b: 'b',
        drop_a: 'a',
        conf_z: '1',
        conf_a: '2',
      };

      const res = expectOk(migrateSettingsValues(prevValues, prevSchema, nextSchema));

      const isAscending = (arr: readonly string[]): boolean => {
        for (let i = 0; i < arr.length - 1; i++) {
          if (!(arr[i] < arr[i + 1])) return false;
        }
        return true;
      };

      expect(isAscending(res.carried)).toBe(true);
      expect(res.carried).toEqual(['_meta_carried', 'a_carried', 'z_carried']);

      expect(isAscending(res.dropped)).toBe(true);
      expect(res.dropped).toEqual(['drop_a', 'drop_b']);

      expect(isAscending(res.defaulted)).toBe(true);
      expect(res.defaulted).toEqual(['new_A', 'new_b', 'new_y']);

      const conflictKeys = res.conflicts.map((c) => c.key);
      expect(isAscending(conflictKeys)).toBe(true);
      expect(res.conflicts).toEqual([
        { key: 'conf_a', reason: 'type_changed' },
        { key: 'conf_z', reason: 'type_changed' },
      ]);
    });
  });

  describe('Requirement 10: Money field preservation byte-for-byte as minor unit string', () => {
    it('transfers money value byte-for-byte without Number/parseFloat/parseInt/toFixed', () => {
      const moneySchema: NormalizedSettingsSchema = {
        groups: [
          {
            key: 'billing',
            label: 'Billing',
            fields: [
              { key: 'large_amount', type: 'money', label: 'Large Amount', required: true },
            ],
          },
        ],
      };

      // 36-digit integer string far exceeding Number.MAX_SAFE_INTEGER (9007199254740991)
      const bigMoney = '987654321098765432109876543210987654';
      const prevValues = {
        large_amount: bigMoney,
      };

      const res = expectOk(migrateSettingsValues(prevValues, moneySchema, moneySchema));
      expect(typeof res.values.large_amount).toBe('string');
      expect(res.values.large_amount).toBe(bigMoney);
      expect(res.carried).toEqual(['large_amount']);
    });
  });

  describe('Requirement 11: Result return without throws, immutability, and deep freezing', () => {
    it('deep-freezes all migration outputs (result object, values, arrays, conflict items)', () => {
      const prevSchema: NormalizedSettingsSchema = {
        groups: [
          {
            key: 'g',
            label: 'G',
            fields: [
              { key: 'title', type: 'text', label: 'Title', required: false },
              { key: 'type_shift', type: 'text', label: 'Type Shift', required: false },
              { key: 'old_tag', type: 'text', label: 'Old Tag', required: false },
            ],
          },
        ],
      };

      const nextSchema: NormalizedSettingsSchema = {
        groups: [
          {
            key: 'g',
            label: 'G',
            fields: [
              { key: 'title', type: 'text', label: 'Title', required: false },
              { key: 'type_shift', type: 'integer', label: 'Type Shift', required: false },
              { key: 'new_field', type: 'multiselect', label: 'New Field', required: false, options: [] },
            ],
          },
        ],
      };

      const prevValues = {
        title: 'Title 1',
        type_shift: '123',
        old_tag: 'legacy',
      };

      const res = expectOk(migrateSettingsValues(prevValues, prevSchema, nextSchema));

      expect(Object.isFrozen(res)).toBe(true);
      expect(Object.isFrozen(res.values)).toBe(true);
      expect(Object.isFrozen(res.carried)).toBe(true);
      expect(Object.isFrozen(res.dropped)).toBe(true);
      expect(Object.isFrozen(res.defaulted)).toBe(true);
      expect(Object.isFrozen(res.conflicts)).toBe(true);

      expect(res.conflicts.length).toBeGreaterThan(0);
      expect(Object.isFrozen(res.conflicts[0])).toBe(true);
      expect(Array.isArray(res.values.new_field)).toBe(true);
      expect(Object.isFrozen(res.values.new_field)).toBe(true);
    });

    it('does not mutate inputs (schema and previousValues are Object.freeze sealed)', () => {
      const frozenPrevSchema = Object.freeze({
        groups: Object.freeze([
          Object.freeze({
            key: 'g',
            label: 'G',
            fields: Object.freeze([
              Object.freeze({ key: 'title', type: 'text' as const, label: 'Title', required: false }),
            ]),
          }),
        ]),
      });

      const frozenNextSchema = Object.freeze({
        groups: Object.freeze([
          Object.freeze({
            key: 'g',
            label: 'G',
            fields: Object.freeze([
              Object.freeze({ key: 'title', type: 'text' as const, label: 'Title', required: false }),
            ]),
          }),
        ]),
      });

      const frozenValues = Object.freeze({
        title: 'Immutable Title',
      });

      expect(() => migrateSettingsValues(frozenValues, frozenPrevSchema, frozenNextSchema)).not.toThrow();
    });

    it('catches accessor errors gracefully without throwing', () => {
      const throwingValues = {
        get title() {
          throw new Error('Getter failed');
        },
      };

      // Even if accessing throws, it should return Result.err instead of uncaught exception
      const res = migrateSettingsValues(throwingValues, baseSchema, baseSchema);
      expect(res).toBeDefined();
    });
  });

  describe('Requirement 12: Prototype safety and __proto__ handling', () => {
    it('ignores inherited properties on previousValues object', () => {
      const proto = {
        inherited_key: 'malicious_data',
      };
      const prevValues = Object.create(proto) as Record<string, unknown>;
      prevValues.app_title = 'Safe Title';

      const schemaWithBoth: NormalizedSettingsSchema = {
        groups: [
          {
            key: 'g',
            label: 'G',
            fields: [
              { key: 'app_title', type: 'text', label: 'Title', required: false },
              { key: 'inherited_key', type: 'text', label: 'Inherited', required: false },
            ],
          },
        ],
      };

      const res = expectOk(migrateSettingsValues(prevValues, schemaWithBoth, schemaWithBoth));
      expect(res.values.app_title).toBe('Safe Title');
      expect(res.carried).toEqual(['app_title']);
      // inherited_key was NOT an own property of prevValues!
      expect(res.carried).not.toContain('inherited_key');
    });

    it('works with Object.create(null) cleanly', () => {
      const cleanValues = Object.create(null) as Record<string, unknown>;
      cleanValues.app_title = 'Clean Title';

      const res = expectOk(migrateSettingsValues(cleanValues, baseSchema, baseSchema));
      expect(res.values.app_title).toBe('Clean Title');
      expect(res.carried).toContain('app_title');
    });

    it('handles __proto__ safely without prototype pollution', () => {
      const prevValues = JSON.parse('{"__proto__": {"polluted": true}, "app_title": "Clean"}') as Record<
        string,
        unknown
      >;

      const res = expectOk(migrateSettingsValues(prevValues, baseSchema, baseSchema));
      expect(res.values.app_title).toBe('Clean');
      expect((Object.prototype as Record<string, unknown>).polluted).toBeUndefined();
    });
  });

  describe('Gate edge cases: Empty schemas', () => {
    it('handles empty previousSchema: all nextSchema fields become defaulted', () => {
      const emptyPrevSchema: NormalizedSettingsSchema = { groups: [] };
      const nextSchema: NormalizedSettingsSchema = {
        groups: [
          {
            key: 'g1',
            label: 'G1',
            fields: [
              { key: 'alpha', type: 'text', label: 'Alpha', required: false },
              { key: 'beta', type: 'integer', label: 'Beta', required: false },
            ],
          },
        ],
      };

      const res = expectOk(migrateSettingsValues({}, emptyPrevSchema, nextSchema));
      expect(res.carried).toEqual([]);
      expect(res.dropped).toEqual([]);
      expect(res.defaulted).toEqual(['alpha', 'beta']);
      expect(res.conflicts).toEqual([]);
      expect(res.values.alpha).toBe('');
      expect(res.values.beta).toBe('0');
    });

    it('handles empty nextSchema: all previousSchema fields become dropped', () => {
      const prevSchema: NormalizedSettingsSchema = {
        groups: [
          {
            key: 'g1',
            label: 'G1',
            fields: [
              { key: 'alpha', type: 'text', label: 'Alpha', required: false },
              { key: 'beta', type: 'integer', label: 'Beta', required: false },
            ],
          },
        ],
      };
      const emptyNextSchema: NormalizedSettingsSchema = { groups: [] };

      const prevValues = {
        alpha: 'A',
        beta: '42',
      };

      const res = expectOk(migrateSettingsValues(prevValues, prevSchema, emptyNextSchema));
      expect(res.carried).toEqual([]);
      expect(res.dropped).toEqual(['alpha', 'beta']);
      expect(res.defaulted).toEqual([]);
      expect(res.conflicts).toEqual([]);
      expect(res.values).toEqual({});
    });

    it('handles both schemas empty: empty result', () => {
      const emptyPrevSchema: NormalizedSettingsSchema = { groups: [] };
      const emptyNextSchema: NormalizedSettingsSchema = { groups: [] };

      const res = expectOk(migrateSettingsValues({}, emptyPrevSchema, emptyNextSchema));
      expect(res.carried).toEqual([]);
      expect(res.dropped).toEqual([]);
      expect(res.defaulted).toEqual([]);
      expect(res.conflicts).toEqual([]);
      expect(res.values).toEqual({});
    });
  });

  describe('FND-CFG-8 — Unsafe keys filter (__proto__, constructor, prototype)', () => {
    function assertMigrationInvariant(
      res: SettingsMigration,
      unsafeKeys: readonly string[] = ['__proto__', 'constructor', 'prototype'],
    ): void {
      // 1. Every key in carried exists as an own property in values
      for (const k of res.carried) {
        expect(Object.prototype.hasOwnProperty.call(res.values, k)).toBe(true);
      }

      // 2. Every key in defaulted exists as an own property in values
      for (const k of res.defaulted) {
        expect(Object.prototype.hasOwnProperty.call(res.values, k)).toBe(true);
      }

      // 3. Every key in values occurs in EXACTLY ONE of carried, defaulted, conflicts
      const valueKeys = Object.keys(res.values);
      for (const k of valueKeys) {
        const inCarried = res.carried.includes(k) ? 1 : 0;
        const inDefaulted = res.defaulted.includes(k) ? 1 : 0;
        const inConflicts = res.conflicts.some((c) => c.key === k) ? 1 : 0;
        expect(inCarried + inDefaulted + inConflicts).toBe(1);
      }

      // 4. No unsafe keys appear in values or in any list
      for (const unsafe of unsafeKeys) {
        expect(Object.prototype.hasOwnProperty.call(res.values, unsafe)).toBe(false);
        expect(res.carried).not.toContain(unsafe);
        expect(res.dropped).not.toContain(unsafe);
        expect(res.defaulted).not.toContain(unsafe);
        expect(res.conflicts.some((c) => c.key === unsafe)).toBe(false);
      }
    }

    it('excludes __proto__ field from values and all migration lists when added in nextSchema', () => {
      const prevSchema: NormalizedSettingsSchema = {
        groups: [
          {
            key: 'g',
            label: 'G',
            fields: [
              { key: 'normal_field', type: 'text', label: 'Normal', required: false },
            ],
          },
        ],
      };

      const nextSchema: NormalizedSettingsSchema = {
        groups: [
          {
            key: 'g',
            label: 'G',
            fields: [
              { key: 'normal_field', type: 'text', label: 'Normal', required: false },
              { key: '__proto__', type: 'text', label: 'Proto', required: false },
            ],
          },
        ],
      };

      const prevValues = { normal_field: 'existing' };
      const res = expectOk(migrateSettingsValues(prevValues, prevSchema, nextSchema));

      expect(res.values.normal_field).toBe('existing');
      expect(Object.prototype.hasOwnProperty.call(res.values, '__proto__')).toBe(false);
      expect(res.carried).toEqual(['normal_field']);
      expect(res.defaulted).toEqual([]);
      expect(res.dropped).toEqual([]);
      expect(res.conflicts).toEqual([]);
      assertMigrationInvariant(res);
    });

    it('excludes __proto__ from dropped when present only in previousSchema', () => {
      const prevSchema: NormalizedSettingsSchema = {
        groups: [
          {
            key: 'g',
            label: 'G',
            fields: [
              { key: 'normal_field', type: 'text', label: 'Normal', required: false },
              { key: '__proto__', type: 'text', label: 'Proto', required: false },
            ],
          },
        ],
      };

      const nextSchema: NormalizedSettingsSchema = {
        groups: [
          {
            key: 'g',
            label: 'G',
            fields: [
              { key: 'normal_field', type: 'text', label: 'Normal', required: false },
            ],
          },
        ],
      };

      const prevValues = { normal_field: 'existing' };
      const res = expectOk(migrateSettingsValues(prevValues, prevSchema, nextSchema));

      expect(res.values.normal_field).toBe('existing');
      expect(res.carried).toEqual(['normal_field']);
      expect(res.dropped).toEqual([]);
      expect(res.defaulted).toEqual([]);
      expect(res.conflicts).toEqual([]);
      assertMigrationInvariant(res);
    });

    it('excludes __proto__ from carried, values, and conflicts when present in both schemas', () => {
      const prevSchema: NormalizedSettingsSchema = {
        groups: [
          {
            key: 'g',
            label: 'G',
            fields: [
              { key: 'normal_field', type: 'text', label: 'Normal', required: false },
              { key: '__proto__', type: 'text', label: 'Proto', required: false },
            ],
          },
        ],
      };

      const nextSchema: NormalizedSettingsSchema = {
        groups: [
          {
            key: 'g',
            label: 'G',
            fields: [
              { key: 'normal_field', type: 'text', label: 'Normal', required: false },
              { key: '__proto__', type: 'integer', label: 'Proto Changed', required: false },
            ],
          },
        ],
      };

      const prevValues = JSON.parse('{"__proto__": "attack", "normal_field": "preserved"}');
      const res = expectOk(migrateSettingsValues(prevValues, prevSchema, nextSchema));

      expect(res.values.normal_field).toBe('preserved');
      expect(res.carried).toEqual(['normal_field']);
      expect(res.conflicts).toEqual([]);
      expect(res.defaulted).toEqual([]);
      expect(res.dropped).toEqual([]);
      expect(Object.prototype.hasOwnProperty.call(res.values, '__proto__')).toBe(false);
      assertMigrationInvariant(res);
    });

    it('excludes constructor key from values and all migration lists (defaulted, dropped, carried, conflicts)', () => {
      const prevSchema: NormalizedSettingsSchema = {
        groups: [
          {
            key: 'g',
            label: 'G',
            fields: [
              { key: 'title', type: 'text', label: 'Title', required: false },
              { key: 'constructor', type: 'text', label: 'Ctor', required: false },
            ],
          },
        ],
      };

      const nextSchema: NormalizedSettingsSchema = {
        groups: [
          {
            key: 'g',
            label: 'G',
            fields: [
              { key: 'title', type: 'text', label: 'Title', required: false },
              { key: 'new_item', type: 'text', label: 'New', required: false },
            ],
          },
        ],
      };

      const prevValues = { title: 'Hello', constructor: 'bad_value' };
      const res = expectOk(migrateSettingsValues(prevValues, prevSchema, nextSchema));

      expect(res.values.title).toBe('Hello');
      expect(res.values.new_item).toBe('');
      expect(res.carried).toEqual(['title']);
      expect(res.defaulted).toEqual(['new_item']);
      expect(res.dropped).toEqual([]);
      expect(res.conflicts).toEqual([]);
      expect(Object.prototype.hasOwnProperty.call(res.values, 'constructor')).toBe(false);
      assertMigrationInvariant(res);
    });

    it('excludes prototype key from values and all migration lists (defaulted, dropped, carried, conflicts)', () => {
      const prevSchema: NormalizedSettingsSchema = {
        groups: [
          {
            key: 'g',
            label: 'G',
            fields: [
              { key: 'title', type: 'text', label: 'Title', required: false },
              { key: 'prototype', type: 'text', label: 'ProtoKey', required: false },
            ],
          },
        ],
      };

      const nextSchema: NormalizedSettingsSchema = {
        groups: [
          {
            key: 'g',
            label: 'G',
            fields: [
              { key: 'title', type: 'text', label: 'Title', required: false },
              { key: 'prototype', type: 'integer', label: 'ProtoKey Changed', required: false },
            ],
          },
        ],
      };

      const prevValues = { title: 'Hello', prototype: 'proto_val' };
      const res = expectOk(migrateSettingsValues(prevValues, prevSchema, nextSchema));

      expect(res.values.title).toBe('Hello');
      expect(res.carried).toEqual(['title']);
      expect(res.dropped).toEqual([]);
      expect(res.defaulted).toEqual([]);
      expect(res.conflicts).toEqual([]);
      expect(Object.prototype.hasOwnProperty.call(res.values, 'prototype')).toBe(false);
      assertMigrationInvariant(res);
    });

    it('enforces the migration invariant on a mixed set of fields (carried, defaulted, conflicts, and unsafe keys)', () => {
      const prevSchema: NormalizedSettingsSchema = {
        groups: [
          {
            key: 'g1',
            label: 'Group 1',
            fields: [
              { key: 'app_title', type: 'text', label: 'App Title', required: true },
              { key: 'counter', type: 'integer', label: 'Counter', required: false },
              { key: 'old_legacy', type: 'text', label: 'Old Legacy', required: false },
              {
                key: 'status',
                type: 'select',
                label: 'Status',
                required: false,
                options: [
                  { value: 'active', label: 'Active' },
                  { value: 'pending', label: 'Pending' },
                  { value: 'archived', label: 'Archived' },
                ],
              },
              { key: 'port', type: 'text', label: 'Port', required: false },
              { key: 'api_token', type: 'text', label: 'API Token', required: false },
              { key: '__proto__', type: 'text', label: 'Proto Field', required: false },
              { key: 'constructor', type: 'text', label: 'Ctor Field', required: false },
              { key: 'prototype', type: 'text', label: 'Prototype Field', required: false },
            ],
          },
        ],
      };

      const nextSchema: NormalizedSettingsSchema = {
        groups: [
          {
            key: 'g1',
            label: 'Group 1',
            fields: [
              { key: 'app_title', type: 'text', label: 'App Title', required: true },
              { key: 'counter', type: 'integer', label: 'Counter', required: false },
              { key: 'new_tag', type: 'text', label: 'New Tag', required: false },
              { key: 'new_limit', type: 'integer', label: 'New Limit', required: false },
              {
                key: 'status',
                type: 'select',
                label: 'Status',
                required: false,
                options: [
                  { value: 'active', label: 'Active' },
                  { value: 'pending', label: 'Pending' },
                ],
              },
              { key: 'port', type: 'integer', label: 'Port', required: false },
              { key: 'api_token', type: 'text', label: 'API Token', required: true },
              { key: '__proto__', type: 'text', label: 'Proto Field', required: false },
              { key: 'prototype', type: 'integer', label: 'Prototype Field', required: false },
            ],
          },
        ],
      };

      const prevValues = JSON.parse(
        JSON.stringify({
          app_title: 'Krona Main',
          counter: '42',
          old_legacy: 'deprecated_val',
          status: 'archived', // options narrowed: archived removed
          port: '3000', // type changed: text -> integer
          api_token: '', // now required: empty string
          constructor: 'bad_ctor',
          prototype: 'bad_proto',
        }),
      );
      Object.defineProperty(prevValues, '__proto__', {
        value: 'bad_proto_val',
        enumerable: true,
        configurable: true,
        writable: true,
      });

      const res = expectOk(migrateSettingsValues(prevValues, prevSchema, nextSchema));

      assertMigrationInvariant(res);

      expect(res.carried).toEqual(['app_title', 'counter']);
      expect(res.dropped).toEqual(['old_legacy']);
      expect(res.defaulted).toEqual(['new_limit', 'new_tag']);
      expect(res.conflicts).toEqual([
        { key: 'api_token', reason: 'now_required' },
        { key: 'port', reason: 'type_changed' },
        { key: 'status', reason: 'options_narrowed' },
      ]);

      expect(res.values.app_title).toBe('Krona Main');
      expect(res.values.counter).toBe('42');
      expect(res.values.new_limit).toBe('0');
      expect(res.values.new_tag).toBe('');
      expect(res.values.status).toBe('active');
      expect(res.values.port).toBe('0');
      expect(Object.prototype.hasOwnProperty.call(res.values, 'api_token')).toBe(false);
    });
  });
});

