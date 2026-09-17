import { describe, it, expect } from 'vitest';
import {
  validateSettingsSchema,
  validateSettingsValues,
  ValidationError,
  type Result,
} from '../src/index.js';

function expectSuccess<T>(result: Result<T, ValidationError>): T {
  expect(result.ok).toBe(true);
  if (!result.ok) {
    throw new Error(`Expected success, got error: ${JSON.stringify(result.error.details)}`);
  }
  return result.value;
}

function expectError<T>(
  result: Result<T, ValidationError>,
  expectedDetails: Record<string, unknown>,
): void {
  expect(result.ok).toBe(false);
  if (result.ok) {
    throw new Error('Expected validation error, but got success');
  }
  expect(result.error).toBeInstanceOf(ValidationError);
  expect(result.error.details).toEqual(expectedDetails);
}

describe('FND-CORE-67 — Settings Schema Extension & Settings Values Validation', () => {
  describe('Part 1: SettingsField Extension (required and default in validateSettingsSchema)', () => {
    describe('required property validation', () => {
      it('accepts field with required: true', () => {
        const input = {
          groups: [
            {
              key: 'general',
              label: 'Общие',
              fields: [
                {
                  key: 'site_name',
                  type: 'text',
                  label: 'Название сайта',
                  required: true,
                },
              ],
            },
          ],
        };

        const schema = expectSuccess(validateSettingsSchema(input));
        expect(schema.groups[0].fields[0].required).toBe(true);
      });

      it('accepts field with required: false', () => {
        const input = {
          groups: [
            {
              key: 'general',
              label: 'Общие',
              fields: [
                {
                  key: 'site_name',
                  type: 'text',
                  label: 'Название сайта',
                  required: false,
                },
              ],
            },
          ],
        };

        const schema = expectSuccess(validateSettingsSchema(input));
        expect(schema.groups[0].fields[0].required).toBe(false);
      });

      it('accepts field without required property (optional)', () => {
        const input = {
          groups: [
            {
              key: 'general',
              label: 'Общие',
              fields: [
                {
                  key: 'site_name',
                  type: 'text',
                  label: 'Название сайта',
                },
              ],
            },
          ],
        };

        const schema = expectSuccess(validateSettingsSchema(input));
        expect(schema.groups[0].fields[0].required).toBeUndefined();
      });

      const invalidRequiredValues = [
        null,
        1,
        0,
        -1,
        'true',
        'false',
        '',
        {},
        [],
        NaN,
      ];

      for (const val of invalidRequiredValues) {
        it(`rejects non-boolean required: ${JSON.stringify(val)} with field=required and reason=invalid_type`, () => {
          const input = {
            groups: [
              {
                key: 'general',
                label: 'Общие',
                fields: [
                  {
                    key: 'site_name',
                    type: 'text',
                    label: 'Название сайта',
                    required: val,
                  },
                ],
              },
            ],
          };

          expectError(validateSettingsSchema(input), {
            field: 'required',
            reason: 'invalid_type',
          });
        });
      }
    });

    describe('default property validation', () => {
      it('accepts valid string default for text field', () => {
        const input = {
          groups: [
            {
              key: 'general',
              label: 'Общие',
              fields: [
                {
                  key: 'site_name',
                  type: 'text',
                  label: 'Название сайта',
                  default: 'Krona Platform',
                },
              ],
            },
          ],
        };

        const schema = expectSuccess(validateSettingsSchema(input));
        expect(schema.groups[0].fields[0].default).toBe('Krona Platform');
      });

      it('accepts empty string default for text field', () => {
        const input = {
          groups: [
            {
              key: 'general',
              label: 'Общие',
              fields: [
                {
                  key: 'signature',
                  type: 'text',
                  label: 'Подпись',
                  default: '',
                },
              ],
            },
          ],
        };

        const schema = expectSuccess(validateSettingsSchema(input));
        expect(schema.groups[0].fields[0].default).toBe('');
      });

      it('accepts valid string default for boolean field', () => {
        for (const v of ['true', 'false', '1', '0', 'yes', 'no']) {
          const input = {
            groups: [
              {
                key: 'features',
                label: 'Возможности',
                fields: [
                  {
                    key: 'dark_mode',
                    type: 'boolean',
                    label: 'Тёмная тема',
                    default: v,
                  },
                ],
              },
            ],
          };

          const schema = expectSuccess(validateSettingsSchema(input));
          expect(schema.groups[0].fields[0].default).toBe(v);
        }
      });

      it('accepts valid string default for integer field', () => {
        const input = {
          groups: [
            {
              key: 'limits',
              label: 'Лимиты',
              fields: [
                {
                  key: 'max_retries',
                  type: 'integer',
                  label: 'Повторы',
                  default: '5',
                },
              ],
            },
          ],
        };

        const schema = expectSuccess(validateSettingsSchema(input));
        expect(schema.groups[0].fields[0].default).toBe('5');
      });

      it('accepts valid string default for money field', () => {
        const input = {
          groups: [
            {
              key: 'billing',
              label: 'Биллинг',
              fields: [
                {
                  key: 'initial_deposit',
                  type: 'money',
                  label: 'Депозит',
                  default: '100000',
                },
              ],
            },
          ],
        };

        const schema = expectSuccess(validateSettingsSchema(input));
        expect(schema.groups[0].fields[0].default).toBe('100000');
      });

      it('accepts money default exceeding MAX_SAFE_INTEGER as minor units string', () => {
        const input = {
          groups: [
            {
              key: 'billing',
              label: 'Биллинг',
              fields: [
                {
                  key: 'national_debt',
                  type: 'money',
                  label: 'Долг',
                  default: '9007199254740993',
                },
              ],
            },
          ],
        };

        const schema = expectSuccess(validateSettingsSchema(input));
        expect(schema.groups[0].fields[0].default).toBe('9007199254740993');
      });

      it('accepts valid string default for date and datetime fields', () => {
        const input = {
          groups: [
            {
              key: 'dates',
              label: 'Даты',
              fields: [
                {
                  key: 'start_date',
                  type: 'date',
                  label: 'Дата начала',
                  default: '2026-09-17',
                },
                {
                  key: 'start_time',
                  type: 'datetime',
                  label: 'Время начала',
                  default: '2026-09-17T12:00:00Z',
                },
              ],
            },
          ],
        };

        const schema = expectSuccess(validateSettingsSchema(input));
        expect(schema.groups[0].fields[0].default).toBe('2026-09-17');
        expect(schema.groups[0].fields[1].default).toBe('2026-09-17T12:00:00Z');
      });

      it('accepts valid string default for json field', () => {
        const input = {
          groups: [
            {
              key: 'config',
              label: 'Конфиг',
              fields: [
                {
                  key: 'options',
                  type: 'json',
                  label: 'Опции',
                  default: '{"theme":"auto","retries":3}',
                },
              ],
            },
          ],
        };

        const schema = expectSuccess(validateSettingsSchema(input));
        expect(schema.groups[0].fields[0].default).toBe('{"theme":"auto","retries":3}');
      });

      const nonStringDefaults = [
        123,
        true,
        false,
        null,
        {},
        [],
      ];

      for (const badVal of nonStringDefaults) {
        it(`rejects non-string default: ${JSON.stringify(badVal)} with field=default and reason=invalid_value`, () => {
          const input = {
            groups: [
              {
                key: 'general',
                label: 'Общие',
                fields: [
                  {
                    key: 'site_name',
                    type: 'text',
                    label: 'Название сайта',
                    default: badVal,
                  },
                ],
              },
            ],
          };

          expectError(validateSettingsSchema(input), {
            field: 'default',
            reason: 'invalid_value',
          });
        });
      }

      it('rejects boolean default that does not coerce to boolean', () => {
        const input = {
          groups: [
            {
              key: 'features',
              label: 'Возможности',
              fields: [
                {
                  key: 'dark_mode',
                  type: 'boolean',
                  label: 'Тёмная тема',
                  default: 'not_a_bool',
                },
              ],
            },
          ],
        };

        expectError(validateSettingsSchema(input), {
          field: 'default',
          reason: 'invalid_value',
        });
      });

      it('rejects empty string default for boolean field', () => {
        const input = {
          groups: [
            {
              key: 'features',
              label: 'Возможности',
              fields: [
                {
                  key: 'dark_mode',
                  type: 'boolean',
                  label: 'Тёмная тема',
                  default: '',
                },
              ],
            },
          ],
        };

        expectError(validateSettingsSchema(input), {
          field: 'default',
          reason: 'invalid_value',
        });
      });

      it('rejects integer default that does not coerce to integer', () => {
        const input = {
          groups: [
            {
              key: 'limits',
              label: 'Лимиты',
              fields: [
                {
                  key: 'retries',
                  type: 'integer',
                  label: 'Повторы',
                  default: 'abc',
                },
              ],
            },
          ],
        };

        expectError(validateSettingsSchema(input), {
          field: 'default',
          reason: 'invalid_value',
        });
      });

      it('rejects fractional integer default', () => {
        const input = {
          groups: [
            {
              key: 'limits',
              label: 'Лимиты',
              fields: [
                {
                  key: 'retries',
                  type: 'integer',
                  label: 'Повторы',
                  default: '1.5',
                },
              ],
            },
          ],
        };

        expectError(validateSettingsSchema(input), {
          field: 'default',
          reason: 'invalid_value',
        });
      });

      it('rejects money default with decimal fractions', () => {
        const input = {
          groups: [
            {
              key: 'billing',
              label: 'Биллинг',
              fields: [
                {
                  key: 'limit',
                  type: 'money',
                  label: 'Лимит',
                  default: '10.50',
                },
              ],
            },
          ],
        };

        expectError(validateSettingsSchema(input), {
          field: 'default',
          reason: 'invalid_value',
        });
      });

      it('rejects money default with non-numeric string', () => {
        const input = {
          groups: [
            {
              key: 'billing',
              label: 'Биллинг',
              fields: [
                {
                  key: 'limit',
                  type: 'money',
                  label: 'Лимит',
                  default: 'not-money',
                },
              ],
            },
          ],
        };

        expectError(validateSettingsSchema(input), {
          field: 'default',
          reason: 'invalid_value',
        });
      });

      it('rejects date default with invalid calendar date', () => {
        const input = {
          groups: [
            {
              key: 'dates',
              label: 'Даты',
              fields: [
                {
                  key: 'target_date',
                  type: 'date',
                  label: 'Дата',
                  default: '2026-02-30',
                },
              ],
            },
          ],
        };

        expectError(validateSettingsSchema(input), {
          field: 'default',
          reason: 'invalid_value',
        });
      });

      it('rejects datetime default with invalid format', () => {
        const input = {
          groups: [
            {
              key: 'dates',
              label: 'Даты',
              fields: [
                {
                  key: 'target_time',
                  type: 'datetime',
                  label: 'Время',
                  default: 'not-a-datetime',
                },
              ],
            },
          ],
        };

        expectError(validateSettingsSchema(input), {
          field: 'default',
          reason: 'invalid_value',
        });
      });

      it('rejects json default with invalid json string', () => {
        const input = {
          groups: [
            {
              key: 'config',
              label: 'Конфиг',
              fields: [
                {
                  key: 'raw',
                  type: 'json',
                  label: 'Данные',
                  default: '{malformed:json}',
                },
              ],
            },
          ],
        };

        expectError(validateSettingsSchema(input), {
          field: 'default',
          reason: 'invalid_value',
        });
      });
    });

    describe('field simultaneously required and with default', () => {
      it('accepts field having both required: true and default value', () => {
        const input = {
          groups: [
            {
              key: 'general',
              label: 'Общие',
              fields: [
                {
                  key: 'timezone',
                  type: 'text',
                  label: 'Часовой пояс',
                  required: true,
                  default: 'UTC',
                },
              ],
            },
          ],
        };

        const schema = expectSuccess(validateSettingsSchema(input));
        expect(schema.groups[0].fields[0].required).toBe(true);
        expect(schema.groups[0].fields[0].default).toBe('UTC');
      });
    });

    describe('unknown property guard preservation on field', () => {
      const forbiddenFieldProps = ['widget', 'placeholder', 'options', 'extra_prop', 'validation'];

      for (const prop of forbiddenFieldProps) {
        it(`rejects unknown property ${prop} on field with reason=unknown_property`, () => {
          const input = {
            groups: [
              {
                key: 'general',
                label: 'Общие',
                fields: [
                  {
                    key: 'field1',
                    type: 'text',
                    label: 'Поле 1',
                    [prop]: 'something',
                  },
                ],
              },
            ],
          };

          expectError(validateSettingsSchema(input), {
            field: prop,
            reason: 'unknown_property',
          });
        });
      }
    });
  });

  describe('Part 2: validateSettingsValues function', () => {
    const canonicalSchema = {
      groups: [
        {
          key: 'channels',
          label: 'Каналы',
          fields: [
            {
              key: 'default_signature',
              type: 'text',
              label: 'Подпись по умолчанию',
              required: true,
              default: 'С уважением',
            },
            {
              key: 'auto_assign',
              type: 'boolean',
              label: 'Автоназначение',
              default: 'false',
            },
            {
              key: 'sla_hours',
              type: 'integer',
              label: 'SLA в часах',
              required: false,
            },
          ],
        },
        {
          key: 'finance',
          label: 'Финансы',
          fields: [
            {
              key: 'max_daily_limit',
              type: 'money',
              label: 'Дневной лимит',
              required: true,
            },
            {
              key: 'currency',
              type: 'text',
              label: 'Валюта',
              required: true,
              default: 'RUB',
            },
          ],
        },
      ],
    };

    describe('Schema input validation', () => {
      it('rejects invalid schema and returns schema validation error as-is', () => {
        const invalidSchema = {
          // missing groups
        };

        expectError(validateSettingsValues(invalidSchema, {}), {
          field: 'groups',
          reason: 'invalid_type',
        });
      });

      it('accepts valid schema with empty groups array', () => {
        const result = expectSuccess(validateSettingsValues({ groups: [] }, {}));
        expect(result).toEqual({});
        expect(Object.isFrozen(result)).toBe(true);
      });

      it('rejects non-object schema input', () => {
        expectError(validateSettingsValues(null, {}), {
          field: 'schema',
          reason: 'invalid_type',
        });

        expectError(validateSettingsValues(123, {}), {
          field: 'schema',
          reason: 'invalid_type',
        });
      });

      it('rejects schema with invalid field default and returns default invalid_value', () => {
        const badSchema = {
          groups: [
            {
              key: 'g',
              label: 'Группа',
              fields: [
                {
                  key: 'f',
                  type: 'integer',
                  label: 'Поле',
                  default: 'invalid_int',
                },
              ],
            },
          ],
        };

        expectError(validateSettingsValues(badSchema, {}), {
          field: 'default',
          reason: 'invalid_value',
        });
      });

      it('accepts raw valid schema object without prior parsing', () => {
        const values = {
          'channels.default_signature': 'Тест',
          'channels.auto_assign': 'true',
          'finance.max_daily_limit': '5000',
        };

        const result = expectSuccess(validateSettingsValues(canonicalSchema, values));
        expect(result['channels.default_signature']).toBe('Тест');
        expect(result['channels.auto_assign']).toBe(true);
        expect(result['finance.max_daily_limit']).toBe(5000n);
        expect(result['finance.currency']).toBe('RUB');
      });

      it('accepts pre-parsed schema output from validateSettingsSchema', () => {
        const parsed = expectSuccess(validateSettingsSchema(canonicalSchema));
        const values = {
          'channels.default_signature': 'Тест',
          'finance.max_daily_limit': '5000',
        };

        const result = expectSuccess(validateSettingsValues(parsed, values));
        expect(result['channels.default_signature']).toBe('Тест');
        expect(result['channels.auto_assign']).toBe(false);
        expect(result['finance.max_daily_limit']).toBe(5000n);
        expect(result['finance.currency']).toBe('RUB');
      });
    });

    describe('Flat keys format and unknown key rejection', () => {
      it('rejects unknown key not present in schema with field=values and reason=unknown_key', () => {
        const values = {
          'channels.default_signature': 'Тест',
          'finance.max_daily_limit': '5000',
          'channels.non_existent': 'val',
        };

        expectError(validateSettingsValues(canonicalSchema, values), {
          field: 'values',
          reason: 'unknown_key',
        });
      });

      it('rejects unknown group in values with field=values and reason=unknown_key', () => {
        const values = {
          'channels.default_signature': 'Тест',
          'finance.max_daily_limit': '5000',
          'unknown_group.foo': 'val',
        };

        expectError(validateSettingsValues(canonicalSchema, values), {
          field: 'values',
          reason: 'unknown_key',
        });
      });

      it('rejects bare field key without group prefix', () => {
        const values = {
          'default_signature': 'Тест',
          'finance.max_daily_limit': '5000',
        };

        expectError(validateSettingsValues(canonicalSchema, values), {
          field: 'values',
          reason: 'unknown_key',
        });
      });

      it('rejects bare group key without field suffix', () => {
        const values = {
          'channels': 'Тест',
          'channels.default_signature': 'Тест',
          'finance.max_daily_limit': '5000',
        };

        expectError(validateSettingsValues(canonicalSchema, values), {
          field: 'values',
          reason: 'unknown_key',
        });
      });

      it('rejects deeply nested dot key', () => {
        const values = {
          'channels.default_signature.nested': 'Тест',
          'channels.default_signature': 'Тест',
          'finance.max_daily_limit': '5000',
        };

        expectError(validateSettingsValues(canonicalSchema, values), {
          field: 'values',
          reason: 'unknown_key',
        });
      });
    });

    describe('Coercion of input string values to field types', () => {
      const allTypesSchema = {
        groups: [
          {
            key: 'types',
            label: 'Типы данных',
            fields: [
              { key: 'str', type: 'text', label: 'Текст' },
              { key: 'flag', type: 'boolean', label: 'Флаг' },
              { key: 'num', type: 'integer', label: 'Число' },
              { key: 'cost', type: 'money', label: 'Деньги' },
              { key: 'day', type: 'date', label: 'Дата' },
              { key: 'stamp', type: 'datetime', label: 'Время' },
              { key: 'payload', type: 'json', label: 'JSON' },
            ],
          },
        ],
      };

      it('coerces text values preserving raw string', () => {
        const result = expectSuccess(
          validateSettingsValues(allTypesSchema, { 'types.str': 'Привет, мир!' }),
        );
        expect(result['types.str']).toBe('Привет, мир!');
        expect(typeof result['types.str']).toBe('string');
      });

      it('coerces boolean values to boolean primitives', () => {
        const r1 = expectSuccess(
          validateSettingsValues(allTypesSchema, { 'types.flag': 'true' }),
        );
        expect(r1['types.flag']).toBe(true);
        expect(typeof r1['types.flag']).toBe('boolean');

        const r2 = expectSuccess(
          validateSettingsValues(allTypesSchema, { 'types.flag': '0' }),
        );
        expect(r2['types.flag']).toBe(false);
        expect(typeof r2['types.flag']).toBe('boolean');

        const r3 = expectSuccess(
          validateSettingsValues(allTypesSchema, { 'types.flag': 'yes' }),
        );
        expect(r3['types.flag']).toBe(true);
      });

      it('returns coerce error as-is when boolean value fails coercion', () => {
        expectError(
          validateSettingsValues(allTypesSchema, { 'types.flag': 'invalid_boolean' }),
          {
            field: 'value',
            reason: 'invalid_boolean',
          },
        );
      });

      it('coerces integer values to bigint primitives', () => {
        const result = expectSuccess(
          validateSettingsValues(allTypesSchema, { 'types.num': '42' }),
        );
        expect(result['types.num']).toBe(42n);
        expect(typeof result['types.num']).toBe('bigint');

        const negResult = expectSuccess(
          validateSettingsValues(allTypesSchema, { 'types.num': '-100' }),
        );
        expect(negResult['types.num']).toBe(-100n);
      });

      it('returns coerce error as-is when integer value fails coercion', () => {
        expectError(
          validateSettingsValues(allTypesSchema, { 'types.num': '1.5' }),
          {
            field: 'value',
            reason: 'invalid_integer',
          },
        );

        expectError(
          validateSettingsValues(allTypesSchema, { 'types.num': 'abc' }),
          {
            field: 'value',
            reason: 'invalid_integer',
          },
        );
      });

      it('coerces money values to bigint minor units', () => {
        const result = expectSuccess(
          validateSettingsValues(allTypesSchema, { 'types.cost': '2500' }),
        );
        expect(result['types.cost']).toBe(2500n);
        expect(typeof result['types.cost']).toBe('bigint');
      });

      it('returns coerce error as-is when money value fails coercion', () => {
        expectError(
          validateSettingsValues(allTypesSchema, { 'types.cost': '10.50' }),
          {
            field: 'value',
            reason: 'invalid_money',
          },
        );

        expectError(
          validateSettingsValues(allTypesSchema, { 'types.cost': 'abc' }),
          {
            field: 'value',
            reason: 'invalid_money',
          },
        );
      });

      it('coerces date values', () => {
        const result = expectSuccess(
          validateSettingsValues(allTypesSchema, { 'types.day': '2026-09-17' }),
        );
        expect(result['types.day']).toBe('2026-09-17');
      });

      it('returns coerce error as-is when date value fails coercion', () => {
        expectError(
          validateSettingsValues(allTypesSchema, { 'types.day': '2026-02-30' }),
          {
            field: 'value',
            reason: 'invalid_date',
          },
        );
      });

      it('coerces datetime values to normalized ISO-8601 UTC string', () => {
        const result = expectSuccess(
          validateSettingsValues(allTypesSchema, { 'types.stamp': '2026-09-17T15:00:00+03:00' }),
        );
        expect(result['types.stamp']).toBe('2026-09-17T12:00:00.000Z');
      });

      it('returns coerce error as-is when datetime value fails coercion', () => {
        expectError(
          validateSettingsValues(allTypesSchema, { 'types.stamp': 'invalid-datetime' }),
          {
            field: 'value',
            reason: 'invalid_datetime',
          },
        );
      });

      it('coerces json values returning raw string', () => {
        const jsonStr = '{"theme":"dark","nested":{"a":1}}';
        const result = expectSuccess(
          validateSettingsValues(allTypesSchema, { 'types.payload': jsonStr }),
        );
        expect(result['types.payload']).toBe(jsonStr);
      });

      it('returns coerce error as-is when json value fails coercion', () => {
        const badResult = validateSettingsValues(allTypesSchema, { 'types.payload': '{bad json' });
        expect(badResult.ok).toBe(false);
        if (!badResult.ok) {
          expect(badResult.error).toBeInstanceOf(ValidationError);
          expect(badResult.error.details.reason).toBe('invalid_json');
        }
      });
    });

    describe('Missing values, defaults substitution, and required fields', () => {
      it('substitutes default value when field value is missing', () => {
        const schema = {
          groups: [
            {
              key: 'main',
              label: 'Главная',
              fields: [
                {
                  key: 'greeting',
                  type: 'text',
                  label: 'Приветствие',
                  default: 'Добро пожаловать!',
                },
                {
                  key: 'items_per_page',
                  type: 'integer',
                  label: 'Записей на страницу',
                  default: '25',
                },
                {
                  key: 'notifications_enabled',
                  type: 'boolean',
                  label: 'Уведомления',
                  default: 'true',
                },
              ],
            },
          ],
        };

        const result = expectSuccess(validateSettingsValues(schema, {}));
        expect(result['main.greeting']).toBe('Добро пожаловать!');
        expect(result['main.items_per_page']).toBe(25n);
        expect(result['main.notifications_enabled']).toBe(true);
      });

      it('user-provided value overrides default value', () => {
        const schema = {
          groups: [
            {
              key: 'main',
              label: 'Главная',
              fields: [
                {
                  key: 'items_per_page',
                  type: 'integer',
                  label: 'Записей на страницу',
                  default: '25',
                },
              ],
            },
          ],
        };

        const result = expectSuccess(
          validateSettingsValues(schema, { 'main.items_per_page': '50' }),
        );
        expect(result['main.items_per_page']).toBe(50n);
      });

      it('omits optional field without default from result when value is missing', () => {
        const schema = {
          groups: [
            {
              key: 'main',
              label: 'Главная',
              fields: [
                {
                  key: 'notes',
                  type: 'text',
                  label: 'Заметки',
                  required: false,
                },
                {
                  key: 'author',
                  type: 'text',
                  label: 'Автор',
                },
                {
                  key: 'active',
                  type: 'boolean',
                  label: 'Активен',
                  default: 'true',
                },
              ],
            },
          ],
        };

        const result = expectSuccess(validateSettingsValues(schema, {}));
        expect('main.notes' in result).toBe(false);
        expect('main.author' in result).toBe(false);
        expect(result['main.active']).toBe(true);
      });

      it('rejects missing required field without default with field=<group.field> and reason=required', () => {
        const schema = {
          groups: [
            {
              key: 'auth',
              label: 'Авторизация',
              fields: [
                {
                  key: 'api_key',
                  type: 'text',
                  label: 'API ключ',
                  required: true,
                },
              ],
            },
          ],
        };

        expectError(validateSettingsValues(schema, {}), {
          field: 'auth.api_key',
          reason: 'required',
        });
      });

      it('criterion 7: field simultaneously required and with default succeeds and substitutes default when missing', () => {
        const schema = {
          groups: [
            {
              key: 'app',
              label: 'Приложение',
              fields: [
                {
                  key: 'theme',
                  type: 'text',
                  label: 'Тема оформления',
                  required: true,
                  default: 'system',
                },
                {
                  key: 'timeout_sec',
                  type: 'integer',
                  label: 'Таймаут (сек)',
                  required: true,
                  default: '30',
                },
                {
                  key: 'debug_mode',
                  type: 'boolean',
                  label: 'Режим отладки',
                  required: true,
                  default: 'false',
                },
              ],
            },
          ],
        };

        const result = expectSuccess(validateSettingsValues(schema, {}));
        expect(result['app.theme']).toBe('system');
        expect(result['app.timeout_sec']).toBe(30n);
        expect(result['app.debug_mode']).toBe(false);
      });
    });

    describe('Criterion 6: Money precision (> MAX_SAFE_INTEGER) without loss', () => {
      it('processes money value greater than Number.MAX_SAFE_INTEGER preserving full precision', () => {
        const schema = {
          groups: [
            {
              key: 'treasury',
              label: 'Казначейство',
              fields: [
                {
                  key: 'max_transaction',
                  type: 'money',
                  label: 'Максимальная транзакция',
                  required: true,
                },
              ],
            },
          ],
        };

        const rawLargeAmount = '9007199254740993';
        const expectedBigInt = 9007199254740993n;

        const result = expectSuccess(
          validateSettingsValues(schema, {
            'treasury.max_transaction': rawLargeAmount,
          }),
        );

        expect(typeof result['treasury.max_transaction']).toBe('bigint');
        expect(result['treasury.max_transaction']).toBe(expectedBigInt);
        expect(result['treasury.max_transaction'].toString()).toBe(rawLargeAmount);
      });

      it('processes huge money default value greater than Number.MAX_SAFE_INTEGER preserving full precision', () => {
        const rawHugeAmount = '9876543210987654321';
        const expectedHugeBigInt = 9876543210987654321n;

        const schema = {
          groups: [
            {
              key: 'treasury',
              label: 'Казначейство',
              fields: [
                {
                  key: 'sovereign_wealth_fund',
                  type: 'money',
                  label: 'Суверенный фонд',
                  required: true,
                  default: rawHugeAmount,
                },
              ],
            },
          ],
        };

        const result = expectSuccess(validateSettingsValues(schema, {}));
        expect(typeof result['treasury.sovereign_wealth_fund']).toBe('bigint');
        expect(result['treasury.sovereign_wealth_fund']).toBe(expectedHugeBigInt);
        expect(result['treasury.sovereign_wealth_fund'].toString()).toBe(rawHugeAmount);
      });
    });

    describe('Freezing of returned result', () => {
      it('returns an Object.isFrozen result record', () => {
        const schema = {
          groups: [
            {
              key: 'settings',
              label: 'Настройки',
              fields: [
                {
                  key: 'app_title',
                  type: 'text',
                  label: 'Заголовок',
                  default: 'Krona',
                },
              ],
            },
          ],
        };

        const result = expectSuccess(validateSettingsValues(schema, {}));
        expect(Object.isFrozen(result)).toBe(true);

        expect(() => {
          (result as Record<string, unknown>)['settings.app_title'] = 'Modified';
        }).toThrow();

        expect(() => {
          (result as Record<string, unknown>)['new_key'] = 'New';
        }).toThrow();
      });
    });

    describe('Complex multi-group and multi-field settings', () => {
      it('correctly handles complex schema with mixed required, optional, defaults, and overrides', () => {
        const complexSchema = {
          groups: [
            {
              key: 'general',
              label: 'Общие',
              fields: [
                {
                  key: 'site_title',
                  type: 'text',
                  label: 'Заголовок',
                  required: true,
                  default: 'Портал',
                },
                {
                  key: 'maintenance_mode',
                  type: 'boolean',
                  label: 'Техобслуживание',
                  default: 'false',
                },
                {
                  key: 'announcement',
                  type: 'text',
                  label: 'Объявление',
                },
              ],
            },
            {
              key: 'limits',
              label: 'Лимиты',
              fields: [
                {
                  key: 'daily_budget',
                  type: 'money',
                  label: 'Дневной бюджет',
                  required: true,
                },
                {
                  key: 'max_users',
                  type: 'integer',
                  label: 'Максимум пользователей',
                  default: '100',
                },
              ],
            },
          ],
        };

        const values = {
          'general.maintenance_mode': 'true',
          'limits.daily_budget': '750000',
        };

        const result = expectSuccess(validateSettingsValues(complexSchema, values));
        expect(result).toEqual({
          'general.site_title': 'Портал',
          'general.maintenance_mode': true,
          'limits.daily_budget': 750000n,
          'limits.max_users': 100n,
        });
        expect('general.announcement' in result).toBe(false);
        expect(Object.isFrozen(result)).toBe(true);
      });
    });

    describe('Acceptance Criteria 4: Direct corruption guards', () => {
      it('corruption 1 guard: fails if required field stops requiring a value', () => {
        const schema = {
          groups: [
            {
              key: 'grp',
              label: 'Группа',
              fields: [
                {
                  key: 'mandatory_field',
                  type: 'text',
                  label: 'Обязательное поле',
                  required: true,
                },
              ],
            },
          ],
        };

        expectError(validateSettingsValues(schema, {}), {
          field: 'grp.mandatory_field',
          reason: 'required',
        });
      });

      it('corruption 2 guard: fails if default stops being applied when value is missing', () => {
        const schema = {
          groups: [
            {
              key: 'grp',
              label: 'Группа',
              fields: [
                {
                  key: 'defaulted_field',
                  type: 'text',
                  label: 'Поле с умолчанием',
                  default: 'my_default',
                },
              ],
            },
          ],
        };

        const res = expectSuccess(validateSettingsValues(schema, {}));
        expect(res['grp.defaulted_field']).toBe('my_default');
      });

      it('corruption 3 guard: fails if default stops being verified for coercibility during schema validation', () => {
        const schema = {
          groups: [
            {
              key: 'grp',
              label: 'Группа',
              fields: [
                {
                  key: 'int_with_bad_default',
                  type: 'integer',
                  label: 'Число',
                  default: 'not_an_integer',
                },
              ],
            },
          ],
        };

        expectError(validateSettingsSchema(schema), {
          field: 'default',
          reason: 'invalid_value',
        });
      });

      it('corruption 4 guard: fails if unknown values key is silently ignored instead of rejected', () => {
        const schema = {
          groups: [
            {
              key: 'grp',
              label: 'Группа',
              fields: [
                {
                  key: 'known_field',
                  type: 'text',
                  label: 'Известное поле',
                  default: 'ok',
                },
              ],
            },
          ],
        };

        expectError(
          validateSettingsValues(schema, {
            'grp.known_field': 'hello',
            'grp.typo_field': 'fail_me',
          }),
          {
            field: 'values',
            reason: 'unknown_key',
          },
        );
      });

      it('corruption 5 guard: fails if value stops being coerced to field type', () => {
        const schema = {
          groups: [
            {
              key: 'grp',
              label: 'Группа',
              fields: [
                { key: 'flag', type: 'boolean', label: 'Флаг' },
                { key: 'count', type: 'integer', label: 'Счётчик' },
                { key: 'amount', type: 'money', label: 'Сумма' },
              ],
            },
          ],
        };

        const res = expectSuccess(
          validateSettingsValues(schema, {
            'grp.flag': 'true',
            'grp.count': '10',
            'grp.amount': '250',
          }),
        );

        expect(typeof res['grp.flag']).toBe('boolean');
        expect(res['grp.flag']).toBe(true);

        expect(typeof res['grp.count']).toBe('bigint');
        expect(res['grp.count']).toBe(10n);

        expect(typeof res['grp.amount']).toBe('bigint');
        expect(res['grp.amount']).toBe(250n);
      });

      it('corruption 6 guard: fails if required stops checking for boolean type', () => {
        const schema = {
          groups: [
            {
              key: 'grp',
              label: 'Группа',
              fields: [
                {
                  key: 'fld',
                  type: 'text',
                  label: 'Поле',
                  required: 'true',
                },
              ],
            },
          ],
        };

        expectError(validateSettingsSchema(schema), {
          field: 'required',
          reason: 'invalid_type',
        });
      });

      it('corruption 7 guard: fails if unknown properties on field are allowed', () => {
        const schema = {
          groups: [
            {
              key: 'grp',
              label: 'Группа',
              fields: [
                {
                  key: 'fld',
                  type: 'text',
                  label: 'Поле',
                  unauthorized_property: 123,
                },
              ],
            },
          ],
        };

        expectError(validateSettingsSchema(schema), {
          field: 'unauthorized_property',
          reason: 'unknown_property',
        });
      });

      it('corruption 8 guard: fails if reserved keys prohibition is removed', () => {
        const schema = {
          groups: [
            {
              key: 'grp',
              label: 'Группа',
              fields: [
                {
                  key: 'tenant_id',
                  type: 'text',
                  label: 'Тенант',
                },
              ],
            },
          ],
        };

        expectError(validateSettingsSchema(schema), {
          field: 'key',
          reason: 'reserved_key',
        });
      });
    });
  });
});
