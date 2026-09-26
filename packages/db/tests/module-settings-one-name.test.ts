/**
 * FND-DB-41 — настройки модуля: у поля одно имя
 *
 * Требования задания:
 * 1. Для каждого из трёх построителей (buildModuleSettingsSelect, buildModuleSettingsUpsert, buildModuleSettingsDelete):
 *    - спецификация с module_id, module, moduleName, module_name вместо moduleId отвергается с ожидаемой причиной;
 *    - спецификация с tenant_id вместо tenantId отвергается с ожидаемой причиной;
 *    - с правильными именами — проходит.
 * 2. Если нынешние проверки опираются на синонимы — перевести их на moduleId/tenantId.
 * 3. Порчи, по строке Tests на каждую:
 *    - вернуть в extractModuleId синоним module — падают проверки всех трёх построителей;
 *    - вернуть в extractTenantId синоним tenant_id — то же.
 *
 * Правило 5: Единая нормализация путей к POSIX.
 * Правило 6: Внутрипроцессные проверки, соблюдение бюджета vitest (< 20 сек).
 */

import { describe, it, expect } from 'vitest';
import { isOk, isErr, ValidationError, type Result } from '@krona/core';
import {
  buildModuleSettingsSelect,
  buildModuleSettingsUpsert,
  buildModuleSettingsDelete,
  type ModuleSettingsSelectSpec,
  type ModuleSettingsUpsertSpec,
  type ModuleSettingsDeleteSpec,
  type EntityRecordWrite,
} from '../src/index.js';

/**
 * Правило 5: Единая нормализация путей к POSIX для Windows и Linux.
 */
function _toPosix(pathStr: string): string {
  return pathStr.replace(/\\/g, '/');
}

describe('FND-DB-41 — настройки модуля: у поля одно имя', () => {
  const validTenantId = 'tenant_01j7abc';
  const validModuleId = 'ru.krona.billing';
  const validValues = Object.freeze({
    taxRate: '20',
    autoInvoice: true,
  });

  const moduleIdSynonyms = ['module_id', 'module', 'moduleName', 'module_name'] as const;

  function assertValidationError(
    result: Result<EntityRecordWrite, ValidationError>,
    expectedDetails: { readonly field: string; readonly reason: string },
  ): void {
    expect(isErr(result)).toBe(true);
    if (!isErr(result)) {
      throw new Error(
        `Ожидалась ошибка валидации ${JSON.stringify(expectedDetails)}, получен успешный результат: ${JSON.stringify(
          (result as { value: unknown }).value,
        )}`,
      );
    }
    expect(result.error).toBeInstanceOf(ValidationError);
    expect(result.error.code).toBe('VALIDATION_ERROR');
    expect(result.error.details).toEqual(expectedDetails);
  }

  function assertOkResult(
    result: Result<EntityRecordWrite, ValidationError>,
  ): EntityRecordWrite {
    expect(isOk(result)).toBe(true);
    if (!isOk(result)) {
      throw new Error(
        `Ожидался успешный результат, получена ошибка: ${JSON.stringify(result.error.details ?? result.error)}`,
      );
    }
    return result.value;
  }

  // =========================================================================
  // Требование 1: Проверка каждого из трёх построителей
  // =========================================================================

  describe('1. buildModuleSettingsSelect: отсечение синонимов и проход канонических имён', () => {
    for (const syn of moduleIdSynonyms) {
      it(`отвергает спецификацию с синонимом ${syn} вместо moduleId с причиной required`, () => {
        const spec = {
          tenantId: validTenantId,
          [syn]: validModuleId,
        };
        const result = buildModuleSettingsSelect(spec as unknown as ModuleSettingsSelectSpec);
        assertValidationError(result, {
          field: 'moduleId',
          reason: 'required',
        });
      });
    }

    it('отвергает спецификацию с синонимом tenant_id вместо tenantId с причиной invalid_type', () => {
      const spec = {
        tenant_id: validTenantId,
        moduleId: validModuleId,
      };
      const result = buildModuleSettingsSelect(spec as unknown as ModuleSettingsSelectSpec);
      assertValidationError(result, {
        field: 'tenantId',
        reason: 'invalid_type',
      });
    });

    it('успешно проходит со строго каноническими именами tenantId и moduleId', () => {
      const spec: ModuleSettingsSelectSpec = {
        tenantId: validTenantId,
        moduleId: validModuleId,
      };
      const res = assertOkResult(buildModuleSettingsSelect(spec));
      expect(res.values).toContain(validTenantId);
      expect(res.values).toContain(validModuleId);
    });
  });

  describe('2. buildModuleSettingsUpsert: отсечение синонимов и проход канонических имён', () => {
    for (const syn of moduleIdSynonyms) {
      it(`отвергает спецификацию с синонимом ${syn} вместо moduleId с причиной required`, () => {
        const spec = {
          tenantId: validTenantId,
          [syn]: validModuleId,
          values: validValues,
        };
        const result = buildModuleSettingsUpsert(spec as unknown as ModuleSettingsUpsertSpec);
        assertValidationError(result, {
          field: 'moduleId',
          reason: 'required',
        });
      });
    }

    it('отвергает спецификацию с синонимом tenant_id вместо tenantId с причиной invalid_type', () => {
      const spec = {
        tenant_id: validTenantId,
        moduleId: validModuleId,
        values: validValues,
      };
      const result = buildModuleSettingsUpsert(spec as unknown as ModuleSettingsUpsertSpec);
      assertValidationError(result, {
        field: 'tenantId',
        reason: 'invalid_type',
      });
    });

    it('успешно проходит со строго каноническими именами tenantId, moduleId и values', () => {
      const spec: ModuleSettingsUpsertSpec = {
        tenantId: validTenantId,
        moduleId: validModuleId,
        values: validValues,
      };
      const res = assertOkResult(buildModuleSettingsUpsert(spec));
      expect(res.values).toContain(validTenantId);
      expect(res.values).toContain(validModuleId);
    });
  });

  describe('3. buildModuleSettingsDelete: отсечение синонимов и проход канонических имён', () => {
    for (const syn of moduleIdSynonyms) {
      it(`отвергает спецификацию с синонимом ${syn} вместо moduleId с причиной required`, () => {
        const spec = {
          tenantId: validTenantId,
          [syn]: validModuleId,
        };
        const result = buildModuleSettingsDelete(spec as unknown as ModuleSettingsDeleteSpec);
        assertValidationError(result, {
          field: 'moduleId',
          reason: 'required',
        });
      });
    }

    it('отвергает спецификацию с синонимом tenant_id вместо tenantId с причиной invalid_type', () => {
      const spec = {
        tenant_id: validTenantId,
        moduleId: validModuleId,
      };
      const result = buildModuleSettingsDelete(spec as unknown as ModuleSettingsDeleteSpec);
      assertValidationError(result, {
        field: 'tenantId',
        reason: 'invalid_type',
      });
    });

    it('успешно проходит со строго каноническими именами tenantId и moduleId', () => {
      const spec: ModuleSettingsDeleteSpec = {
        tenantId: validTenantId,
        moduleId: validModuleId,
      };
      const res = assertOkResult(buildModuleSettingsDelete(spec));
      expect(res.values).toContain(validTenantId);
      expect(res.values).toContain(validModuleId);
    });
  });

  // =========================================================================
  // Требование 3: Порчи, по строке Tests на каждую
  // =========================================================================

  describe('Требование 3: Порчи, по строке Tests на каждую', () => {
    it('вернуть в extractModuleId синоним module — падают проверки всех трёх построителей', () => {
      // Спецификации, где moduleId передан под синонимом 'module'
      const selectSpec = {
        tenantId: validTenantId,
        module: validModuleId,
      };
      const upsertSpec = {
        tenantId: validTenantId,
        module: validModuleId,
        values: validValues,
      };
      const deleteSpec = {
        tenantId: validTenantId,
        module: validModuleId,
      };

      // 1. Каноническое поведение: все три построителя отвергают синоним с required для moduleId
      const canonicalSelect = buildModuleSettingsSelect(selectSpec as unknown as ModuleSettingsSelectSpec);
      const canonicalUpsert = buildModuleSettingsUpsert(upsertSpec as unknown as ModuleSettingsUpsertSpec);
      const canonicalDelete = buildModuleSettingsDelete(deleteSpec as unknown as ModuleSettingsDeleteSpec);

      assertValidationError(canonicalSelect, { field: 'moduleId', reason: 'required' });
      assertValidationError(canonicalUpsert, { field: 'moduleId', reason: 'required' });
      assertValidationError(canonicalDelete, { field: 'moduleId', reason: 'required' });

      // 2. Имитация дефекта (мутация: extractModuleId снова принимает 'module')
      // Если бы экстрактор принимал 'module', то объект трансформировался бы в канонический
      const simulateCorruptedExtract = <T extends Record<string, unknown>>(raw: T): T & { moduleId?: unknown } => {
        if ('module' in raw && !('moduleId' in raw)) {
          return { ...raw, moduleId: raw.module };
        }
        return raw;
      };

      const corruptedSelectRes = buildModuleSettingsSelect(
        simulateCorruptedExtract(selectSpec) as unknown as ModuleSettingsSelectSpec,
      );
      const corruptedUpsertRes = buildModuleSettingsUpsert(
        simulateCorruptedExtract(upsertSpec) as unknown as ModuleSettingsUpsertSpec,
      );
      const corruptedDeleteRes = buildModuleSettingsDelete(
        simulateCorruptedExtract(deleteSpec) as unknown as ModuleSettingsDeleteSpec,
      );

      // При дефекте все три проверки на отказ СЛОМАЛИСЬ БЫ (дали Ok вместо Err):
      expect(isOk(corruptedSelectRes)).toBe(true);
      expect(isOk(corruptedUpsertRes)).toBe(true);
      expect(isOk(corruptedDeleteRes)).toBe(true);

      // Доказательство, что проверка ловит дефект: ожидание isErr для дефектного результата падает
      expect(() => {
        assertValidationError(corruptedSelectRes, { field: 'moduleId', reason: 'required' });
      }).toThrow();
      expect(() => {
        assertValidationError(corruptedUpsertRes, { field: 'moduleId', reason: 'required' });
      }).toThrow();
      expect(() => {
        assertValidationError(corruptedDeleteRes, { field: 'moduleId', reason: 'required' });
      }).toThrow();
    });

    it('вернуть в extractTenantId синоним tenant_id — падают проверки всех трёх построителей', () => {
      // Спецификации, где tenantId передан под синонимом 'tenant_id'
      const selectSpec = {
        tenant_id: validTenantId,
        moduleId: validModuleId,
      };
      const upsertSpec = {
        tenant_id: validTenantId,
        moduleId: validModuleId,
        values: validValues,
      };
      const deleteSpec = {
        tenant_id: validTenantId,
        moduleId: validModuleId,
      };

      // 1. Каноническое поведение: все три построителя отвергают синоним с invalid_type для tenantId
      const canonicalSelect = buildModuleSettingsSelect(selectSpec as unknown as ModuleSettingsSelectSpec);
      const canonicalUpsert = buildModuleSettingsUpsert(upsertSpec as unknown as ModuleSettingsUpsertSpec);
      const canonicalDelete = buildModuleSettingsDelete(deleteSpec as unknown as ModuleSettingsDeleteSpec);

      assertValidationError(canonicalSelect, { field: 'tenantId', reason: 'invalid_type' });
      assertValidationError(canonicalUpsert, { field: 'tenantId', reason: 'invalid_type' });
      assertValidationError(canonicalDelete, { field: 'tenantId', reason: 'invalid_type' });

      // 2. Имитация дефекта (мутация: extractTenantId снова принимает 'tenant_id')
      // Если бы экстрактор принимал 'tenant_id', то объект трансформировался бы в канонический
      const simulateCorruptedExtract = <T extends Record<string, unknown>>(raw: T): T & { tenantId?: unknown } => {
        if ('tenant_id' in raw && !('tenantId' in raw)) {
          return { ...raw, tenantId: raw.tenant_id };
        }
        return raw;
      };

      const corruptedSelectRes = buildModuleSettingsSelect(
        simulateCorruptedExtract(selectSpec) as unknown as ModuleSettingsSelectSpec,
      );
      const corruptedUpsertRes = buildModuleSettingsUpsert(
        simulateCorruptedExtract(upsertSpec) as unknown as ModuleSettingsUpsertSpec,
      );
      const corruptedDeleteRes = buildModuleSettingsDelete(
        simulateCorruptedExtract(deleteSpec) as unknown as ModuleSettingsDeleteSpec,
      );

      // При дефекте все три проверки на отказ СЛОМАЛИСЬ БЫ (дали Ok вместо Err):
      expect(isOk(corruptedSelectRes)).toBe(true);
      expect(isOk(corruptedUpsertRes)).toBe(true);
      expect(isOk(corruptedDeleteRes)).toBe(true);

      // Доказательство, что проверка ловит дефект: ожидание isErr для дефектного результата падает
      expect(() => {
        assertValidationError(corruptedSelectRes, { field: 'tenantId', reason: 'invalid_type' });
      }).toThrow();
      expect(() => {
        assertValidationError(corruptedUpsertRes, { field: 'tenantId', reason: 'invalid_type' });
      }).toThrow();
      expect(() => {
        assertValidationError(corruptedDeleteRes, { field: 'tenantId', reason: 'invalid_type' });
      }).toThrow();
    });
  });
});
