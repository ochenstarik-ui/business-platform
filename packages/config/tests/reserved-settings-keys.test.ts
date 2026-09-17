import { describe, it, expect } from 'vitest';
import { isOk, isErr, ValidationError } from '@krona/core';
import type { Result } from '@krona/core';
import {
  normalizeSettingsSchema,
  RESERVED_SETTINGS_KEYS,
} from '../src/index.js';

describe('FND-CFG-31 — Reserved settings keys in module settings schema', () => {
  const EXPECTED_RESERVED_KEYS = [
    'id',
    'tenant_id',
    'created_at',
    'updated_at',
    'deleted_at',
    'role_id',
    'permission_id',
    'user_id',
    'owner_id',
    'owner',
  ] as const;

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

  describe('Criterion 1 & Requirement 1, 5: RESERVED_SETTINGS_KEYS public export and composition', () => {
    it('exports RESERVED_SETTINGS_KEYS as a collection containing exactly 10 defined keys', () => {
      expect(RESERVED_SETTINGS_KEYS).toBeDefined();

      const keysArray: string[] =
        RESERVED_SETTINGS_KEYS instanceof Set
          ? Array.from(RESERVED_SETTINGS_KEYS)
          : Array.isArray(RESERVED_SETTINGS_KEYS)
            ? (RESERVED_SETTINGS_KEYS as string[])
            : Object.keys(RESERVED_SETTINGS_KEYS);

      expect(keysArray.length).toBe(10);
      expect(keysArray.slice().sort()).toEqual(EXPECTED_RESERVED_KEYS.slice().sort());
    });

    it('contains all 10 reserved keys individually', () => {
      const isPresent = (k: string): boolean => {
        if (RESERVED_SETTINGS_KEYS instanceof Set) {
          return RESERVED_SETTINGS_KEYS.has(k);
        }
        if (Array.isArray(RESERVED_SETTINGS_KEYS)) {
          return RESERVED_SETTINGS_KEYS.includes(k);
        }
        return k in RESERVED_SETTINGS_KEYS;
      };

      expect(isPresent('id')).toBe(true);
      expect(isPresent('tenant_id')).toBe(true);
      expect(isPresent('created_at')).toBe(true);
      expect(isPresent('updated_at')).toBe(true);
      expect(isPresent('deleted_at')).toBe(true);
      expect(isPresent('role_id')).toBe(true);
      expect(isPresent('permission_id')).toBe(true);
      expect(isPresent('user_id')).toBe(true);
      expect(isPresent('owner_id')).toBe(true);
      expect(isPresent('owner')).toBe(true);
    });

    it('does not contain non-reserved keys', () => {
      const isPresent = (k: string): boolean => {
        if (RESERVED_SETTINGS_KEYS instanceof Set) {
          return RESERVED_SETTINGS_KEYS.has(k);
        }
        if (Array.isArray(RESERVED_SETTINGS_KEYS)) {
          return RESERVED_SETTINGS_KEYS.includes(k);
        }
        return k in RESERVED_SETTINGS_KEYS;
      };

      expect(isPresent('title')).toBe(false);
      expect(isPresent('name')).toBe(false);
      expect(isPresent('tenant')).toBe(false);
      expect(isPresent('role')).toBe(false);
      expect(isPresent('user')).toBe(false);
      expect(isPresent('owner_name')).toBe(false);
      expect(isPresent('settings')).toBe(false);
      expect(isPresent('general')).toBe(false);
    });
  });

  describe('Requirement 2 & 3: Rejection of reserved keys in fields', () => {
    it.each(EXPECTED_RESERVED_KEYS)('rejects field with reserved key "%s"', (reservedKey) => {
      const input = {
        groups: [
          {
            key: 'general',
            label: 'General',
            fields: [
              {
                key: reservedKey,
                type: 'text',
                label: `Field for ${reservedKey}`,
              },
            ],
          },
        ],
      };

      const err = expectError(normalizeSettingsSchema(input));
      expect(getDetails(err)).toEqual({
        field: 'fields',
        reason: 'reserved_field_key',
      });
    });

    it('specifically rejects field key "tenant_id" (mutation check: tenant_id check removed)', () => {
      const input = {
        groups: [
          {
            key: 'settings_group',
            label: 'Settings Group',
            fields: [{ key: 'tenant_id', type: 'text', label: 'Tenant ID Field' }],
          },
        ],
      };

      const err = expectError(normalizeSettingsSchema(input));
      expect(getDetails(err)).toEqual({
        field: 'fields',
        reason: 'reserved_field_key',
      });
    });

    it('specifically rejects field key "role_id" (mutation check: role_id check removed)', () => {
      const input = {
        groups: [
          {
            key: 'settings_group',
            label: 'Settings Group',
            fields: [{ key: 'role_id', type: 'text', label: 'Role ID Field' }],
          },
        ],
      };

      const err = expectError(normalizeSettingsSchema(input));
      expect(getDetails(err)).toEqual({
        field: 'fields',
        reason: 'reserved_field_key',
      });
    });

    it('rejects field with reserved key when it is not the first field in the group', () => {
      const input = {
        groups: [
          {
            key: 'general',
            label: 'General',
            fields: [
              { key: 'site_name', type: 'text', label: 'Site Name' },
              { key: 'deleted_at', type: 'datetime', label: 'Deleted At' },
            ],
          },
        ],
      };

      const err = expectError(normalizeSettingsSchema(input));
      expect(getDetails(err)).toEqual({
        field: 'fields',
        reason: 'reserved_field_key',
      });
    });

    it('rejects reserved field keys across various field types', () => {
      const typesAndKeys = [
        { type: 'integer', key: 'id' },
        { type: 'datetime', key: 'created_at' },
        { type: 'datetime', key: 'updated_at' },
        { type: 'text', key: 'permission_id' },
        { type: 'text', key: 'user_id' },
        { type: 'text', key: 'owner_id' },
        { type: 'json', key: 'owner' },
      ];

      for (const item of typesAndKeys) {
        const input = {
          groups: [
            {
              key: 'main',
              label: 'Main',
              fields: [{ key: item.key, type: item.type, label: item.key }],
            },
          ],
        };
        const err = expectError(normalizeSettingsSchema(input));
        expect(getDetails(err)).toEqual({
          field: 'fields',
          reason: 'reserved_field_key',
        });
      }
    });
  });

  describe('Requirement 4: Rejection of reserved keys in groups', () => {
    it.each(EXPECTED_RESERVED_KEYS)('rejects group with reserved key "%s"', (reservedKey) => {
      const input = {
        groups: [
          {
            key: reservedKey,
            label: `Group for ${reservedKey}`,
            fields: [
              {
                key: 'custom_field',
                type: 'text',
                label: 'Custom Field',
              },
            ],
          },
        ],
      };

      const err = expectError(normalizeSettingsSchema(input));
      expect(getDetails(err)).toEqual({
        field: 'groups',
        reason: 'reserved_group_key',
      });
    });

    it('specifically rejects group key "tenant_id" (mutation check: group reserved check removed)', () => {
      const input = {
        groups: [
          {
            key: 'tenant_id',
            label: 'Tenant Group',
            fields: [{ key: 'f1', type: 'text', label: 'F1' }],
          },
        ],
      };

      const err = expectError(normalizeSettingsSchema(input));
      expect(getDetails(err)).toEqual({
        field: 'groups',
        reason: 'reserved_group_key',
      });
    });

    it('specifically rejects group key "role_id" (mutation check: role_id check removed)', () => {
      const input = {
        groups: [
          {
            key: 'role_id',
            label: 'Role Group',
            fields: [{ key: 'f1', type: 'text', label: 'F1' }],
          },
        ],
      };

      const err = expectError(normalizeSettingsSchema(input));
      expect(getDetails(err)).toEqual({
        field: 'groups',
        reason: 'reserved_group_key',
      });
    });

    it('rejects group with reserved key when it is not the first group', () => {
      const input = {
        groups: [
          {
            key: 'valid_group',
            label: 'Valid Group',
            fields: [{ key: 'valid_field', type: 'text', label: 'Valid' }],
          },
          {
            key: 'owner',
            label: 'Owner Group',
            fields: [{ key: 'another_field', type: 'text', label: 'Another' }],
          },
        ],
      };

      const err = expectError(normalizeSettingsSchema(input));
      expect(getDetails(err)).toEqual({
        field: 'groups',
        reason: 'reserved_group_key',
      });
    });
  });

  describe('Criterion 4: Validation order precedence (reserved check BEFORE duplicate check)', () => {
    it('returns reserved_field_key, NOT duplicate_field_key, when duplicate fields use a reserved key', () => {
      const input = {
        groups: [
          {
            key: 'general',
            label: 'General',
            fields: [
              { key: 'tenant_id', type: 'text', label: 'Tenant 1' },
              { key: 'tenant_id', type: 'text', label: 'Tenant 2' },
            ],
          },
        ],
      };

      const err = expectError(normalizeSettingsSchema(input));
      expect(getDetails(err)).toEqual({
        field: 'fields',
        reason: 'reserved_field_key',
      });
    });

    it('returns reserved_field_key, NOT duplicate_field_key, for duplicate role_id fields', () => {
      const input = {
        groups: [
          {
            key: 'general',
            label: 'General',
            fields: [
              { key: 'role_id', type: 'text', label: 'Role 1' },
              { key: 'role_id', type: 'text', label: 'Role 2' },
            ],
          },
        ],
      };

      const err = expectError(normalizeSettingsSchema(input));
      expect(getDetails(err)).toEqual({
        field: 'fields',
        reason: 'reserved_field_key',
      });
    });

    it('returns reserved_field_key, NOT duplicate_field_key, for duplicate id fields', () => {
      const input = {
        groups: [
          {
            key: 'general',
            label: 'General',
            fields: [
              { key: 'id', type: 'integer', label: 'ID 1' },
              { key: 'id', type: 'integer', label: 'ID 2' },
            ],
          },
        ],
      };

      const err = expectError(normalizeSettingsSchema(input));
      expect(getDetails(err)).toEqual({
        field: 'fields',
        reason: 'reserved_field_key',
      });
    });

    it('returns reserved_group_key, NOT duplicate_group_key, when duplicate groups use a reserved key', () => {
      const input = {
        groups: [
          {
            key: 'tenant_id',
            label: 'Tenant 1',
            fields: [{ key: 'f1', type: 'text', label: 'F1' }],
          },
          {
            key: 'tenant_id',
            label: 'Tenant 2',
            fields: [{ key: 'f2', type: 'text', label: 'F2' }],
          },
        ],
      };

      const err = expectError(normalizeSettingsSchema(input));
      expect(getDetails(err)).toEqual({
        field: 'groups',
        reason: 'reserved_group_key',
      });
    });

    it('returns reserved_group_key, NOT duplicate_group_key, for duplicate role_id groups', () => {
      const input = {
        groups: [
          {
            key: 'role_id',
            label: 'Role 1',
            fields: [{ key: 'f1', type: 'text', label: 'F1' }],
          },
          {
            key: 'role_id',
            label: 'Role 2',
            fields: [{ key: 'f2', type: 'text', label: 'F2' }],
          },
        ],
      };

      const err = expectError(normalizeSettingsSchema(input));
      expect(getDetails(err)).toEqual({
        field: 'groups',
        reason: 'reserved_group_key',
      });
    });

    it('returns reserved_field_key before checking field label validity', () => {
      const input = {
        groups: [
          {
            key: 'general',
            label: 'General',
            fields: [
              { key: 'tenant_id', type: 'text', label: '' },
            ],
          },
        ],
      };

      const err = expectError(normalizeSettingsSchema(input));
      expect(getDetails(err)).toEqual({
        field: 'fields',
        reason: 'reserved_field_key',
      });
    });

    it('returns reserved_field_key before checking field type validity', () => {
      const input = {
        groups: [
          {
            key: 'general',
            label: 'General',
            fields: [
              { key: 'tenant_id', type: 'invalid_type_name', label: 'Valid Label' },
            ],
          },
        ],
      };

      const err = expectError(normalizeSettingsSchema(input));
      expect(getDetails(err)).toEqual({
        field: 'fields',
        reason: 'reserved_field_key',
      });
    });

    it('returns reserved_field_key for role_id before checking field label or type', () => {
      const input = {
        groups: [
          {
            key: 'general',
            label: 'General',
            fields: [
              { key: 'role_id', type: 'non_existent_type', label: '' },
            ],
          },
        ],
      };

      const err = expectError(normalizeSettingsSchema(input));
      expect(getDetails(err)).toEqual({
        field: 'fields',
        reason: 'reserved_field_key',
      });
    });

    it('returns reserved_field_key for id before checking field label or type', () => {
      const input = {
        groups: [
          {
            key: 'general',
            label: 'General',
            fields: [
              { key: 'id', type: 'invalid_type', label: '' },
            ],
          },
        ],
      };

      const err = expectError(normalizeSettingsSchema(input));
      expect(getDetails(err)).toEqual({
        field: 'fields',
        reason: 'reserved_field_key',
      });
    });

    it('returns reserved_group_key before validating group fields', () => {
      const input = {
        groups: [
          {
            key: 'tenant_id',
            label: 'Tenant',
            fields: [
              { key: 'invalid_field_without_type_or_label' },
            ],
          },
        ],
      };

      const err = expectError(normalizeSettingsSchema(input));
      expect(getDetails(err)).toEqual({
        field: 'groups',
        reason: 'reserved_group_key',
      });
    });

    it('returns reserved_group_key for role_id before validating group fields', () => {
      const input = {
        groups: [
          {
            key: 'role_id',
            label: 'Role',
            fields: [
              { key: 'tenant_id', type: 'invalid_type', label: '' },
            ],
          },
        ],
      };

      const err = expectError(normalizeSettingsSchema(input));
      expect(getDetails(err)).toEqual({
        field: 'groups',
        reason: 'reserved_group_key',
      });
    });

    it('returns reserved_group_key for id before validating group fields', () => {
      const input = {
        groups: [
          {
            key: 'id',
            label: 'Identity',
            fields: [
              { key: 'non_existent_field_format' },
            ],
          },
        ],
      };

      const err = expectError(normalizeSettingsSchema(input));
      expect(getDetails(err)).toEqual({
        field: 'groups',
        reason: 'reserved_group_key',
      });
    });
  });

  describe('Criterion 6: Valid schemas with legitimate keys succeed', () => {
    it('accepts valid schema with non-reserved keys and similar prefix/suffix keys', () => {
      const validSchema = {
        groups: [
          {
            key: 'tenant_profile',
            label: 'Tenant Profile',
            fields: [
              { key: 'tenant_name', type: 'text', label: 'Tenant Name' },
              { key: 'tenant_code', type: 'text', label: 'Tenant Code' },
              { key: 'custom_id', type: 'integer', label: 'Custom ID' },
              { key: 'identifier', type: 'text', label: 'Identifier' },
            ],
          },
          {
            key: 'role_management',
            label: 'Role Management',
            fields: [
              { key: 'role_name', type: 'text', label: 'Role Name' },
              { key: 'default_role', type: 'text', label: 'Default Role' },
              { key: 'user_display_name', type: 'text', label: 'User Display Name' },
              { key: 'owner_email', type: 'text', label: 'Owner Email' },
              { key: 'is_owner', type: 'boolean', label: 'Is Owner' },
            ],
          },
        ],
      };

      const val = expectOk(normalizeSettingsSchema(validSchema));
      expect(val.groups).toHaveLength(2);
      expect(val.groups[0].key).toBe('tenant_profile');
      expect(val.groups[0].fields).toHaveLength(4);
      expect(val.groups[1].key).toBe('role_management');
      expect(val.groups[1].fields).toHaveLength(5);
    });

    it('accepts full realistic schema with various types and legitimate keys', () => {
      const realisticSchema = {
        groups: [
          {
            key: 'notifications',
            label: 'Уведомления',
            fields: [
              {
                key: 'email_notifications_enabled',
                type: 'boolean',
                label: 'Включить email-уведомления',
                required: true,
              },
              {
                key: 'max_retries',
                type: 'integer',
                label: 'Максимум попыток',
                required: false,
              },
              {
                key: 'sender_address',
                type: 'text',
                label: 'Адрес отправителя',
                required: true,
              },
            ],
          },
        ],
      };

      const val = expectOk(normalizeSettingsSchema(realisticSchema));
      expect(val.groups[0].fields[0].key).toBe('email_notifications_enabled');
      expect(val.groups[0].fields[1].key).toBe('max_retries');
      expect(val.groups[0].fields[2].key).toBe('sender_address');
    });
  });
});
