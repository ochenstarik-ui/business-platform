import { describe, expect, it } from 'vitest';
import {
  FIELD_TYPES,
  normalizeSettingsSchema,
  type SettingsFieldType,
  type SettingsSchema,
} from '../src/index.js';
import { isOk, KRONA_FIELD_TYPES } from '@krona/core';

describe('FND-CFG-37 — Виды полей настроек (packages/config)', () => {
  it('FIELD_TYPES содержит ровно 9 видов полей настроек', () => {
    expect(FIELD_TYPES).toHaveLength(9);
    expect(new Set(FIELD_TYPES).size).toBe(9);
  });

  it('FIELD_TYPES содержит integer и не содержит устаревший number (docs/52)', () => {
    expect(FIELD_TYPES).toContain('integer');
    expect(FIELD_TYPES).not.toContain('number');
    expect(FIELD_TYPES).not.toContain('float');
    expect(FIELD_TYPES).not.toContain('decimal');
  });

  it('содержит все 9 канонических видов настроек платформы', () => {
    const expected: readonly SettingsFieldType[] = [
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
    for (const t of expected) {
      expect(FIELD_TYPES).toContain(t);
    }
  });

  it('FIELD_TYPES является строгим подмножеством KRONA_FIELD_TYPES', () => {
    expect(FIELD_TYPES).toHaveLength(9);
    for (const t of FIELD_TYPES) {
      expect(KRONA_FIELD_TYPES).toContain(t);
    }
  });

  it('normalizeSettingsSchema принимает и нормализует каждый из 9 типов полей', () => {
    for (const type of FIELD_TYPES) {
      const field: Record<string, unknown> = {
        key: `field_${type}`,
        type,
        label: `Label for ${type}`,
      };
      if (type === 'select' || type === 'multiselect') {
        field.options = [{ value: 'opt1', label: 'Option 1' }];
      }

      const schema: SettingsSchema = {
        groups: [
          {
            key: 'general',
            label: 'General',
            fields: [field as unknown as SettingsSchema['groups'][number]['fields'][number]],
          },
        ],
      };

      const result = normalizeSettingsSchema(schema);
      expect(isOk(result)).toBe(true);
      if (isOk(result)) {
        expect(result.value.groups[0].fields[0].type).toBe(type);
      }
    }
  });
});
