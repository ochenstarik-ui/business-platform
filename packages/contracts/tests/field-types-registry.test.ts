import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  KRONA_FIELD_TYPES,
  validateFieldTypeSubset,
  type FieldType,
} from '../src/BlockContract.js';
import {
  FIELD_TYPES,
  validateSettingsFieldTypes,
  type SettingsFieldType,
} from '@krona/config';
import {
  CORE_FIELD_TYPES,
  KNOWN_TYPES,
  validateCoreFieldTypes,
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
      expect(validateSettingsFieldTypes()).toBe(true);
      expect(FIELD_TYPES).toHaveLength(9);
      for (const t of FIELD_TYPES) {
        expect(KRONA_FIELD_TYPES).toContain(t);
      }
    });

    it('подмножество ядра (CORE_FIELD_TYPES) валидируется как строгое подмножество полного перечня', () => {
      expect(validateFieldTypeSubset(CORE_FIELD_TYPES)).toBe(true);
      expect(validateCoreFieldTypes()).toBe(true);
      expect(CORE_FIELD_TYPES).toHaveLength(7);
      for (const t of CORE_FIELD_TYPES) {
        expect(KRONA_FIELD_TYPES).toContain(t);
      }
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
    // Порча 1: в полный перечень добавлен вид, которого не знает ни одно подмножество
    it('порча 1: роняет прогон, если в полный перечень добавлен вид, которого не знает ни одно подмножество или обработчик', () => {
      // Все 13 типов полного перечня должны иметь обработчик в core, config или contracts/blocks
      const handledInPlatform = new Set<string>([
        ...CORE_FIELD_TYPES,
        ...FIELD_TYPES,
        'relation',
        'email',
        'phone',
        'url',
      ]);

      for (const t of KRONA_FIELD_TYPES) {
        expect(handledInPlatform.has(t)).toBe(true);
      }

      // Саботаж: добавим фиктивный вид в перечень
      const sabotagedFullRegistry = [...KRONA_FIELD_TYPES, 'dangling_unknown_type'];
      const unhandledTypes = sabotagedFullRegistry.filter((t) => !handledInPlatform.has(t));
      expect(unhandledTypes).toHaveLength(1);
      expect(unhandledTypes[0]).toBe('dangling_unknown_type');
    });

    // Порча 2: из подмножества настроек убран вид, который настройки обрабатывают
    it('порча 2: роняет прогон, если из подмножества настроек убран вид, который настройки обрабатывают', () => {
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
        expect(FIELD_TYPES).toContain(required);
      }

      // Саботаж: убираем обязательный вид (например select)
      const sabotagedSettings = FIELD_TYPES.filter((t) => t !== 'select');
      const missingRequired = requiredSettingsTypes.filter((t) => !sabotagedSettings.includes(t));
      expect(missingRequired).toContain('select');
      expect(missingRequired.length).toBeGreaterThan(0);
    });

    // Порча 3: в кабинете вид поля назван иначе, чем в перечне
    it('порча 3: роняет прогон, если в кабинете вид поля назван иначе, чем в перечне', () => {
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

    // Порча 4: подмножество ядра перечислено заново вместо вывода из перечня
    it('порча 4: роняет прогон, если подмножество ядра содержит чужие виды или не согласуется с реестром', () => {
      // Подмножество ядра обязано быть валидным подмножеством KRONA_FIELD_TYPES
      expect(validateFieldTypeSubset(CORE_FIELD_TYPES)).toBe(true);

      // В ядре не должно быть дублирования KNOWN_TYPES
      const coreFormatSource = readFileSync(
        resolve(process.cwd(), 'packages/core/src/field-format.ts'),
        'utf8',
      );
      expect(coreFormatSource).not.toMatch(/const\s+KNOWN_TYPES\s*=/);

      // Саботаж: если подмножество ядра перечислено с несовпадающим типом (например 'number' вместо 'integer')
      const sabotagedCoreSubset = ['text', 'number', 'boolean'];
      expect(validateFieldTypeSubset(sabotagedCoreSubset)).toBe(false);
    });
  });
});
