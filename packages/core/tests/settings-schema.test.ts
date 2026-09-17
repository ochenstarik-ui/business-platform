import { describe, it, expect } from 'vitest';
import {
  validateSettingsSchema,
  ValidationError,
  type Result,
  type SettingsSchema,
  type CoreFieldType,
} from '../src/index.js';

function expectSuccess(result: Result<SettingsSchema, ValidationError>): SettingsSchema {
  expect(result.ok).toBe(true);
  if (!result.ok) {
    throw new Error(`Expected success, got error: ${JSON.stringify(result.error.details)}`);
  }
  return result.value;
}

function expectError(
  result: Result<SettingsSchema, ValidationError>,
  expectedDetails: Record<string, unknown>,
): void {
  expect(result.ok).toBe(false);
  if (result.ok) {
    throw new Error('Expected validation error, but got success');
  }
  expect(result.error).toBeInstanceOf(ValidationError);
  expect(result.error.details).toEqual(expectedDetails);
}

describe('validateSettingsSchema (FND-CORE-66)', () => {
  describe('Happy path and canonical schema', () => {
    it('accepts the canonical example from § 4 contract', () => {
      const input = {
        groups: [
          {
            key: 'channels',
            label: 'Каналы',
            fields: [
              { key: 'default_signature', type: 'text', label: 'Подпись по умолчанию' },
              { key: 'auto_assign', type: 'boolean', label: 'Автоназначение ответственного' },
            ],
          },
        ],
      };

      const value = expectSuccess(validateSettingsSchema(input));
      expect(value).toEqual({
        groups: [
          {
            key: 'channels',
            label: 'Каналы',
            fields: [
              { key: 'default_signature', type: 'text', label: 'Подпись по умолчанию' },
              { key: 'auto_assign', type: 'boolean', label: 'Автоназначение ответственного' },
            ],
          },
        ],
      });
    });

    it('accepts empty schema with empty groups array (Requirement 5)', () => {
      const value = expectSuccess(validateSettingsSchema({ groups: [] }));
      expect(value).toEqual({ groups: [] });
    });

    it('accepts a group without fields (Requirement 6)', () => {
      const input = {
        groups: [
          {
            key: 'channels',
            label: 'Каналы',
            fields: [],
          },
        ],
      };

      const value = expectSuccess(validateSettingsSchema(input));
      expect(value).toEqual({
        groups: [
          {
            key: 'channels',
            label: 'Каналы',
            fields: [],
          },
        ],
      });
    });

    it('accepts all 7 CoreFieldType values in field definitions (Requirement 1)', () => {
      const validTypes: readonly CoreFieldType[] = [
        'text',
        'integer',
        'boolean',
        'date',
        'datetime',
        'money',
        'json',
      ];

      const input = {
        groups: [
          {
            key: 'all_types_group',
            label: 'Все типы',
            fields: validTypes.map((type) => ({
              key: `field_${type}`,
              type,
              label: `Label for ${type}`,
            })),
          },
        ],
      };

      const value = expectSuccess(validateSettingsSchema(input));
      expect(value.groups[0].fields).toHaveLength(7);
      for (let i = 0; i < validTypes.length; i++) {
        expect(value.groups[0].fields[i].type).toBe(validTypes[i]);
      }
    });

    it('accepts valid minimum length key (1 lowercase letter)', () => {
      const input = {
        groups: [
          {
            key: 'g',
            label: 'Group G',
            fields: [{ key: 'f', type: 'text', label: 'Field F' }],
          },
        ],
      };

      const value = expectSuccess(validateSettingsSchema(input));
      expect(value.groups[0].key).toBe('g');
      expect(value.groups[0].fields[0].key).toBe('f');
    });

    it('accepts valid maximum length key (63 chars: lowercase letter + 62 chars)', () => {
      const key63 = 'a' + '0'.repeat(62);
      const input = {
        groups: [
          {
            key: key63,
            label: 'Group 63',
            fields: [{ key: key63, type: 'text', label: 'Field 63' }],
          },
        ],
      };

      const value = expectSuccess(validateSettingsSchema(input));
      expect(value.groups[0].key).toBe(key63);
      expect(value.groups[0].fields[0].key).toBe(key63);
    });

    it('allows identical field keys across different groups (Requirement 3 & Criteria 5)', () => {
      const input = {
        groups: [
          {
            key: 'channel_email',
            label: 'Электронная почта',
            fields: [
              { key: 'enabled', type: 'boolean', label: 'Включено' },
              { key: 'timeout_seconds', type: 'integer', label: 'Таймаут' },
            ],
          },
          {
            key: 'channel_telegram',
            label: 'Телеграм',
            fields: [
              { key: 'enabled', type: 'boolean', label: 'Включено' },
              { key: 'timeout_seconds', type: 'integer', label: 'Таймаут' },
            ],
          },
        ],
      };

      const value = expectSuccess(validateSettingsSchema(input));
      expect(value.groups).toHaveLength(2);
      expect(value.groups[0].fields[0].key).toBe('enabled');
      expect(value.groups[1].fields[0].key).toBe('enabled');
      expect(value.groups[0].fields[1].key).toBe('timeout_seconds');
      expect(value.groups[1].fields[1].key).toBe('timeout_seconds');
    });

    it('allows keys that contain reserved names as prefixes or substrings (Requirement 4)', () => {
      const allowedKeys = [
        'identity',
        'identifier',
        'id_number',
        'tenant_id_ref',
        'tenant_identifier',
        'user_id_ref',
        'user_account',
        'role_id_map',
        'permission_id_key',
        'owner_id_code',
        'ownership',
        'created_at_time',
        'updated_at_date',
        'deleted_at_reason',
      ];

      const input = {
        groups: [
          {
            key: 'allowed_group',
            label: 'Allowed Group',
            fields: allowedKeys.map((key) => ({
              key,
              type: 'text' as const,
              label: `Label for ${key}`,
            })),
          },
        ],
      };

      const value = expectSuccess(validateSettingsSchema(input));
      expect(value.groups[0].fields).toHaveLength(allowedKeys.length);
    });

    it('handles clean Object.create(null) inputs safely', () => {
      const field = Object.create(null);
      field.key = 'custom_key';
      field.type = 'text';
      field.label = 'Custom Label';

      const group = Object.create(null);
      group.key = 'custom_group';
      group.label = 'Custom Group';
      group.fields = [field];

      const schema = Object.create(null);
      schema.groups = [group];

      const value = expectSuccess(validateSettingsSchema(schema));
      expect(value.groups[0].key).toBe('custom_group');
      expect(value.groups[0].fields[0].key).toBe('custom_key');
    });
  });

  describe('Deep immutability and freezing (Requirement 8)', () => {
    it('freezes the root schema, groups array, and all group and field objects', () => {
      const input = {
        groups: [
          {
            key: 'general',
            label: 'Общие',
            fields: [
              { key: 'site_name', type: 'text', label: 'Название сайта' },
            ],
          },
        ],
      };

      const value = expectSuccess(validateSettingsSchema(input));

      expect(Object.isFrozen(value)).toBe(true);
      expect(Object.isFrozen(value.groups)).toBe(true);
      expect(Object.isFrozen(value.groups[0])).toBe(true);
      expect(Object.isFrozen(value.groups[0].fields)).toBe(true);
      expect(Object.isFrozen(value.groups[0].fields[0])).toBe(true);

      expect(() => {
        // @ts-expect-error mutating frozen schema
        value.groups = [];
      }).toThrow();

      expect(() => {
        // @ts-expect-error mutating frozen group
        value.groups[0].label = 'Новое название';
      }).toThrow();

      expect(() => {
        // @ts-expect-error mutating frozen field
        value.groups[0].fields[0].label = 'Новый лейбл';
      }).toThrow();
    });

    it('freezes empty schema result', () => {
      const value = expectSuccess(validateSettingsSchema({ groups: [] }));
      expect(Object.isFrozen(value)).toBe(true);
      expect(Object.isFrozen(value.groups)).toBe(true);
    });
  });

  describe('Requirement 1: Field type validation (CoreFieldType)', () => {
    const invalidTypes: unknown[] = [
      'string',
      'number',
      'float',
      'select',
      'array',
      'object',
      'unknown',
      'TEXT',
      'Boolean',
      'Integer',
      '',
      123,
      0,
      true,
      false,
      null,
      undefined,
      {},
      [],
    ];

    for (const invalidType of invalidTypes) {
      it(`rejects unknown or invalid type: ${JSON.stringify(invalidType)} with field=type and reason=unknown_type`, () => {
        const input = {
          groups: [
            {
              key: 'main',
              label: 'Главная',
              fields: [
                { key: 'setting_field', type: invalidType, label: 'Настройка' },
              ],
            },
          ],
        };

        expectError(validateSettingsSchema(input), {
          field: 'type',
          reason: 'unknown_type',
        });
      });
    }

    it('rejects field missing type property', () => {
      const input = {
        groups: [
          {
            key: 'main',
            label: 'Главная',
            fields: [
              { key: 'setting_field', label: 'Настройка' },
            ],
          },
        ],
      };

      expectError(validateSettingsSchema(input), {
        field: 'type',
        reason: 'unknown_type',
      });
    });
  });

  describe('Requirement 2: Key validation rule (KEY_RE from field-definition.ts)', () => {
    describe('Group key format validation', () => {
      const invalidGroupKeys: unknown[] = [
        '',
        '1channel',
        '0channel',
        '9test',
        '_channels',
        '-channels',
        'Channels',
        'ChannelName',
        'channels_List',
        'channel-name',
        'channel name',
        'channel.name',
        'channel$name',
        'channel@name',
        'каналы',
        123,
        null,
        undefined,
        true,
        false,
        {},
        [],
      ];

      for (const badKey of invalidGroupKeys) {
        it(`rejects invalid group key ${JSON.stringify(badKey)} with field=key and reason=invalid_key`, () => {
          const input = {
            groups: [
              {
                key: badKey,
                label: 'Каналы',
                fields: [],
              },
            ],
          };

          expectError(validateSettingsSchema(input), {
            field: 'key',
            reason: 'invalid_key',
          });
        });
      }

      it('rejects group key exceeding 63 characters (64 characters)', () => {
        const key64 = 'a' + '0'.repeat(63);
        const input = {
          groups: [
            {
              key: key64,
              label: 'Слишком длинный ключ',
              fields: [],
            },
          ],
        };

        expectError(validateSettingsSchema(input), {
          field: 'key',
          reason: 'invalid_key',
        });
      });

      it('rejects group missing key property', () => {
        const input = {
          groups: [
            {
              label: 'Группа без ключа',
              fields: [],
            },
          ],
        };

        expectError(validateSettingsSchema(input), {
          field: 'key',
          reason: 'invalid_key',
        });
      });
    });

    describe('Field key format validation', () => {
      const invalidFieldKeys: unknown[] = [
        '',
        '1field',
        '0field',
        '9field',
        '_field',
        '-field',
        'Field',
        'defaultSignature',
        'Signature',
        'default-signature',
        'default signature',
        'default.signature',
        'default$signature',
        'default@signature',
        'подпись',
        123,
        null,
        undefined,
        true,
        false,
        {},
        [],
      ];

      for (const badKey of invalidFieldKeys) {
        it(`rejects invalid field key ${JSON.stringify(badKey)} with field=key and reason=invalid_key`, () => {
          const input = {
            groups: [
              {
                key: 'channels',
                label: 'Каналы',
                fields: [
                  { key: badKey, type: 'text', label: 'Подпись' },
                ],
              },
            ],
          };

          expectError(validateSettingsSchema(input), {
            field: 'key',
            reason: 'invalid_key',
          });
        });
      }

      it('rejects field key exceeding 63 characters (64 characters)', () => {
        const key64 = 'a' + '0'.repeat(63);
        const input = {
          groups: [
            {
              key: 'channels',
              label: 'Каналы',
              fields: [
                { key: key64, type: 'text', label: 'Подпись' },
              ],
            },
          ],
        };

        expectError(validateSettingsSchema(input), {
          field: 'key',
          reason: 'invalid_key',
        });
      });

      it('rejects field missing key property', () => {
        const input = {
          groups: [
            {
              key: 'channels',
              label: 'Каналы',
              fields: [
                { type: 'text', label: 'Подпись' },
              ],
            },
          ],
        };

        expectError(validateSettingsSchema(input), {
          field: 'key',
          reason: 'invalid_key',
        });
      });
    });
  });

  describe('Requirement 3: Key uniqueness (duplicate_key)', () => {
    it('rejects duplicate group keys with field=key and reason=duplicate_key', () => {
      const input = {
        groups: [
          {
            key: 'channels',
            label: 'Каналы 1',
            fields: [],
          },
          {
            key: 'channels',
            label: 'Каналы 2',
            fields: [],
          },
        ],
      };

      expectError(validateSettingsSchema(input), {
        field: 'key',
        reason: 'duplicate_key',
      });
    });

    it('rejects duplicate field keys within the same group with field=key and reason=duplicate_key', () => {
      const input = {
        groups: [
          {
            key: 'channels',
            label: 'Каналы',
            fields: [
              { key: 'signature', type: 'text', label: 'Подпись 1' },
              { key: 'signature', type: 'text', label: 'Подпись 2' },
            ],
          },
        ],
      };

      expectError(validateSettingsSchema(input), {
        field: 'key',
        reason: 'duplicate_key',
      });
    });

    it('rejects duplicate field keys in the second group if duplicate occurs there', () => {
      const input = {
        groups: [
          {
            key: 'g1',
            label: 'Группа 1',
            fields: [{ key: 'f1', type: 'text', label: 'F1' }],
          },
          {
            key: 'g2',
            label: 'Группа 2',
            fields: [
              { key: 'f2', type: 'text', label: 'F2' },
              { key: 'f2', type: 'text', label: 'F2 дубль' },
            ],
          },
        ],
      };

      expectError(validateSettingsSchema(input), {
        field: 'key',
        reason: 'duplicate_key',
      });
    });
  });

  describe('Requirement 4: Reserved system keys (reserved_key)', () => {
    const reservedKeys: readonly string[] = [
      'id',
      'tenant_id',
      'created_at',
      'updated_at',
      'deleted_at',
      'role_id',
      'permission_id',
      'user_id',
      'owner_id',
    ];

    for (const key of reservedKeys) {
      it(`rejects reserved immutable field key "${key}" with field=key and reason=reserved_key`, () => {
        const input = {
          groups: [
            {
              key: 'security_settings',
              label: 'Безопасность',
              fields: [
                { key, type: 'text', label: `Label for ${key}` },
              ],
            },
          ],
        };

        expectError(validateSettingsSchema(input), {
          field: 'key',
          reason: 'reserved_key',
        });
      });
    }

    it('specifically rejects tenant_id as a reserved key (prevents tenant isolation bypass)', () => {
      const input = {
        groups: [
          {
            key: 'tenant_settings',
            label: 'Тенант',
            fields: [
              { key: 'tenant_id', type: 'text', label: 'Tenant ID override' },
            ],
          },
        ],
      };

      expectError(validateSettingsSchema(input), {
        field: 'key',
        reason: 'reserved_key',
      });
    });

    it('specifically rejects role_id as a reserved key (prevents permission system bypass)', () => {
      const input = {
        groups: [
          {
            key: 'auth_settings',
            label: 'Авторизация',
            fields: [
              { key: 'role_id', type: 'text', label: 'Role ID override' },
            ],
          },
        ],
      };

      expectError(validateSettingsSchema(input), {
        field: 'key',
        reason: 'reserved_key',
      });
    });
  });

  describe('Requirement 5: Empty schema and root schema validation', () => {
    it('accepts schema with empty groups array', () => {
      const value = expectSuccess(validateSettingsSchema({ groups: [] }));
      expect(value).toEqual({ groups: [] });
    });

    it('rejects schema missing groups property with field=groups and reason=invalid_type', () => {
      expectError(validateSettingsSchema({}), {
        field: 'groups',
        reason: 'invalid_type',
      });
    });

    const invalidRoots: unknown[] = [
      null,
      undefined,
      123,
      'settings_schema',
      true,
      false,
      [],
      [1, 2, 3],
      Symbol('schema'),
    ];

    for (const invalidRoot of invalidRoots) {
      it(`rejects non-object schema ${String(invalidRoot)} with field=schema and reason=invalid_type`, () => {
        expectError(validateSettingsSchema(invalidRoot), {
          field: 'schema',
          reason: 'invalid_type',
        });
      });
    }

    const invalidGroupsValues: unknown[] = [
      null,
      undefined,
      'groups',
      123,
      true,
      {},
      { key: 'channels' },
    ];

    for (const invalidGroups of invalidGroupsValues) {
      it(`rejects non-array groups property ${JSON.stringify(invalidGroups)} with field=groups and reason=invalid_type`, () => {
        expectError(validateSettingsSchema({ groups: invalidGroups }), {
          field: 'groups',
          reason: 'invalid_type',
        });
      });
    }
  });

  describe('Requirement 6: Group validation (label, fields, object format)', () => {
    const invalidGroupLabels: unknown[] = [
      '',
      '   ',
      ' \t\n ',
      123,
      null,
      undefined,
      true,
      false,
      {},
      [],
    ];

    for (const badLabel of invalidGroupLabels) {
      it(`rejects invalid group label ${JSON.stringify(badLabel)} with field=label and reason=invalid_label`, () => {
        const input = {
          groups: [
            {
              key: 'channels',
              label: badLabel,
              fields: [],
            },
          ],
        };

        expectError(validateSettingsSchema(input), {
          field: 'label',
          reason: 'invalid_label',
        });
      });
    }

    it('rejects group missing label property', () => {
      const input = {
        groups: [
          {
            key: 'channels',
            fields: [],
          },
        ],
      };

      expectError(validateSettingsSchema(input), {
        field: 'label',
        reason: 'invalid_label',
      });
    });

    const nonObjectGroups: unknown[] = [
      null,
      undefined,
      123,
      'channels',
      true,
      [],
      [1, 2, 3],
    ];

    for (const nonObj of nonObjectGroups) {
      it(`rejects non-object group element ${String(nonObj)}`, () => {
        const input = {
          groups: [nonObj],
        };

        expectError(validateSettingsSchema(input), {
          field: 'group',
          reason: 'invalid_type',
        });
      });
    }

    it('rejects group where fields property is not an array', () => {
      const input = {
        groups: [
          {
            key: 'channels',
            label: 'Каналы',
            fields: 'not-an-array',
          },
        ],
      };

      expectError(validateSettingsSchema(input), {
        field: 'fields',
        reason: 'invalid_type',
      });
    });
  });

  describe('Requirement 7: Unknown properties rejection (unknown_property)', () => {
    it('rejects unknown property on schema root', () => {
      const input = {
        groups: [],
        version: 1,
      };

      expectError(validateSettingsSchema(input), {
        field: 'version',
        reason: 'unknown_property',
      });
    });

    it('rejects unknown property on group (e.g. description)', () => {
      const input = {
        groups: [
          {
            key: 'channels',
            label: 'Каналы',
            fields: [],
            description: 'Описание группы',
          },
        ],
      };

      expectError(validateSettingsSchema(input), {
        field: 'description',
        reason: 'unknown_property',
      });
    });

    it('rejects unknown property on group (e.g. icon)', () => {
      const input = {
        groups: [
          {
            key: 'channels',
            label: 'Каналы',
            fields: [],
            icon: 'channel-icon',
          },
        ],
      };

      expectError(validateSettingsSchema(input), {
        field: 'icon',
        reason: 'unknown_property',
      });
    });

    it('rejects unknown property on field (e.g. widget)', () => {
      const input = {
        groups: [
          {
            key: 'channels',
            label: 'Каналы',
            fields: [
              {
                key: 'default_signature',
                type: 'text',
                label: 'Подпись',
                widget: 'textarea',
              },
            ],
          },
        ],
      };

      expectError(validateSettingsSchema(input), {
        field: 'widget',
        reason: 'unknown_property',
      });
    });

    it('rejects unknown property on field (e.g. defaultValue)', () => {
      const input = {
        groups: [
          {
            key: 'channels',
            label: 'Каналы',
            fields: [
              {
                key: 'default_signature',
                type: 'text',
                label: 'Подпись',
                defaultValue: 'С уважением',
              },
            ],
          },
        ],
      };

      expectError(validateSettingsSchema(input), {
        field: 'defaultValue',
        reason: 'unknown_property',
      });
    });

    it('rejects unknown property on field (e.g. placeholder)', () => {
      const input = {
        groups: [
          {
            key: 'channels',
            label: 'Каналы',
            fields: [
              {
                key: 'default_signature',
                type: 'text',
                label: 'Подпись',
                placeholder: 'Введите подпись',
              },
            ],
          },
        ],
      };

      expectError(validateSettingsSchema(input), {
        field: 'placeholder',
        reason: 'unknown_property',
      });
    });

    it('rejects unknown property on field (e.g. options)', () => {
      const input = {
        groups: [
          {
            key: 'channels',
            label: 'Каналы',
            fields: [
              {
                key: 'default_signature',
                type: 'text',
                label: 'Подпись',
                options: ['a', 'b'],
              },
            ],
          },
        ],
      };

      expectError(validateSettingsSchema(input), {
        field: 'options',
        reason: 'unknown_property',
      });
    });
  });

  describe('Field label and field object validation', () => {
    const invalidFieldLabels: unknown[] = [
      '',
      '   ',
      ' \t\n ',
      123,
      null,
      undefined,
      true,
      false,
      {},
      [],
    ];

    for (const badLabel of invalidFieldLabels) {
      it(`rejects invalid field label ${JSON.stringify(badLabel)} with field=label and reason=invalid_label`, () => {
        const input = {
          groups: [
            {
              key: 'channels',
              label: 'Каналы',
              fields: [
                { key: 'sig', type: 'text', label: badLabel },
              ],
            },
          ],
        };

        expectError(validateSettingsSchema(input), {
          field: 'label',
          reason: 'invalid_label',
        });
      });
    }

    it('rejects field missing label property', () => {
      const input = {
        groups: [
          {
            key: 'channels',
            label: 'Каналы',
            fields: [
              { key: 'sig', type: 'text' },
            ],
          },
        ],
      };

      expectError(validateSettingsSchema(input), {
        field: 'label',
        reason: 'invalid_label',
      });
    });

    const nonObjectFields: unknown[] = [
      null,
      undefined,
      123,
      'field',
      true,
      [],
      [1, 2, 3],
    ];

    for (const nonObj of nonObjectFields) {
      it(`rejects non-object field element ${String(nonObj)}`, () => {
        const input = {
          groups: [
            {
              key: 'channels',
              label: 'Каналы',
              fields: [nonObj],
            },
          ],
        };

        expectError(validateSettingsSchema(input), {
          field: 'field',
          reason: 'invalid_type',
        });
      });
    }
  });

  describe('Prototype pollution safety', () => {
    it('ignores __proto__ and does not pollute Object.prototype', () => {
      const malicious = JSON.parse(
        '{"groups":[{"key":"channels","label":"Каналы","fields":[{"key":"sig","type":"text","label":"Подпись"}],"__proto__":{"polluted":"yes"}}]}'
      );

      // Either rejected because of unknown property __proto__ or accepted cleanly without pollution
      const r = validateSettingsSchema(malicious);
      expect((Object.prototype as Record<string, unknown>).polluted).toBeUndefined();
      if (r.ok) {
        expect((r.value as Record<string, unknown>).polluted).toBeUndefined();
      }
    });
  });
});
