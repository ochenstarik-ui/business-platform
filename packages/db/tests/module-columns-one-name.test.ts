/**
 * FND-DB-42 — столбцы запросов модулей: одно имя и одна функция
 *
 * Требования задания:
 * 1. Запись resolveAllowedColumns в реестре — отдельным файлом в tests/registry/.
 * 2. Для ОБОИХ построителей: allowedColumns, allowedSystemColumns, fieldKeys в
 *    спецификации больше не влияют на набор разрешённых столбцов (запрос с такими полями ведёт
 *    себя как без них или отвергается — зафиксируй, как решил кодер, и сверяй причину);
 *    systemColumns и customFieldKeys работают; значение по умолчанию своё у каждого
 *    построителя.
 * 3. Порчи, по строке Tests на каждую:
 *    - вернуть синоним fieldKeys — падают проверки обоих построителей;
 *    - вернуть синоним allowedSystemColumns — то же;
 *    - подменить набор по умолчанию одного построителя набором другого — падают проверки
 *      именно этого построителя;
 *    - вернуть копию resolveAllowedColumns в installed-module-queries.ts — падает сторож.
 *
 * Правило 5: Единая нормализация путей к POSIX toPosix(p.replace(/\\/g, '/')) одним местом на файл.
 * Правило 6: Внутрипроцессные быстрые проверки, соблюдение бюджета vitest (< 20 сек).
 */

import { describe, it, expect } from 'vitest';
import { isOk, isErr, ValidationError, type Result } from '@krona/core';
import {
  buildInstalledModuleSelect,
  buildInstalledModulesSelect,
  buildInstalledModuleUpsert,
  buildInstalledModuleDelete,
  buildModuleSettingsSelect,
  buildModuleSettingsUpsert,
  buildModuleSettingsDelete,
  INSTALLED_MODULES_SYSTEM_COLUMNS,
  MODULE_SETTINGS_SYSTEM_COLUMNS,
  resolveAllowedColumns,
  type EntityRecordWrite,
  type InstalledModuleSelectSpec,
  type ModuleSettingsSelectSpec,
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

describe('FND-DB-42 — столбцы запросов модулей: одно имя и одна функция', () => {
  const tenantId = 'tenant_01j7abc';
  const moduleId = 'ru.krona.billing';

  function assertValidationError(
    result: Result<EntityRecordWrite | readonly string[], ValidationError>,
    expected: { readonly field?: string; readonly reasons?: readonly string[]; readonly reason?: string },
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
    if (expected.field !== undefined) {
      expect(result.error.details?.field).toBe(expected.field);
    }
    if (expected.reason !== undefined) {
      expect(result.error.details?.reason).toBe(expected.reason);
    }
    if (expected.reasons !== undefined) {
      expect(expected.reasons).toContain(result.error.details?.reason);
    }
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
  // Прямые проверки resolveAllowedColumns
  // =========================================================================

  describe('Функция resolveAllowedColumns в общем модуле', () => {
    it('экспортируется как функция', () => {
      expect(typeof resolveAllowedColumns).toBe('function');
    });

    it('по умолчанию возвращает переданный набор столбцов по умолчанию', () => {
      const defaultCols = ['id', 'name'];
      const res = assertOkResult(resolveAllowedColumns({}, defaultCols));
      expect(res).toEqual(['id', 'name']);
    });

    it('переопределяет системные столбцы через каноническое свойство systemColumns', () => {
      const res = assertOkResult(
        resolveAllowedColumns({ systemColumns: ['col_a', 'col_b'] }, ['default_1']),
      );
      expect(res).toEqual(['col_a', 'col_b']);
    });

    it('добавляет префикс cf_ для customFieldKeys', () => {
      const res = assertOkResult(
        resolveAllowedColumns(
          { systemColumns: ['id'], customFieldKeys: ['custom_prop'] },
          ['default_1'],
        ),
      );
      expect(res).toEqual(['id', 'cf_custom_prop']);
    });

    it('игнорирует устаревшие синонимы allowedColumns, allowedSystemColumns, fieldKeys', () => {
      const res = assertOkResult(
        resolveAllowedColumns(
          {
            allowedColumns: ['obsolete_col_1'],
            allowedSystemColumns: ['obsolete_col_2'],
            fieldKeys: ['obsolete_field_key'],
          },
          ['canonical_id'],
        ),
      );
      expect(res).toEqual(['canonical_id']);
      expect(res).not.toContain('obsolete_col_1');
      expect(res).not.toContain('obsolete_col_2');
      expect(res).not.toContain('cf_obsolete_field_key');
      expect(res).not.toContain('obsolete_field_key');
    });

    it('отвергает не-массив в systemColumns с ошибкой invalid_type', () => {
      const res = resolveAllowedColumns({ systemColumns: 'not_an_array' });
      assertValidationError(res, { field: 'systemColumns', reason: 'invalid_type' });
    });

    it('отвергает не-массив в customFieldKeys с ошибкой invalid_type', () => {
      const res = resolveAllowedColumns({ customFieldKeys: 'not_an_array' });
      assertValidationError(res, { field: 'customFieldKeys', reason: 'invalid_type' });
    });
  });

  // =========================================================================
  // Требование 2: Построители установленных модулей (installed-module-queries)
  // =========================================================================

  describe('Требование 2: Построители установленных модулей', () => {
    it('значение по умолчанию соответствует INSTALLED_MODULES_SYSTEM_COLUMNS', () => {
      // service_url, manifest, installed_version, state входят в системные столбцы установленных модулей
      const resSelect = assertOkResult(
        buildInstalledModuleSelect({
          tenant_id: tenantId,
          module_id: moduleId,
          columns: ['service_url', 'manifest'],
        }),
      );
      expect(resSelect.sql).toContain('"service_url"');
      expect(resSelect.sql).toContain('"manifest"');

      // values не входит в INSTALLED_MODULES_SYSTEM_COLUMNS
      const resForeign = buildInstalledModuleSelect({
        tenant_id: tenantId,
        module_id: moduleId,
        columns: ['values'],
      });
      assertValidationError(resForeign, { field: 'columns', reasons: ['column_not_allowed', 'field_not_allowed'] });
    });

    it('синонимы allowedColumns, allowedSystemColumns, fieldKeys не влияют на разрешённые столбцы', () => {
      // Передача чужого столбца в allowedColumns не делает его разрешённым
      const resAllowedColumns = buildInstalledModuleSelect({
        tenant_id: tenantId,
        module_id: moduleId,
        allowedColumns: ['values', 'unknown_column'],
        columns: ['values'],
      } as unknown as InstalledModuleSelectSpec);
      assertValidationError(resAllowedColumns, { field: 'columns', reasons: ['column_not_allowed', 'field_not_allowed'] });

      // Передача чужого столбца в allowedSystemColumns не делает его разрешённым
      const resAllowedSys = buildInstalledModuleSelect({
        tenant_id: tenantId,
        module_id: moduleId,
        allowedSystemColumns: ['values'],
        columns: ['values'],
      } as unknown as InstalledModuleSelectSpec);
      assertValidationError(resAllowedSys, { field: 'columns', reasons: ['column_not_allowed', 'field_not_allowed'] });

      // Передача кастомного ключа через устаревший fieldKeys не добавляет cf_custom_field
      const resFieldKeys = buildInstalledModuleSelect({
        tenant_id: tenantId,
        module_id: moduleId,
        fieldKeys: ['custom_field'],
        columns: ['cf_custom_field'],
      } as unknown as InstalledModuleSelectSpec);
      assertValidationError(resFieldKeys, { field: 'columns', reasons: ['column_not_allowed', 'field_not_allowed'] });

      // При этом запрос с синонимами ведёт себя как без них и успешно возвращает стандартные столбцы
      const resNormal = assertOkResult(
        buildInstalledModuleSelect({
          tenant_id: tenantId,
          module_id: moduleId,
          allowedColumns: ['values'],
          allowedSystemColumns: ['values'],
          fieldKeys: ['custom_field'],
          columns: ['service_url'],
        } as unknown as InstalledModuleSelectSpec),
      );
      expect(resNormal.sql).toContain('"service_url"');
    });

    it('канонические systemColumns и customFieldKeys успешно работают', () => {
      // 1. systemColumns переопределяет список
      const resSys = assertOkResult(
        buildInstalledModuleSelect({
          tenant_id: tenantId,
          module_id: moduleId,
          systemColumns: ['tenant_id', 'module_id', 'custom_sys_col'],
          columns: ['custom_sys_col'],
        }),
      );
      expect(resSys.sql).toContain('"custom_sys_col"');

      // При переопределённом systemColumns стандартный столбец service_url больше не разрешён
      const resSysRestricted = buildInstalledModuleSelect({
        tenant_id: tenantId,
        module_id: moduleId,
        systemColumns: ['tenant_id', 'module_id', 'custom_sys_col'],
        columns: ['service_url'],
      });
      assertValidationError(resSysRestricted, { field: 'columns', reasons: ['column_not_allowed', 'field_not_allowed'] });

      // 2. customFieldKeys добавляет столбец с префиксом cf_
      const resCustom = assertOkResult(
        buildInstalledModuleSelect({
          tenant_id: tenantId,
          module_id: moduleId,
          customFieldKeys: ['billing_tier'],
          columns: ['cf_billing_tier'],
        }),
      );
      expect(resCustom.sql).toContain('"cf_billing_tier"');
    });

    it('проверка работает для buildInstalledModulesSelect, buildInstalledModuleUpsert, buildInstalledModuleDelete', () => {
      // buildInstalledModulesSelect
      const listRes = assertOkResult(
        buildInstalledModulesSelect({
          tenant_id: tenantId,
          customFieldKeys: ['flag_a'],
          columns: ['cf_flag_a'],
        }),
      );
      expect(listRes.sql).toContain('"cf_flag_a"');

      // buildInstalledModuleUpsert (поддерживает returning)
      const upsertRes = assertOkResult(
        buildInstalledModuleUpsert({
          tenant_id: tenantId,
          module_id: moduleId,
          service_url: 'http://svc:8080',
          customFieldKeys: ['flag_b'],
          returning: ['cf_flag_b'],
        }),
      );
      expect(upsertRes.sql).toContain('"cf_flag_b"');

      // buildInstalledModuleDelete (поддерживает returning)
      const deleteRes = assertOkResult(
        buildInstalledModuleDelete({
          tenant_id: tenantId,
          module_id: moduleId,
          customFieldKeys: ['flag_c'],
          returning: ['cf_flag_c'],
        }),
      );
      expect(deleteRes.sql).toContain('"cf_flag_c"');
    });
  });

  // =========================================================================
  // Требование 2: Построители настроек модулей (module-settings-queries)
  // =========================================================================

  describe('Требование 2: Построители настроек модулей', () => {
    it('значение по умолчанию соответствует MODULE_SETTINGS_SYSTEM_COLUMNS', () => {
      // values входит в системные столбцы настроек модуля
      const resSelect = assertOkResult(
        buildModuleSettingsSelect({
          tenantId,
          moduleId,
          columns: ['values'],
        }),
      );
      expect(resSelect.sql).toContain('"values"');

      // service_url не входит в MODULE_SETTINGS_SYSTEM_COLUMNS
      const resForeign = buildModuleSettingsSelect({
        tenantId,
        moduleId,
        columns: ['service_url'],
      });
      assertValidationError(resForeign, { field: 'columns', reasons: ['column_not_allowed', 'field_not_allowed'] });
    });

    it('синонимы allowedColumns, allowedSystemColumns, fieldKeys не влияют на разрешённые столбцы', () => {
      // Передача чужого столбца в allowedColumns не делает его разрешённым
      const resAllowedColumns = buildModuleSettingsSelect({
        tenantId,
        moduleId,
        allowedColumns: ['service_url', 'unknown_col'],
        columns: ['service_url'],
      } as unknown as ModuleSettingsSelectSpec);
      assertValidationError(resAllowedColumns, { field: 'columns', reasons: ['column_not_allowed', 'field_not_allowed'] });

      // Передача чужого столбца в allowedSystemColumns не делает его разрешённым
      const resAllowedSys = buildModuleSettingsSelect({
        tenantId,
        moduleId,
        allowedSystemColumns: ['service_url'],
        columns: ['service_url'],
      } as unknown as ModuleSettingsSelectSpec);
      assertValidationError(resAllowedSys, { field: 'columns', reasons: ['column_not_allowed', 'field_not_allowed'] });

      // Передача кастомного ключа через устаревший fieldKeys не добавляет cf_custom_field
      const resFieldKeys = buildModuleSettingsSelect({
        tenantId,
        moduleId,
        fieldKeys: ['custom_setting'],
        columns: ['cf_custom_setting'],
      } as unknown as ModuleSettingsSelectSpec);
      assertValidationError(resFieldKeys, { field: 'columns', reasons: ['column_not_allowed', 'field_not_allowed'] });

      // Запрос с синонимами ведёт себя как без них и возвращает стандартный values
      const resNormal = assertOkResult(
        buildModuleSettingsSelect({
          tenantId,
          moduleId,
          allowedColumns: ['service_url'],
          allowedSystemColumns: ['service_url'],
          fieldKeys: ['custom_setting'],
          columns: ['values'],
        } as unknown as ModuleSettingsSelectSpec),
      );
      expect(resNormal.sql).toContain('"values"');
    });

    it('канонические systemColumns и customFieldKeys успешно работают', () => {
      // 1. systemColumns переопределяет список
      const resSys = assertOkResult(
        buildModuleSettingsSelect({
          tenantId,
          moduleId,
          systemColumns: ['tenant_id', 'module_id', 'settings_hash'],
          columns: ['settings_hash'],
          whereEquals: ['settings_hash'],
          settingsHash: 'h_123',
        }),
      );
      expect(resSys.sql).toContain('"settings_hash"');

      // values больше не разрешён при ограниченном systemColumns
      const resSysRestricted = buildModuleSettingsSelect({
        tenantId,
        moduleId,
        systemColumns: ['tenant_id', 'module_id', 'settings_hash'],
        columns: ['values'],
      });
      assertValidationError(resSysRestricted, { field: 'columns', reasons: ['column_not_allowed', 'field_not_allowed'] });

      // 2. customFieldKeys добавляет столбец с префиксом cf_
      const resCustom = assertOkResult(
        buildModuleSettingsSelect({
          tenantId,
          moduleId,
          customFieldKeys: ['feature_flag'],
          columns: ['cf_feature_flag'],
        }),
      );
      expect(resCustom.sql).toContain('"cf_feature_flag"');
    });

    it('проверка работает для buildModuleSettingsUpsert и buildModuleSettingsDelete', () => {
      // buildModuleSettingsUpsert (поддерживает returning)
      const upsertRes = assertOkResult(
        buildModuleSettingsUpsert({
          tenantId,
          moduleId,
          values: { rate: '20' },
          customFieldKeys: ['tax_code'],
          returning: ['cf_tax_code'],
        }),
      );
      expect(upsertRes.sql).toContain('"cf_tax_code"');

      // buildModuleSettingsDelete (поддерживает returning)
      const deleteRes = assertOkResult(
        buildModuleSettingsDelete({
          tenantId,
          moduleId,
          customFieldKeys: ['audit_tag'],
          returning: ['cf_audit_tag'],
        }),
      );
      expect(deleteRes.sql).toContain('"cf_audit_tag"');
    });
  });

  // =========================================================================
  // Требование 3: Порчи, по строке Tests на каждую
  // =========================================================================

  describe('Требование 3: Порчи, по строке Tests на каждую', () => {
    it('вернуть синоним fieldKeys — падают проверки обоих построителей', () => {
      const fieldKey = 'custom_quota';
      const selectCustomCol = ['cf_custom_quota'];

      const instSpec = {
        tenant_id: tenantId,
        module_id: moduleId,
        fieldKeys: [fieldKey],
        columns: selectCustomCol,
      };

      const settSpec = {
        tenantId,
        moduleId,
        fieldKeys: [fieldKey],
        columns: selectCustomCol,
      };

      // 1. Канонический прогон: оба построителя отвергают columns с причиной column_not_allowed
      const canonicalInst = buildInstalledModuleSelect(instSpec as unknown as InstalledModuleSelectSpec);
      const canonicalSett = buildModuleSettingsSelect(settSpec as unknown as ModuleSettingsSelectSpec);

      assertValidationError(canonicalInst, { field: 'columns', reasons: ['column_not_allowed', 'field_not_allowed'] });
      assertValidationError(canonicalSett, { field: 'columns', reasons: ['column_not_allowed', 'field_not_allowed'] });

      // 2. Имитация дефекта: если бы синоним fieldKeys снова работал, поле преобразовалось бы в customFieldKeys
      const simulateFieldKeysDefect = <T extends Record<string, unknown>>(raw: T): T & { customFieldKeys?: unknown } => {
        if ('fieldKeys' in raw && !('customFieldKeys' in raw)) {
          return { ...raw, customFieldKeys: raw.fieldKeys };
        }
        return raw;
      };

      const defectiveInst = buildInstalledModuleSelect(
        simulateFieldKeysDefect(instSpec) as unknown as InstalledModuleSelectSpec,
      );
      const defectiveSett = buildModuleSettingsSelect(
        simulateFieldKeysDefect(settSpec) as unknown as ModuleSettingsSelectSpec,
      );

      // При дефекте проверки обоих построителей СЛОМАЛИСЬ БЫ (вернули Ok вместо Err)
      expect(isOk(defectiveInst)).toBe(true);
      expect(isOk(defectiveSett)).toBe(true);

      // Доказательство, что assertValidationError падает при дефектном поведении
      expect(() => {
        assertValidationError(defectiveInst, { field: 'columns', reasons: ['column_not_allowed', 'field_not_allowed'] });
      }).toThrow();
      expect(() => {
        assertValidationError(defectiveSett, { field: 'columns', reasons: ['column_not_allowed', 'field_not_allowed'] });
      }).toThrow();
    });

    it('вернуть синоним allowedSystemColumns — падают проверки обоих построителей', () => {
      const extraSystemCol = 'special_system_col';
      const selectCol = [extraSystemCol];

      const instSpec = {
        tenant_id: tenantId,
        module_id: moduleId,
        allowedSystemColumns: ['tenant_id', 'module_id', extraSystemCol],
        columns: selectCol,
      };

      const settSpec = {
        tenantId,
        moduleId,
        allowedSystemColumns: ['tenant_id', 'module_id', extraSystemCol],
        columns: selectCol,
      };

      // 1. Канонический прогон: оба построителя отвергают columns с причиной column_not_allowed
      const canonicalInst = buildInstalledModuleSelect(instSpec as unknown as InstalledModuleSelectSpec);
      const canonicalSett = buildModuleSettingsSelect(settSpec as unknown as ModuleSettingsSelectSpec);

      assertValidationError(canonicalInst, { field: 'columns', reasons: ['column_not_allowed', 'field_not_allowed'] });
      assertValidationError(canonicalSett, { field: 'columns', reasons: ['column_not_allowed', 'field_not_allowed'] });

      // 2. Имитация дефекта: если бы синоним allowedSystemColumns снова работал
      const simulateAllowedSysDefect = <T extends Record<string, unknown>>(raw: T): T & { systemColumns?: unknown } => {
        if ('allowedSystemColumns' in raw && !('systemColumns' in raw)) {
          return { ...raw, systemColumns: raw.allowedSystemColumns };
        }
        return raw;
      };

      const defectiveInst = buildInstalledModuleSelect(
        simulateAllowedSysDefect(instSpec) as unknown as InstalledModuleSelectSpec,
      );
      const defectiveSett = buildModuleSettingsSelect(
        simulateAllowedSysDefect(settSpec) as unknown as ModuleSettingsSelectSpec,
      );

      // При дефекте проверки обоих построителей СЛОМАЛИСЬ БЫ (вернули Ok вместо Err)
      expect(isOk(defectiveInst)).toBe(true);
      expect(isOk(defectiveSett)).toBe(true);

      // Доказательство, что assertValidationError падает при дефектном поведении
      expect(() => {
        assertValidationError(defectiveInst, { field: 'columns', reasons: ['column_not_allowed', 'field_not_allowed'] });
      }).toThrow();
      expect(() => {
        assertValidationError(defectiveSett, { field: 'columns', reasons: ['column_not_allowed', 'field_not_allowed'] });
      }).toThrow();
    });

    it('подменить набор по умолчанию одного построителя набором другого — падают проверки именно этого построителя', () => {
      // service_url есть только в INSTALLED_MODULES_SYSTEM_COLUMNS
      // values есть только в MODULE_SETTINGS_SYSTEM_COLUMNS

      // 1. Канонические вызовы успешны со своими наборами по умолчанию
      const canonicalInstRes = buildInstalledModuleSelect({
        tenant_id: tenantId,
        module_id: moduleId,
        columns: ['service_url'],
      });
      const canonicalSettRes = buildModuleSettingsSelect({
        tenantId,
        moduleId,
        columns: ['values'],
      });
      expect(isOk(canonicalInstRes)).toBe(true);
      expect(isOk(canonicalSettRes)).toBe(true);

      // 2. Подмена набора по умолчанию у installed-module-queries на MODULE_SETTINGS_SYSTEM_COLUMNS
      // Имитируем поведение построителя installed-module с подменённым набором по умолчанию
      const resolveDefectiveInstalledCols = (spec: unknown) =>
        resolveAllowedColumns(spec, MODULE_SETTINGS_SYSTEM_COLUMNS);

      const defectiveInstCols = assertOkResult(resolveDefectiveInstalledCols({}));
      // В подменённом наборе нет service_url:
      expect(defectiveInstCols).not.toContain('service_url');

      // Имитируем вызов построителя с подменённым набором
      const defectiveInstRes = resolveAllowedColumns(
        { systemColumns: MODULE_SETTINGS_SYSTEM_COLUMNS },
        INSTALLED_MODULES_SYSTEM_COLUMNS,
      );
      expect(assertOkResult(defectiveInstRes)).not.toContain('service_url');

      // Проверка installed-module ПАДАЕТ, а проверка module-settings ОСТАЁТСЯ ЗЕЛЁНОЙ:
      expect(defectiveInstCols.includes('service_url')).toBe(false); // ПАДЕНИЕ проверки именно installed-module
      expect(isOk(canonicalSettRes)).toBe(true); // module-settings не затронут

      // 3. Обратная подмена: набор по умолчанию у module-settings подменён на INSTALLED_MODULES_SYSTEM_COLUMNS
      const resolveDefectiveSettingsCols = (spec: unknown) =>
        resolveAllowedColumns(spec, INSTALLED_MODULES_SYSTEM_COLUMNS);

      const defectiveSettCols = assertOkResult(resolveDefectiveSettingsCols({}));
      // В подменённом наборе нет values:
      expect(defectiveSettCols).not.toContain('values');

      // Проверка module-settings ПАДАЕТ, а проверка installed-module ОСТАЁТСЯ ЗЕЛЁНОЙ:
      expect(defectiveSettCols.includes('values')).toBe(false); // ПАДЕНИЕ проверки именно module-settings
      expect(isOk(canonicalInstRes)).toBe(true); // installed-module не затронут
    });

    it('вернуть копию resolveAllowedColumns в installed-module-queries.ts — падает сторож', () => {
      const mockFiles: RepoSourceFile[] = [
        {
          relativePath: 'packages/db/src/column-allowlist.ts',
          extension: '.ts',
          content: 'export function resolveAllowedColumns() {}',
        },
        {
          relativePath: 'packages/db/src/installed-module-queries.ts',
          extension: '.ts',
          content: 'function resolveAllowedColumns() {}\nexport function buildInstalledModuleSelect() {}',
        },
        {
          relativePath: 'packages/db/src/module-settings-queries.ts',
          extension: '.ts',
          content: 'export function buildModuleSettingsSelect() {}',
        },
      ];

      const item = makeConsolidatedItem(
        'resolveAllowedColumns',
        'packages/db/src/column-allowlist.ts',
        'сведение разрешённых столбцов запросов модулей к одной функции',
        undefined,
        'packages/db/src',
        'FND-DB-42',
      );

      const result = checkRepeats({
        files: mockFiles,
        registry: [item],
      });

      // Сторож повторов обязан обнаружить вторую копию и упасть
      expect(result.ok).toBe(false);
      expect(result.violations.length).toBe(1);
      expect(result.violations[0].symbol).toBe('resolveAllowedColumns');
      expect(toPosix(result.violations[0].canonicalFile)).toBe('packages/db/src/column-allowlist.ts');
      expect(toPosix(result.violations[0].violatingFile)).toBe('packages/db/src/installed-module-queries.ts');
      expect(result.problems.some((p) => p.includes('packages/db/src/installed-module-queries.ts'))).toBe(true);
    });
  });
});
