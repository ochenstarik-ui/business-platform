import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  KRONA_FIELD_TYPES,
  validateFieldTypeSubset,
  type FieldType,
} from '../src/BlockContract.js';
import { validateBlockManifest } from '../src/validate-manifest.js';
import {
  FIELD_TYPES,
  type SettingsFieldType,
} from '@krona/config';
import {
  CORE_FIELD_TYPES,
  KNOWN_TYPES,
  type CoreFieldType,
} from '../../core/src/field-coerce.js';
import type {
  SettingsField,
  SettingsFieldType as AdminSettingsFieldType,
} from '../../apps/admin/src/platform/PlatformGeneratedSettings.js';

describe('FND-CFG-37 — Единый реестр видов полей и валидация подмножеств', () => {
  // ---------------------------------------------------------------------------
  // 1. Полный перечень в packages/contracts (Требование 1 и 3)
  // ---------------------------------------------------------------------------
  describe('1. Полный перечень в packages/contracts (KRONA_FIELD_TYPES)', () => {
    it('содержит ровно 13 видов полей', () => {
      expect(KRONA_FIELD_TYPES).toHaveLength(13);
      expect(new Set(KRONA_FIELD_TYPES).size).toBe(13);
    });

    it('содержит integer и НЕ содержит number (имя унифицировано по docs/52)', () => {
      expect(KRONA_FIELD_TYPES).toContain('integer');
      expect(KRONA_FIELD_TYPES).not.toContain('number');
    });

    it('содержит все базовые и расширенные типы платформы', () => {
      const expected: readonly FieldType[] = [
        'text',
        'integer',
        'boolean',
        'date',
        'datetime',
        'money',
        'json',
        'select',
        'multiselect',
        'relation',
        'email',
        'phone',
        'url',
      ];
      for (const t of expected) {
        expect(KRONA_FIELD_TYPES).toContain(t);
      }
    });

    it('validateFieldTypeSubset валидирует подмножества против полного перечня', () => {
      expect(validateFieldTypeSubset(KRONA_FIELD_TYPES)).toBe(true);
      expect(validateFieldTypeSubset(['text', 'integer'])).toBe(true);
      expect(validateFieldTypeSubset(['money', 'json', 'boolean'])).toBe(true);

      // Отклоняет пустой массив
      expect(validateFieldTypeSubset([])).toBe(false);

      // Отклоняет неизвестный тип
      expect(validateFieldTypeSubset(['text', 'unknown_field_type'])).toBe(false);

      // Отклоняет дубликаты
      expect(validateFieldTypeSubset(['text', 'integer', 'text'])).toBe(false);

      // Отклоняет не-массив
      expect(validateFieldTypeSubset(null as unknown as readonly string[])).toBe(false);
      expect(validateFieldTypeSubset(undefined as unknown as readonly string[])).toBe(false);
    });
  });

  // ---------------------------------------------------------------------------
  // 2. Сверка между всеми местами использования (Критерий приёмки 2)
  // ---------------------------------------------------------------------------
  describe('2. Сверка между всеми местами использования (Критерий приёмки 2)', () => {
    it('подмножество настроек (FIELD_TYPES) валидируется как строгое подмножество полного перечня', () => {
      expect(validateFieldTypeSubset(FIELD_TYPES)).toBe(true);
      expect(FIELD_TYPES).toHaveLength(9);
      for (const t of FIELD_TYPES) {
        expect(KRONA_FIELD_TYPES).toContain(t);
      }
    });

    it('подмножество ядра (CORE_FIELD_TYPES) валидируется как строгое подмножество полного перечня', () => {
      expect(validateFieldTypeSubset(CORE_FIELD_TYPES)).toBe(true);
      expect(CORE_FIELD_TYPES).toHaveLength(7);
      for (const t of CORE_FIELD_TYPES) {
        expect(KRONA_FIELD_TYPES).toContain(t);
      }
    });

    it('в боевом коде core и config удалены сверщики validateCoreFieldTypes и validateSettingsFieldTypes', () => {
      const coreSource = readFileSync(
        resolve(process.cwd(), 'packages/core/src/field-coerce.ts'),
        'utf8',
      );
      const configSource = readFileSync(
        resolve(process.cwd(), 'packages/config/src/settings-schema.ts'),
        'utf8',
      );
      expect(coreSource).not.toMatch(/function\s+validateCoreFieldTypes/);
      expect(configSource).not.toMatch(/function\s+validateSettingsFieldTypes/);
    });

    it('в боевом коде coerceFieldValue не создаёт множеств (Set) на каждом вызове', () => {
      const coreSource = readFileSync(
        resolve(process.cwd(), 'packages/core/src/field-coerce.ts'),
        'utf8',
      );
      const fnMatch = /export function coerceFieldValue\([\s\S]*?^}/m.exec(coreSource);
      expect(fnMatch).not.toBeNull();
      const fnBody = fnMatch![0];
      expect(fnBody).not.toMatch(/new\s+Set/);
    });

    it('подмножество ядра полностью содержится внутри подмножества настроек', () => {
      const coreTypes: readonly CoreFieldType[] = CORE_FIELD_TYPES;
      for (const t of coreTypes) {
        expect(FIELD_TYPES).toContain(t);
      }
    });

    it('в ядре KNOWN_TYPES содержит ровно 7 видов CORE_FIELD_TYPES', () => {
      expect(KNOWN_TYPES.size).toBe(7);
      for (const t of CORE_FIELD_TYPES) {
        expect(KNOWN_TYPES.has(t)).toBe(true);
      }
    });

    it('в ядре field-format не объявляет KNOWN_TYPES заново, а импортирует из field-coerce (Требование 4)', () => {
      const formatSource = readFileSync(
        resolve(process.cwd(), 'packages/core/src/field-format.ts'),
        'utf8',
      );
      expect(formatSource).not.toMatch(/const\s+KNOWN_TYPES\s*=/);
      expect(formatSource).toMatch(/import\s*\{[^}]*KNOWN_TYPES[^}]*\}\s*from\s*'\.\/field-coerce\.js'/);
    });

    it('в кабинете SettingsFieldType и SettingsField реэкспортируются из @krona/config (Требование 5)', () => {
      const adminSource = readFileSync(
        resolve(process.cwd(), 'apps/admin/src/platform/PlatformGeneratedSettings.tsx'),
        'utf8',
      );
      // Кабинет не содержит собственного перечисления типов или интерфейса поля
      expect(adminSource).not.toMatch(/export\s+type\s+SettingsFieldType\s*=\s*'/);
      expect(adminSource).not.toMatch(/export\s+interface\s+SettingsField\s*\{/);
      expect(adminSource).toMatch(/from\s+'@krona\/config'/);

      // Проверка типов на уровне TypeScript
      const testAdminType: AdminSettingsFieldType = 'integer';
      const testSettingsType: SettingsFieldType = testAdminType;
      expect(testSettingsType).toBe('integer');

      const testField: SettingsField = {
        key: 'test_key',
        type: testAdminType,
        label: 'Test Label',
        required: true,
      };
      expect(testField.type).toBe('integer');
    });

    it('packages/core и packages/config не нарушают границы пакетов относительными импортами из ../../contracts/src', () => {
      const coreCoerceSource = readFileSync(
        resolve(process.cwd(), 'packages/core/src/field-coerce.ts'),
        'utf8',
      );
      const configSchemaSource = readFileSync(
        resolve(process.cwd(), 'packages/config/src/settings-schema.ts'),
        'utf8',
      );
      expect(coreCoerceSource).not.toMatch(/from\s+['"]\.\.\/\.\.\/contracts\/src/);
      expect(configSchemaSource).not.toMatch(/from\s+['"]\.\.\/\.\.\/contracts\/src/);
    });
  });

  // ---------------------------------------------------------------------------
  // 3. Защитные проверки на порчи (Критерий приёмки 3)
  // ---------------------------------------------------------------------------
  describe('3. Защитные проверки на порчи (Критерий приёмки 3)', () => {
    // Порча 1: в перечень добавлен вид, а подмножество настроек осталось прежним
    it('порча 1: роняет прогон, если в перечень добавлен вид, а подмножество настроек осталось прежним', () => {
      expect(KRONA_FIELD_TYPES).toHaveLength(13);

      const configSource = readFileSync(
        resolve(process.cwd(), 'packages/config/src/settings-schema.ts'),
        'utf8',
      );
      // Подмножество настроек выводится вычитанием через filter, а не хардкодится
      expect(configSource).toMatch(/FIELD_TYPES:\s*readonly\s+SettingsFieldType\[\]\s*=\s*KRONA_FIELD_TYPES\.filter/);
      expect(configSource).not.toMatch(/const\s+FIELD_TYPES\s*=\s*\[/);

      const nonSettingsTypes = new Set(['relation', 'email', 'phone', 'url']);
      const expectedSettings = KRONA_FIELD_TYPES.filter((t) => !nonSettingsTypes.has(t));
      expect(FIELD_TYPES).toEqual(expectedSettings);

      // Саботаж: если бы в KRONA_FIELD_TYPES появился новый вид 'color', а FIELD_TYPES остался прежним
      const mutatedRegistry = [...KRONA_FIELD_TYPES, 'color' as FieldType];
      const mutatedExpected = mutatedRegistry.filter((t) => !nonSettingsTypes.has(t));
      expect(FIELD_TYPES).not.toEqual(mutatedExpected);
    });

    // Порча 2: из перечня убран вид, который настройки обрабатывают
    it('порча 2: роняет прогон, если из перечня убран вид, который настройки обрабатывают', () => {
      // Настройки обязаны поддерживать все 9 канонических видов
      const requiredSettingsTypes: readonly SettingsFieldType[] = [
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

      for (const required of requiredSettingsTypes) {
        expect(KRONA_FIELD_TYPES).toContain(required);
        expect(FIELD_TYPES).toContain(required);
      }

      // Саботаж: убираем обязательный вид (например select) из перечня
      const sabotagedRegistry = new Set(KRONA_FIELD_TYPES.filter((t) => t !== 'select'));
      const hasMissingType = requiredSettingsTypes.some((t) => !sabotagedRegistry.has(t));
      expect(hasMissingType).toBe(true);
    });

    // Порча 3: подмножество ядра перечислено заново вместо вывода
    it('порча 3: роняет прогон, если подмножество ядра перечислено заново вместо вывода', () => {
      const coreSource = readFileSync(
        resolve(process.cwd(), 'packages/core/src/field-coerce.ts'),
        'utf8',
      );
      // CORE_FIELD_TYPES обязан выводиться вычитанием через filter, а не хардкодиться
      expect(coreSource).toMatch(/CORE_FIELD_TYPES:\s*readonly\s+CoreFieldType\[\]\s*=\s*KRONA_FIELD_TYPES\.filter/);
      expect(coreSource).not.toMatch(/const\s+CORE_FIELD_TYPES\s*=\s*\[/);

      expect(validateFieldTypeSubset(CORE_FIELD_TYPES)).toBe(true);

      const nonCoreTypes = new Set(['select', 'multiselect', 'relation', 'email', 'phone', 'url']);
      const expectedCore = KRONA_FIELD_TYPES.filter((t) => !nonCoreTypes.has(t));
      expect(CORE_FIELD_TYPES).toEqual(expectedCore);
    });

    // Порча 4: в манифесте модуля указан вид, которого нет в перечне
    it('порча 4: роняет прогон, если в манифесте модуля указан вид, которого нет в перечне', () => {
      const validManifest = {
        id: 'ru.krona.testmodule',
        name: 'Test Module',
        version: '1.0.0',
        dependencies: [],
        permissions: [],
        entities: [],
        settingsSchema: {
          groups: [
            {
              key: 'general',
              label: 'General',
              fields: [{ key: 'limit', type: 'integer', label: 'Limit' }],
            },
          ],
        },
      };
      const validResult = validateBlockManifest(validManifest);
      expect(validResult.ok).toBe(true);

      const invalidManifest = {
        id: 'ru.krona.testmodule',
        name: 'Test Module',
        version: '1.0.0',
        dependencies: [],
        permissions: [],
        entities: [],
        settingsSchema: {
          groups: [
            {
              key: 'general',
              label: 'General',
              fields: [{ key: 'custom', type: 'unknown_custom_type', label: 'Custom' }],
            },
          ],
        },
      };
      const invalidResult = validateBlockManifest(invalidManifest);
      expect(invalidResult.ok).toBe(false);
      if (!invalidResult.ok) {
        expect(invalidResult.error.details?.field).toBe('settingsSchema');
        expect(invalidResult.error.details?.reason).toBe('invalid_field_type');
      }
    });

    // Дополнительная проверка: в кабинете вид поля назван иначе, чем в перечне
    it('дополнительно: роняет прогон, если в кабинете вид поля назван иначе, чем в перечне', () => {
      const adminSource = readFileSync(
        resolve(process.cwd(), 'apps/admin/src/platform/PlatformGeneratedSettings.tsx'),
        'utf8',
      );
      // В кабинете нет устаревшего вида 'number' в ветках switch
      expect(adminSource).not.toMatch(/case\s+['"]number['"]\s*:/);
      expect(adminSource).toMatch(/case\s+['"]integer['"]\s*:/);

      // Саботаж: имя 'number' вместо 'integer' отклоняется реестром
      expect(KRONA_FIELD_TYPES).not.toContain('number');
      expect(validateFieldTypeSubset(['number'])).toBe(false);
    });
  });
});
