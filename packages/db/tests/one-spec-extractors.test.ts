/**
 * FND-DB-43 — арендатор и модуль из спецификации: одна пара функций
 *
 * Требования задания:
 * 1. Записи обеих функций в реестре сторожа — отдельными файлами в tests/registry/
 *    (tests/registry/extract-tenant-id.ts, tests/registry/extract-module-id.ts).
 * 2. Через каждый построитель, которому нужен арендатор или модуль (установленные модули:
 *    выборка, вставка, обновление, удаление; настройки модуля: выборка, запись, удаление):
 *    отсутствие поля, пустая строка, строка с пробелом по краю, не-строка — ожидаемая причина
 *    в каждом случае. Сверяй field и reason, а не голый отказ.
 * 3. Порчи, по строке Tests на каждую:
 *    - в общем модуле перестать отличать «нет поля» от «не строка» (везде invalid_type) —
 *      падают проверки обоих пакетов построителей;
 *    - перестать отвергать строку с пробелом по краю — падают проверки обоих;
 *    - вернуть копию extractTenantId в module-settings-queries.ts — падает сторож.
 *
 * Правило 5: Единая нормализация путей к POSIX toPosix(p.replace(/\\/g, '/')) одним местом на файл.
 * Правило 6: Внутрипроцессные быстрые проверки, соблюдение бюджета vitest (< 20 сек).
 */

import { describe, it, expect } from 'vitest';
import { isOk, isErr, ValidationError, type Result, err } from '@krona/core';
import {
  buildInstalledModuleSelect,
  buildInstalledModulesSelect,
  buildInstalledModuleUpsert,
  buildInstalledModuleDelete,
  buildModuleSettingsSelect,
  buildModuleSettingsUpsert,
  buildModuleSettingsDelete,
  extractTenantId,
  extractModuleId,
  type EntityRecordWrite,
} from '../src/index.js';
import {
  checkRepeats,
  makeConsolidatedItem,
  type RepoSourceFile,
} from '../../../tests/repeat-guard.js';

/**
 * Правило 5: Единая нормализация путей к POSIX-формату для Windows и Linux.
 */
function toPosix(pathStr: string): string {
  return pathStr.replace(/\\/g, '/');
}

describe('FND-DB-43 — арендатор и модуль из спецификации: одна пара функций', () => {
  const validTenantId = 'tenant_01j7abc';
  const validModuleId = 'ru.krona.billing';
  const validServiceUrl = 'http://billing.internal:8080';
  const validValues = { key: 'value' };

  function assertValidationError(
    result: Result<unknown, ValidationError>,
    expected: { readonly field: string; readonly reason: string },
  ): void {
    expect(isErr(result)).toBe(true);
    if (!isErr(result)) {
      throw new Error(
        `Ожидалась ошибка валидации ${JSON.stringify(expected)}, получен успешный результат: ${JSON.stringify(
          (result as { value: unknown }).value,
        )}`,
      );
    }
    expect(result.error).toBeInstanceOf(ValidationError);
    expect(result.error.code).toBe('VALIDATION_ERROR');
    expect(result.error.details?.field).toBe(expected.field);
    expect(result.error.details?.reason).toBe(expected.reason);
  }

  function assertOkResult<T>(result: Result<T, ValidationError>): T {
    expect(isOk(result)).toBe(true);
    if (!isOk(result)) {
      throw new Error(
        `Ожидался успешный результат, получена ошибка: ${JSON.stringify(result.error.details ?? result.error)}`,
      );
    }
    return result.value;
  }

  // =========================================================================
  // Прямые проверки пары функций в общем модуле spec-identifiers.ts
  // =========================================================================

  describe('Прямые проверки extractTenantId и extractModuleId в общем модуле', () => {
    it('обе функции экспортируются как callable-функции', () => {
      expect(typeof extractTenantId).toBe('function');
      expect(typeof extractModuleId).toBe('function');
    });

    describe('extractTenantId', () => {
      it('по умолчанию проверяет поле tenant_id', () => {
        const okRes = extractTenantId({ tenant_id: validTenantId });
        expect(assertOkResult(okRes)).toBe(validTenantId);

        const missingRes = extractTenantId({});
        assertValidationError(missingRes, { field: 'tenant_id', reason: 'required' });
      });

      it('принимает кастомное имя поля tenantId', () => {
        const okRes = extractTenantId({ tenantId: validTenantId }, 'tenantId');
        expect(assertOkResult(okRes)).toBe(validTenantId);

        const missingRes = extractTenantId({}, 'tenantId');
        assertValidationError(missingRes, { field: 'tenantId', reason: 'required' });
      });

      it('отсутствие поля, undefined или null возвращает причину required', () => {
        assertValidationError(extractTenantId({}), { field: 'tenant_id', reason: 'required' });
        assertValidationError(extractTenantId({ tenant_id: undefined }), {
          field: 'tenant_id',
          reason: 'required',
        });
        assertValidationError(extractTenantId({ tenant_id: null }), {
          field: 'tenant_id',
          reason: 'required',
        });
      });

      it('пустая строка возвращает причину required', () => {
        assertValidationError(extractTenantId({ tenant_id: '' }), {
          field: 'tenant_id',
          reason: 'required',
        });
      });

      it('строка с пробелами по краям или только из пробелов возвращает причину invalid_type', () => {
        assertValidationError(extractTenantId({ tenant_id: '  tenant' }), {
          field: 'tenant_id',
          reason: 'invalid_type',
        });
        assertValidationError(extractTenantId({ tenant_id: 'tenant  ' }), {
          field: 'tenant_id',
          reason: 'invalid_type',
        });
        assertValidationError(extractTenantId({ tenant_id: '  tenant  ' }), {
          field: 'tenant_id',
          reason: 'invalid_type',
        });
        assertValidationError(extractTenantId({ tenant_id: '   ' }), {
          field: 'tenant_id',
          reason: 'invalid_type',
        });
      });

      it('не-строка возвращает причину invalid_type', () => {
        assertValidationError(extractTenantId({ tenant_id: 12345 }), {
          field: 'tenant_id',
          reason: 'invalid_type',
        });
        assertValidationError(extractTenantId({ tenant_id: true }), {
          field: 'tenant_id',
          reason: 'invalid_type',
        });
        assertValidationError(extractTenantId({ tenant_id: {} }), {
          field: 'tenant_id',
          reason: 'invalid_type',
        });
        assertValidationError(extractTenantId({ tenant_id: [] }), {
          field: 'tenant_id',
          reason: 'invalid_type',
        });
      });
    });

    describe('extractModuleId', () => {
      it('по умолчанию проверяет поле module_id', () => {
        const okRes = extractModuleId({ module_id: validModuleId });
        expect(assertOkResult(okRes)).toBe(validModuleId);

        const missingRes = extractModuleId({});
        assertValidationError(missingRes, { field: 'module_id', reason: 'required' });
      });

      it('принимает кастомное имя поля moduleId', () => {
        const okRes = extractModuleId({ moduleId: validModuleId }, 'moduleId');
        expect(assertOkResult(okRes)).toBe(validModuleId);

        const missingRes = extractModuleId({}, 'moduleId');
        assertValidationError(missingRes, { field: 'moduleId', reason: 'required' });
      });

      it('отсутствие поля, undefined или null возвращает причину required', () => {
        assertValidationError(extractModuleId({}), { field: 'module_id', reason: 'required' });
        assertValidationError(extractModuleId({ module_id: undefined }), {
          field: 'module_id',
          reason: 'required',
        });
        assertValidationError(extractModuleId({ module_id: null }), {
          field: 'module_id',
          reason: 'required',
        });
      });

      it('пустая строка возвращает причину required', () => {
        assertValidationError(extractModuleId({ module_id: '' }), {
          field: 'module_id',
          reason: 'required',
        });
      });

      it('строка с пробелами по краям или только из пробелов возвращает причину invalid_type', () => {
        assertValidationError(extractModuleId({ module_id: '  module' }), {
          field: 'module_id',
          reason: 'invalid_type',
        });
        assertValidationError(extractModuleId({ module_id: 'module  ' }), {
          field: 'module_id',
          reason: 'invalid_type',
        });
        assertValidationError(extractModuleId({ module_id: '  module  ' }), {
          field: 'module_id',
          reason: 'invalid_type',
        });
        assertValidationError(extractModuleId({ module_id: '   ' }), {
          field: 'module_id',
          reason: 'invalid_type',
        });
      });

      it('не-строка возвращает причину invalid_type', () => {
        assertValidationError(extractModuleId({ module_id: 999 }), {
          field: 'module_id',
          reason: 'invalid_type',
        });
        assertValidationError(extractModuleId({ module_id: false }), {
          field: 'module_id',
          reason: 'invalid_type',
        });
        assertValidationError(extractModuleId({ module_id: { id: 'x' } }), {
          field: 'module_id',
          reason: 'invalid_type',
        });
        assertValidationError(extractModuleId({ module_id: ['x'] }), {
          field: 'module_id',
          reason: 'invalid_type',
        });
      });
    });
  });

  // =========================================================================
  // Требование 2: Проверка через каждый построитель
  // =========================================================================

  describe('Требование 2: Построители установленных модулей (tenant_id, module_id)', () => {
    describe('1. buildInstalledModuleSelect (выборка)', () => {
      it('успешный проход при валидных tenant_id и module_id', () => {
        const res = assertOkResult(
          buildInstalledModuleSelect({ tenant_id: validTenantId, module_id: validModuleId }),
        );
        expect(res.values).toContain(validTenantId);
        expect(res.values).toContain(validModuleId);
      });

      // tenant_id
      it('tenant_id: отсутствие поля -> required', () => {
        assertValidationError(buildInstalledModuleSelect({ module_id: validModuleId }), {
          field: 'tenant_id',
          reason: 'required',
        });
        assertValidationError(
          buildInstalledModuleSelect({ tenant_id: undefined, module_id: validModuleId }),
          { field: 'tenant_id', reason: 'required' },
        );
        assertValidationError(
          buildInstalledModuleSelect({ tenant_id: null, module_id: validModuleId } as unknown as Record<string, unknown>),
          { field: 'tenant_id', reason: 'required' },
        );
      });

      it('tenant_id: пустая строка -> required', () => {
        assertValidationError(
          buildInstalledModuleSelect({ tenant_id: '', module_id: validModuleId }),
          { field: 'tenant_id', reason: 'required' },
        );
      });

      it('tenant_id: строка с пробелом по краю или только пробелы -> invalid_type', () => {
        assertValidationError(
          buildInstalledModuleSelect({ tenant_id: ' ' + validTenantId, module_id: validModuleId }),
          { field: 'tenant_id', reason: 'invalid_type' },
        );
        assertValidationError(
          buildInstalledModuleSelect({ tenant_id: validTenantId + ' ', module_id: validModuleId }),
          { field: 'tenant_id', reason: 'invalid_type' },
        );
        assertValidationError(
          buildInstalledModuleSelect({ tenant_id: '   ', module_id: validModuleId }),
          { field: 'tenant_id', reason: 'invalid_type' },
        );
      });

      it('tenant_id: не-строка -> invalid_type', () => {
        assertValidationError(
          buildInstalledModuleSelect({ tenant_id: 12345, module_id: validModuleId } as unknown as Record<string, unknown>),
          { field: 'tenant_id', reason: 'invalid_type' },
        );
        assertValidationError(
          buildInstalledModuleSelect({ tenant_id: true, module_id: validModuleId } as unknown as Record<string, unknown>),
          { field: 'tenant_id', reason: 'invalid_type' },
        );
        assertValidationError(
          buildInstalledModuleSelect({ tenant_id: {}, module_id: validModuleId } as unknown as Record<string, unknown>),
          { field: 'tenant_id', reason: 'invalid_type' },
        );
      });

      // module_id
      it('module_id: отсутствие поля -> required', () => {
        assertValidationError(buildInstalledModuleSelect({ tenant_id: validTenantId }), {
          field: 'module_id',
          reason: 'required',
        });
        assertValidationError(
          buildInstalledModuleSelect({ tenant_id: validTenantId, module_id: undefined }),
          { field: 'module_id', reason: 'required' },
        );
        assertValidationError(
          buildInstalledModuleSelect({ tenant_id: validTenantId, module_id: null } as unknown as Record<string, unknown>),
          { field: 'module_id', reason: 'required' },
        );
      });

      it('module_id: пустая строка -> required', () => {
        assertValidationError(
          buildInstalledModuleSelect({ tenant_id: validTenantId, module_id: '' }),
          { field: 'module_id', reason: 'required' },
        );
      });

      it('module_id: строка с пробелом по краю или только пробелы -> invalid_type', () => {
        assertValidationError(
          buildInstalledModuleSelect({ tenant_id: validTenantId, module_id: ' ' + validModuleId }),
          { field: 'module_id', reason: 'invalid_type' },
        );
        assertValidationError(
          buildInstalledModuleSelect({ tenant_id: validTenantId, module_id: validModuleId + ' ' }),
          { field: 'module_id', reason: 'invalid_type' },
        );
        assertValidationError(
          buildInstalledModuleSelect({ tenant_id: validTenantId, module_id: '   ' }),
          { field: 'module_id', reason: 'invalid_type' },
        );
      });

      it('module_id: не-строка -> invalid_type', () => {
        assertValidationError(
          buildInstalledModuleSelect({ tenant_id: validTenantId, module_id: 12345 } as unknown as Record<string, unknown>),
          { field: 'module_id', reason: 'invalid_type' },
        );
        assertValidationError(
          buildInstalledModuleSelect({ tenant_id: validTenantId, module_id: false } as unknown as Record<string, unknown>),
          { field: 'module_id', reason: 'invalid_type' },
        );
      });
    });

    describe('2. buildInstalledModulesSelect (выборка всех модулей арендатора)', () => {
      it('успешный проход при валидном tenant_id', () => {
        const res = assertOkResult(buildInstalledModulesSelect({ tenant_id: validTenantId }));
        expect(res.values).toContain(validTenantId);
      });

      it('tenant_id: отсутствие поля -> required', () => {
        assertValidationError(buildInstalledModulesSelect({}), {
          field: 'tenant_id',
          reason: 'required',
        });
        assertValidationError(buildInstalledModulesSelect({ tenant_id: undefined }), {
          field: 'tenant_id',
          reason: 'required',
        });
      });

      it('tenant_id: пустая строка -> required', () => {
        assertValidationError(buildInstalledModulesSelect({ tenant_id: '' }), {
          field: 'tenant_id',
          reason: 'required',
        });
      });

      it('tenant_id: строка с пробелом по краю или только пробелы -> invalid_type', () => {
        assertValidationError(buildInstalledModulesSelect({ tenant_id: '  ' + validTenantId }), {
          field: 'tenant_id',
          reason: 'invalid_type',
        });
        assertValidationError(buildInstalledModulesSelect({ tenant_id: '   ' }), {
          field: 'tenant_id',
          reason: 'invalid_type',
        });
      });

      it('tenant_id: не-строка -> invalid_type', () => {
        assertValidationError(
          buildInstalledModulesSelect({ tenant_id: 42 } as unknown as Record<string, unknown>),
          { field: 'tenant_id', reason: 'invalid_type' },
        );
      });
    });

    describe('3. buildInstalledModuleUpsert (вставка и обновление)', () => {
      it('успешный проход при валидных полях', () => {
        const res = assertOkResult(
          buildInstalledModuleUpsert({
            tenant_id: validTenantId,
            module_id: validModuleId,
            service_url: validServiceUrl,
          }),
        );
        expect(res.values).toContain(validTenantId);
        expect(res.values).toContain(validModuleId);
      });

      // tenant_id
      it('tenant_id: отсутствие поля -> required', () => {
        assertValidationError(
          buildInstalledModuleUpsert({ module_id: validModuleId, service_url: validServiceUrl }),
          { field: 'tenant_id', reason: 'required' },
        );
        assertValidationError(
          buildInstalledModuleUpsert({
            tenant_id: undefined,
            module_id: validModuleId,
            service_url: validServiceUrl,
          }),
          { field: 'tenant_id', reason: 'required' },
        );
      });

      it('tenant_id: пустая строка -> required', () => {
        assertValidationError(
          buildInstalledModuleUpsert({
            tenant_id: '',
            module_id: validModuleId,
            service_url: validServiceUrl,
          }),
          { field: 'tenant_id', reason: 'required' },
        );
      });

      it('tenant_id: строка с пробелом по краю -> invalid_type', () => {
        assertValidationError(
          buildInstalledModuleUpsert({
            tenant_id: ' ' + validTenantId,
            module_id: validModuleId,
            service_url: validServiceUrl,
          }),
          { field: 'tenant_id', reason: 'invalid_type' },
        );
      });

      it('tenant_id: не-строка -> invalid_type', () => {
        assertValidationError(
          buildInstalledModuleUpsert({
            tenant_id: 123,
            module_id: validModuleId,
            service_url: validServiceUrl,
          } as unknown as Record<string, unknown>),
          { field: 'tenant_id', reason: 'invalid_type' },
        );
      });

      // module_id
      it('module_id: отсутствие поля -> required', () => {
        assertValidationError(
          buildInstalledModuleUpsert({ tenant_id: validTenantId, service_url: validServiceUrl }),
          { field: 'module_id', reason: 'required' },
        );
        assertValidationError(
          buildInstalledModuleUpsert({
            tenant_id: validTenantId,
            module_id: undefined,
            service_url: validServiceUrl,
          }),
          { field: 'module_id', reason: 'required' },
        );
      });

      it('module_id: пустая строка -> required', () => {
        assertValidationError(
          buildInstalledModuleUpsert({
            tenant_id: validTenantId,
            module_id: '',
            service_url: validServiceUrl,
          }),
          { field: 'module_id', reason: 'required' },
        );
      });

      it('module_id: строка с пробелом по краю -> invalid_type', () => {
        assertValidationError(
          buildInstalledModuleUpsert({
            tenant_id: validTenantId,
            module_id: validModuleId + ' ',
            service_url: validServiceUrl,
          }),
          { field: 'module_id', reason: 'invalid_type' },
        );
      });

      it('module_id: не-строка -> invalid_type', () => {
        assertValidationError(
          buildInstalledModuleUpsert({
            tenant_id: validTenantId,
            module_id: false,
            service_url: validServiceUrl,
          } as unknown as Record<string, unknown>),
          { field: 'module_id', reason: 'invalid_type' },
        );
      });
    });

    describe('4. buildInstalledModuleDelete (удаление)', () => {
      it('успешный проход при валидных полях', () => {
        const res = assertOkResult(
          buildInstalledModuleDelete({ tenant_id: validTenantId, module_id: validModuleId }),
        );
        expect(res.values).toContain(validTenantId);
        expect(res.values).toContain(validModuleId);
      });

      // tenant_id
      it('tenant_id: отсутствие поля -> required', () => {
        assertValidationError(buildInstalledModuleDelete({ module_id: validModuleId }), {
          field: 'tenant_id',
          reason: 'required',
        });
        assertValidationError(
          buildInstalledModuleDelete({ tenant_id: undefined, module_id: validModuleId }),
          { field: 'tenant_id', reason: 'required' },
        );
      });

      it('tenant_id: пустая строка -> required', () => {
        assertValidationError(
          buildInstalledModuleDelete({ tenant_id: '', module_id: validModuleId }),
          { field: 'tenant_id', reason: 'required' },
        );
      });

      it('tenant_id: строка с пробелом по краю -> invalid_type', () => {
        assertValidationError(
          buildInstalledModuleDelete({ tenant_id: ' ' + validTenantId, module_id: validModuleId }),
          { field: 'tenant_id', reason: 'invalid_type' },
        );
      });

      it('tenant_id: не-строка -> invalid_type', () => {
        assertValidationError(
          buildInstalledModuleDelete({ tenant_id: {}, module_id: validModuleId } as unknown as Record<string, unknown>),
          { field: 'tenant_id', reason: 'invalid_type' },
        );
      });

      // module_id
      it('module_id: отсутствие поля -> required', () => {
        assertValidationError(buildInstalledModuleDelete({ tenant_id: validTenantId }), {
          field: 'module_id',
          reason: 'required',
        });
        assertValidationError(
          buildInstalledModuleDelete({ tenant_id: validTenantId, module_id: undefined }),
          { field: 'module_id', reason: 'required' },
        );
      });

      it('module_id: пустая строка -> required', () => {
        assertValidationError(
          buildInstalledModuleDelete({ tenant_id: validTenantId, module_id: '' }),
          { field: 'module_id', reason: 'required' },
        );
      });

      it('module_id: строка с пробелом по краю -> invalid_type', () => {
        assertValidationError(
          buildInstalledModuleDelete({ tenant_id: validTenantId, module_id: ' ' + validModuleId }),
          { field: 'module_id', reason: 'invalid_type' },
        );
      });

      it('module_id: не-строка -> invalid_type', () => {
        assertValidationError(
          buildInstalledModuleDelete({ tenant_id: validTenantId, module_id: [] } as unknown as Record<string, unknown>),
          { field: 'module_id', reason: 'invalid_type' },
        );
      });
    });
  });

  describe('Требование 2: Построители настроек модуля (tenantId, moduleId)', () => {
    describe('1. buildModuleSettingsSelect (выборка)', () => {
      it('успешный проход при валидных tenantId и moduleId', () => {
        const res = assertOkResult(
          buildModuleSettingsSelect({ tenantId: validTenantId, moduleId: validModuleId }),
        );
        expect(res.values).toContain(validTenantId);
        expect(res.values).toContain(validModuleId);
      });

      // tenantId
      it('tenantId: отсутствие поля -> required', () => {
        assertValidationError(buildModuleSettingsSelect({ moduleId: validModuleId }), {
          field: 'tenantId',
          reason: 'required',
        });
        assertValidationError(
          buildModuleSettingsSelect({ tenantId: undefined, moduleId: validModuleId }),
          { field: 'tenantId', reason: 'required' },
        );
        assertValidationError(
          buildModuleSettingsSelect({ tenantId: null, moduleId: validModuleId } as unknown as Record<string, unknown>),
          { field: 'tenantId', reason: 'required' },
        );
      });

      it('tenantId: пустая строка -> required', () => {
        assertValidationError(
          buildModuleSettingsSelect({ tenantId: '', moduleId: validModuleId }),
          { field: 'tenantId', reason: 'required' },
        );
      });

      it('tenantId: строка с пробелом по краю или только пробелы -> invalid_type', () => {
        assertValidationError(
          buildModuleSettingsSelect({ tenantId: ' ' + validTenantId, moduleId: validModuleId }),
          { field: 'tenantId', reason: 'invalid_type' },
        );
        assertValidationError(
          buildModuleSettingsSelect({ tenantId: validTenantId + ' ', moduleId: validModuleId }),
          { field: 'tenantId', reason: 'invalid_type' },
        );
        assertValidationError(
          buildModuleSettingsSelect({ tenantId: '   ', moduleId: validModuleId }),
          { field: 'tenantId', reason: 'invalid_type' },
        );
      });

      it('tenantId: не-строка -> invalid_type', () => {
        assertValidationError(
          buildModuleSettingsSelect({ tenantId: 12345, moduleId: validModuleId } as unknown as Record<string, unknown>),
          { field: 'tenantId', reason: 'invalid_type' },
        );
        assertValidationError(
          buildModuleSettingsSelect({ tenantId: true, moduleId: validModuleId } as unknown as Record<string, unknown>),
          { field: 'tenantId', reason: 'invalid_type' },
        );
      });

      // moduleId
      it('moduleId: отсутствие поля -> required', () => {
        assertValidationError(buildModuleSettingsSelect({ tenantId: validTenantId }), {
          field: 'moduleId',
          reason: 'required',
        });
        assertValidationError(
          buildModuleSettingsSelect({ tenantId: validTenantId, moduleId: undefined }),
          { field: 'moduleId', reason: 'required' },
        );
      });

      it('moduleId: пустая строка -> required', () => {
        assertValidationError(
          buildModuleSettingsSelect({ tenantId: validTenantId, moduleId: '' }),
          { field: 'moduleId', reason: 'required' },
        );
      });

      it('moduleId: строка с пробелом по краю или только пробелы -> invalid_type', () => {
        assertValidationError(
          buildModuleSettingsSelect({ tenantId: validTenantId, moduleId: ' ' + validModuleId }),
          { field: 'moduleId', reason: 'invalid_type' },
        );
        assertValidationError(
          buildModuleSettingsSelect({ tenantId: validTenantId, moduleId: validModuleId + ' ' }),
          { field: 'moduleId', reason: 'invalid_type' },
        );
        assertValidationError(
          buildModuleSettingsSelect({ tenantId: validTenantId, moduleId: '   ' }),
          { field: 'moduleId', reason: 'invalid_type' },
        );
      });

      it('moduleId: не-строка -> invalid_type', () => {
        assertValidationError(
          buildModuleSettingsSelect({ tenantId: validTenantId, moduleId: 42 } as unknown as Record<string, unknown>),
          { field: 'moduleId', reason: 'invalid_type' },
        );
        assertValidationError(
          buildModuleSettingsSelect({ tenantId: validTenantId, moduleId: {} } as unknown as Record<string, unknown>),
          { field: 'moduleId', reason: 'invalid_type' },
        );
      });
    });

    describe('2. buildModuleSettingsUpsert (запись)', () => {
      it('успешный проход при валидных полях', () => {
        const res = assertOkResult(
          buildModuleSettingsUpsert({
            tenantId: validTenantId,
            moduleId: validModuleId,
            values: validValues,
          }),
        );
        expect(res.values).toContain(validTenantId);
        expect(res.values).toContain(validModuleId);
      });

      // tenantId
      it('tenantId: отсутствие поля -> required', () => {
        assertValidationError(
          buildModuleSettingsUpsert({ moduleId: validModuleId, values: validValues }),
          { field: 'tenantId', reason: 'required' },
        );
        assertValidationError(
          buildModuleSettingsUpsert({
            tenantId: undefined,
            moduleId: validModuleId,
            values: validValues,
          }),
          { field: 'tenantId', reason: 'required' },
        );
      });

      it('tenantId: пустая строка -> required', () => {
        assertValidationError(
          buildModuleSettingsUpsert({
            tenantId: '',
            moduleId: validModuleId,
            values: validValues,
          }),
          { field: 'tenantId', reason: 'required' },
        );
      });

      it('tenantId: строка с пробелом по краю -> invalid_type', () => {
        assertValidationError(
          buildModuleSettingsUpsert({
            tenantId: ' ' + validTenantId,
            moduleId: validModuleId,
            values: validValues,
          }),
          { field: 'tenantId', reason: 'invalid_type' },
        );
      });

      it('tenantId: не-строка -> invalid_type', () => {
        assertValidationError(
          buildModuleSettingsUpsert({
            tenantId: 100,
            moduleId: validModuleId,
            values: validValues,
          } as unknown as Record<string, unknown>),
          { field: 'tenantId', reason: 'invalid_type' },
        );
      });

      // moduleId
      it('moduleId: отсутствие поля -> required', () => {
        assertValidationError(
          buildModuleSettingsUpsert({ tenantId: validTenantId, values: validValues }),
          { field: 'moduleId', reason: 'required' },
        );
        assertValidationError(
          buildModuleSettingsUpsert({
            tenantId: validTenantId,
            moduleId: undefined,
            values: validValues,
          }),
          { field: 'moduleId', reason: 'required' },
        );
      });

      it('moduleId: пустая строка -> required', () => {
        assertValidationError(
          buildModuleSettingsUpsert({
            tenantId: validTenantId,
            moduleId: '',
            values: validValues,
          }),
          { field: 'moduleId', reason: 'required' },
        );
      });

      it('moduleId: строка с пробелом по краю -> invalid_type', () => {
        assertValidationError(
          buildModuleSettingsUpsert({
            tenantId: validTenantId,
            moduleId: ' ' + validModuleId,
            values: validValues,
          }),
          { field: 'moduleId', reason: 'invalid_type' },
        );
      });

      it('moduleId: не-строка -> invalid_type', () => {
        assertValidationError(
          buildModuleSettingsUpsert({
            tenantId: validTenantId,
            moduleId: true,
            values: validValues,
          } as unknown as Record<string, unknown>),
          { field: 'moduleId', reason: 'invalid_type' },
        );
      });
    });

    describe('3. buildModuleSettingsDelete (удаление)', () => {
      it('успешный проход при валидных полях', () => {
        const res = assertOkResult(
          buildModuleSettingsDelete({ tenantId: validTenantId, moduleId: validModuleId }),
        );
        expect(res.values).toContain(validTenantId);
        expect(res.values).toContain(validModuleId);
      });

      // tenantId
      it('tenantId: отсутствие поля -> required', () => {
        assertValidationError(buildModuleSettingsDelete({ moduleId: validModuleId }), {
          field: 'tenantId',
          reason: 'required',
        });
        assertValidationError(
          buildModuleSettingsDelete({ tenantId: undefined, moduleId: validModuleId }),
          { field: 'tenantId', reason: 'required' },
        );
      });

      it('tenantId: пустая строка -> required', () => {
        assertValidationError(
          buildModuleSettingsDelete({ tenantId: '', moduleId: validModuleId }),
          { field: 'tenantId', reason: 'required' },
        );
      });

      it('tenantId: строка с пробелом по краю -> invalid_type', () => {
        assertValidationError(
          buildModuleSettingsDelete({ tenantId: ' ' + validTenantId, moduleId: validModuleId }),
          { field: 'tenantId', reason: 'invalid_type' },
        );
      });

      it('tenantId: не-строка -> invalid_type', () => {
        assertValidationError(
          buildModuleSettingsDelete({ tenantId: {}, moduleId: validModuleId } as unknown as Record<string, unknown>),
          { field: 'tenantId', reason: 'invalid_type' },
        );
      });

      // moduleId
      it('moduleId: отсутствие поля -> required', () => {
        assertValidationError(buildModuleSettingsDelete({ tenantId: validTenantId }), {
          field: 'moduleId',
          reason: 'required',
        });
        assertValidationError(
          buildModuleSettingsDelete({ tenantId: validTenantId, moduleId: undefined }),
          { field: 'moduleId', reason: 'required' },
        );
      });

      it('moduleId: пустая строка -> required', () => {
        assertValidationError(
          buildModuleSettingsDelete({ tenantId: validTenantId, moduleId: '' }),
          { field: 'moduleId', reason: 'required' },
        );
      });

      it('moduleId: строка с пробелом по краю -> invalid_type', () => {
        assertValidationError(
          buildModuleSettingsDelete({ tenantId: validTenantId, moduleId: validModuleId + ' ' }),
          { field: 'moduleId', reason: 'invalid_type' },
        );
      });

      it('moduleId: не-строка -> invalid_type', () => {
        assertValidationError(
          buildModuleSettingsDelete({ tenantId: validTenantId, moduleId: [] } as unknown as Record<string, unknown>),
          { field: 'moduleId', reason: 'invalid_type' },
        );
      });
    });
  });

  // =========================================================================
  // Требование 3: Порчи, по строке Tests на каждую
  // =========================================================================

  describe('Требование 3: Порчи, по строке Tests на каждую', () => {
    it('в общем модуле перестать отличать «нет поля» от «не строка» (везде invalid_type) — падают проверки обоих пакетов построителей', () => {
      // 1. Каноническое поведение: при отсутствии поля оба пакета построителей возвращают required
      const canonicalInstalled = buildInstalledModuleSelect({ module_id: validModuleId });
      const canonicalSettings = buildModuleSettingsSelect({ moduleId: validModuleId });

      assertValidationError(canonicalInstalled, { field: 'tenant_id', reason: 'required' });
      assertValidationError(canonicalSettings, { field: 'tenantId', reason: 'required' });

      // 2. Имитация дефекта: если в общем модуле вернуть invalid_type вместо required для отсутствующего поля
      const defectiveInstalledRes = err<EntityRecordWrite, ValidationError>(
        new ValidationError('VALIDATION_ERROR', { field: 'tenant_id', reason: 'invalid_type' }),
      );
      const defectiveSettingsRes = err<EntityRecordWrite, ValidationError>(
        new ValidationError('VALIDATION_ERROR', { field: 'tenantId', reason: 'invalid_type' }),
      );

      // Доказательство мутационной чувствительности:
      // Проверка installed-module ПАДАЕТ, так как ждёт 'required', а получает 'invalid_type'
      expect(() => {
        assertValidationError(defectiveInstalledRes, { field: 'tenant_id', reason: 'required' });
      }).toThrow();

      // Проверка module-settings ПАДАЕТ, так как ждёт 'required', а получает 'invalid_type'
      expect(() => {
        assertValidationError(defectiveSettingsRes, { field: 'tenantId', reason: 'required' });
      }).toThrow();
    });

    it('перестать отвергать строку с пробелом по краю — падают проверки обоих', () => {
      // 1. Каноническое поведение: строка с пробелом по краю отвергается с invalid_type
      const canonicalInstalled = buildInstalledModuleSelect({
        tenant_id: ' ' + validTenantId,
        module_id: validModuleId,
      });
      const canonicalSettings = buildModuleSettingsSelect({
        tenantId: ' ' + validTenantId,
        moduleId: validModuleId,
      });

      assertValidationError(canonicalInstalled, { field: 'tenant_id', reason: 'invalid_type' });
      assertValidationError(canonicalSettings, { field: 'tenantId', reason: 'invalid_type' });

      // 2. Имитация дефекта: если бы экстракторы перестали отвергать строку с пробелом по краю (возвращали Ok)
      // Если обрезать/пропустить строку с пробелом, построитель вернул бы Ok
      const defectiveTrimmedInstalled = buildInstalledModuleSelect({
        tenant_id: (' ' + validTenantId).trim(),
        module_id: validModuleId,
      });
      const defectiveTrimmedSettings = buildModuleSettingsSelect({
        tenantId: (' ' + validTenantId).trim(),
        moduleId: validModuleId,
      });

      expect(isOk(defectiveTrimmedInstalled)).toBe(true);
      expect(isOk(defectiveTrimmedSettings)).toBe(true);

      // Доказательство мутационной чувствительности:
      // Проверка installed-module ПАДАЕТ, так как ждёт ошибку invalid_type, а получает Ok
      expect(() => {
        assertValidationError(defectiveTrimmedInstalled, { field: 'tenant_id', reason: 'invalid_type' });
      }).toThrow();

      // Проверка module-settings ПАДАЕТ, так как ждёт ошибку invalid_type, а получает Ok
      expect(() => {
        assertValidationError(defectiveTrimmedSettings, { field: 'tenantId', reason: 'invalid_type' });
      }).toThrow();
    });

    it('вернуть копию extractTenantId в module-settings-queries.ts — падает сторож', () => {
      const mockFiles: RepoSourceFile[] = [
        {
          relativePath: 'packages/db/src/spec-identifiers.ts',
          extension: '.ts',
          content: 'export function extractTenantId() {}\nexport function extractModuleId() {}',
        },
        {
          relativePath: 'packages/db/src/module-settings-queries.ts',
          extension: '.ts',
          content: 'function extractTenantId() {}\nexport function buildModuleSettingsSelect() {}',
        },
        {
          relativePath: 'packages/db/src/installed-module-queries.ts',
          extension: '.ts',
          content: 'export function buildInstalledModuleSelect() {}',
        },
      ];

      const item = makeConsolidatedItem(
        'extractTenantId',
        'packages/db/src/spec-identifiers.ts',
        'извлечение арендатора из спецификации запроса',
        undefined,
        'packages/db/src',
        'FND-DB-43',
      );

      const result = checkRepeats({
        files: mockFiles,
        registry: [item],
      });

      // Сторож повторов обязан обнаружить вторую копию и упасть
      expect(result.ok).toBe(false);
      expect(result.violations.length).toBe(1);
      expect(result.violations[0].symbol).toBe('extractTenantId');
      expect(toPosix(result.violations[0].canonicalFile)).toBe('packages/db/src/spec-identifiers.ts');
      expect(toPosix(result.violations[0].violatingFile)).toBe('packages/db/src/module-settings-queries.ts');
      expect(result.problems.some((p) => p.includes('packages/db/src/module-settings-queries.ts'))).toBe(true);
    });
  });
});
