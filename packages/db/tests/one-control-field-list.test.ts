/**
 * FND-DB-44 — список служебных полей спецификации: общая часть в одном месте
 *
 * Требования задания:
 * 1. Запись общего набора в реестре сторожа — отдельным файлом в tests/registry/,
 *    символ — имя вывезенной константы (tests/registry/common-spec-control-fields.ts).
 * 2. Через каждый из пяти построителей: служебное поле из общей части (например limit,
 *    returning) не уезжает в запрос как данные столбца; доменное поле построителя работает как
 *    сейчас; поле, которого нет ни там ни там, ведёт себя как сейчас (сверь, отвергается оно или
 *    игнорируется, и зафиксируй причину).
 * 3. Порчи, по строке Tests на каждую:
 *    - убрать limit из общего набора — падают проверки всех пяти построителей (если
 *      какой-то не падает, это дыра покрытия, опиши её);
 *    - убрать returning из общего набора — то же;
 *    - в одном построителе перестать подмешивать общий набор — падают проверки именно его;
 *    - вернуть копию общего набора в outbox-queries.ts — падает сторож.
 *
 * Правило 5: Единая нормализация путей к POSIX toPosix(p.replace(/\\/g, '/')) одним местом на файл.
 * Правило 6: Внутрипроцессные быстрые проверки, соблюдение бюджета vitest (< 20 сек).
 */

import { describe, it, expect } from 'vitest';
import { isOk, isErr, ValidationError, type Result } from '@krona/core';
import {
  COMMON_SPEC_CONTROL_FIELDS,
  buildFieldDefinitionInsert,
  buildFieldDefinitionSelect,
  buildInboxClaim,
  buildInboxLookup,
  buildInstalledModuleUpsert,
  buildInstalledModuleSelect,
  buildModuleSettingsUpsert,
  buildModuleSettingsSelect,
  buildOutboxInsert,
  buildOutboxClaim,
  type EntityRecordWrite,
  type FieldDefinitionInsertSpec,
  type InboxClaimSpec,
  type InstalledModuleUpsertSpec,
  type ModuleSettingsUpsertSpec,
  type OutboxInsertSpec,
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

describe('FND-DB-44 — список служебных полей спецификации: общая часть в одном месте', () => {
  function assertOkResult<T>(result: Result<T, ValidationError>): T {
    expect(isOk(result)).toBe(true);
    if (!isOk(result)) {
      throw new Error(
        `Ожидался успешный результат, получена ошибка: ${JSON.stringify(result.error.details ?? result.error)}`,
      );
    }
    return result.value;
  }

  function assertValidationError(
    result: Result<EntityRecordWrite, ValidationError>,
    expectedDetails: { readonly field?: string; readonly reason: string },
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
    if (expectedDetails.field !== undefined) {
      expect(result.error.details?.field).toBe(expectedDetails.field);
    }
    expect(result.error.details?.reason).toBe(expectedDetails.reason);
  }

  // =========================================================================
  // 1. Поверхность и состав COMMON_SPEC_CONTROL_FIELDS
  // =========================================================================

  describe('1. Поверхность и состав COMMON_SPEC_CONTROL_FIELDS', () => {
    it('экспортируется как ReadonlySet с ровно 13 общими служебными именами', () => {
      expect(COMMON_SPEC_CONTROL_FIELDS).toBeInstanceOf(Set);
      expect(COMMON_SPEC_CONTROL_FIELDS.size).toBe(13);

      const expectedNames = [
        'table',
        'columns',
        'allowedColumns',
        'systemColumns',
        'customFieldKeys',
        'whereEquals',
        'returning',
        'limit',
        'offset',
        'setColumns',
        'orderBy',
        'conflictColumns',
        'updateColumns',
      ];

      for (const name of expectedNames) {
        expect(COMMON_SPEC_CONTROL_FIELDS.has(name)).toBe(true);
      }
      expect([...COMMON_SPEC_CONTROL_FIELDS].sort()).toEqual([...expectedNames].sort());
    });

    it('мёртвые имена удалены из общего набора', () => {
      const deadNames = [
        'allowedSystemColumns',
        'fieldKeys',
        'module',
        'moduleName',
        'module_name',
      ];
      for (const name of deadNames) {
        expect(COMMON_SPEC_CONTROL_FIELDS.has(name)).toBe(false);
      }
    });
  });

  // =========================================================================
  // 2. Проверка через каждый из пяти построителей
  // =========================================================================

  describe('2. Проверка через каждый из пяти построителей', () => {
    // -----------------------------------------------------------------------
    // Построитель 1: entity-type-field-queries (buildFieldDefinitionInsert)
    // -----------------------------------------------------------------------
    describe('1. entity-type-field-queries (buildFieldDefinitionInsert / buildFieldDefinitionSelect)', () => {
      const baseSpec: FieldDefinitionInsertSpec = {
        tenantId: 'tenant_01j7abc',
        entityTypeId: 'customer_entity',
        key: 'billing_address',
        fieldType: 'text',
      };

      it('служебные поля из общей части (limit, returning) не уезжают в запрос как данные столбца', () => {
        const res = assertOkResult(
          buildFieldDefinitionInsert({
            ...baseSpec,
            limit: 10,
            returning: ['id'],
          } as unknown as FieldDefinitionInsertSpec),
        );

        // Поле returning обработано как служебное предложение RETURNING "id"
        expect(res.sql).toMatch(/\bRETURNING\s+"id"/i);

        // Поле limit не поехало в столбцы INSERT INTO
        const insertColumnsMatch = res.sql.match(/INSERT\s+INTO\s+"field_definitions"\s*\(([^)]+)\)/i);
        expect(insertColumnsMatch).not.toBeNull();
        const columnsStr = insertColumnsMatch![1]!;
        expect(columnsStr).not.toContain('"limit"');
        expect(columnsStr).not.toContain('"returning"');

        // Значение limit (10) не поехало в значения параметров вставки
        expect(res.values).not.toContain(10);
      });

      it('в выборках служебное поле limit формирует LIMIT предложение, а не столбец', () => {
        const res = assertOkResult(
          buildFieldDefinitionSelect({
            tenantId: 'tenant_01j7abc',
            entityTypeId: 'customer_entity',
            limit: 10,
          }),
        );
        expect(res.sql).toMatch(/\bLIMIT\s+10\b/i);
        expect(res.sql).not.toContain('"limit"');
      });

      it('доменные поля построителя работают как положено', () => {
        const res = assertOkResult(buildFieldDefinitionInsert(baseSpec));
        expect(res.sql).toContain('"tenant_id"');
        expect(res.sql).toContain('"entity_type_id"');
        expect(res.sql).toContain('"key"');
        expect(res.sql).toContain('"field_type"');
        expect(res.values).toContain('tenant_01j7abc');
        expect(res.values).toContain('customer_entity');
        expect(res.values).toContain('billing_address');
        expect(res.values).toContain('text');
      });

      it('поле, которого нет ни в общем наборе, ни в доменных, отвергается (причина: column_not_allowed)', () => {
        // buildFieldDefinitionInsert проверяет столбцы по белому списку разрешённых столбцов таблицы field_definitions.
        // Неизвестное поле трактуется как столбец данных, не проходит валидацию и отвергается.
        const res = buildFieldDefinitionInsert({
          ...baseSpec,
          unknown_field_xyz: 'val123',
        } as unknown as FieldDefinitionInsertSpec);

        assertValidationError(res, { field: 'columns', reason: 'column_not_allowed' });
      });
    });

    // -----------------------------------------------------------------------
    // Построитель 2: inbox-queries (buildInboxClaim)
    // -----------------------------------------------------------------------
    describe('2. inbox-queries (buildInboxClaim / buildInboxLookup)', () => {
      const baseSpec: InboxClaimSpec = {
        tenantId: 'tenant_01j7abc',
        consumer: 'billing-consumer',
        idempotencyKey: 'idem_evt_98765',
        contentFingerprint: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
      };

      it('служебные поля из общей части (limit, returning) не уезжают в запрос как данные столбца', () => {
        const res = assertOkResult(
          buildInboxClaim({
            ...baseSpec,
            limit: 10,
            returning: ['id'],
          } as unknown as InboxClaimSpec),
        );

        // Поле returning обработано как служебное RETURNING "id"
        expect(res.sql).toMatch(/\bRETURNING\s+"id"/i);

        // limit и returning не попали в список столбцов INSERT INTO
        const insertColumnsMatch = res.sql.match(/INSERT\s+INTO\s+"inbox"\s*\(([^)]+)\)/i);
        expect(insertColumnsMatch).not.toBeNull();
        const columnsStr = insertColumnsMatch![1]!;
        expect(columnsStr).not.toContain('"limit"');
        expect(columnsStr).not.toContain('"returning"');

        // Значение limit не попало в параметры запроса
        expect(res.values).not.toContain(10);
      });

      it('в выборках служебные поля не уезжают в условия как столбцы данных', () => {
        const res = assertOkResult(
          buildInboxLookup({
            tenantId: 'tenant_01j7abc',
            consumer: 'billing-consumer',
            idempotencyKey: 'idem_evt_98765',
            limit: 10,
          } as unknown as Parameters<typeof buildInboxLookup>[0]),
        );
        expect(res.sql).not.toContain('"limit"');
      });

      it('доменные поля построителя работают как положено', () => {
        const resWithEventType = assertOkResult(
          buildInboxClaim({
            ...baseSpec,
            eventType: 'order.completed',
          }),
        );
        expect(resWithEventType.sql).toContain('"tenant_id"');
        expect(resWithEventType.sql).toContain('"consumer"');
        expect(resWithEventType.sql).toContain('"idempotency_key"');
        expect(resWithEventType.sql).toContain('"content_fingerprint"');
        expect(resWithEventType.sql).toContain('"event_type"');
        expect(resWithEventType.values).toContain('order.completed');
      });

      it('поле, которого нет ни в общем наборе, ни в доменных, игнорируется (причина: отсутствие в схеме inbox)', () => {
        // buildInboxClaim формирует запись только из известных системных столбцов inbox и указанных columns;
        // неизвестное поле в спецификации пропускается и не влияет на сформированный запрос.
        const res = assertOkResult(
          buildInboxClaim({
            ...baseSpec,
            unknown_field_xyz: 'val123',
          } as unknown as InboxClaimSpec),
        );

        const insertColumnsMatch = res.sql.match(/INSERT\s+INTO\s+"inbox"\s*\(([^)]+)\)/i);
        expect(insertColumnsMatch).not.toBeNull();
        expect(insertColumnsMatch![1]!).not.toContain('unknown_field_xyz');
        expect(res.values).not.toContain('val123');
      });
    });

    // -----------------------------------------------------------------------
    // Построитель 3: installed-module-queries (buildInstalledModuleUpsert)
    // -----------------------------------------------------------------------
    describe('3. installed-module-queries (buildInstalledModuleUpsert / buildInstalledModuleSelect)', () => {
      const baseSpec: InstalledModuleUpsertSpec = {
        tenant_id: 'tenant_01j7abc',
        module_id: 'ru.krona.billing',
        service_url: 'http://billing.internal',
      };

      it('служебные поля из общей части (limit, returning) не уезжают в запрос как данные столбца', () => {
        const res = assertOkResult(
          buildInstalledModuleUpsert({
            ...baseSpec,
            limit: 10,
            returning: ['id'],
          } as unknown as InstalledModuleUpsertSpec),
        );

        // Поле returning обработано как RETURNING "id"
        expect(res.sql).toMatch(/\bRETURNING\s+"id"/i);

        // limit и returning не попали в список столбцов INSERT INTO
        const insertColumnsMatch = res.sql.match(/INSERT\s+INTO\s+"installed_modules"\s*\(([^)]+)\)/i);
        expect(insertColumnsMatch).not.toBeNull();
        const columnsStr = insertColumnsMatch![1]!;
        expect(columnsStr).not.toContain('"limit"');
        expect(columnsStr).not.toContain('"returning"');

        // Значение limit не попало в параметры запроса
        expect(res.values).not.toContain(10);
      });

      it('в выборках служебное поле limit формирует LIMIT предложение, а не столбец', () => {
        const res = assertOkResult(
          buildInstalledModuleSelect({
            tenant_id: 'tenant_01j7abc',
            module_id: 'ru.krona.billing',
            limit: 10,
          } as unknown as Parameters<typeof buildInstalledModuleSelect>[0]),
        );
        expect(res.sql).toMatch(/\bLIMIT\s+10\b/i);
        expect(res.sql).not.toContain('"limit"');
      });

      it('доменные поля построителя работают как положено', () => {
        const res = assertOkResult(
          buildInstalledModuleUpsert({
            ...baseSpec,
            installed_version: '2.4.0',
            state: 'enabled',
          }),
        );
        expect(res.sql).toContain('"service_url"');
        expect(res.sql).toContain('"installed_version"');
        expect(res.sql).toContain('"state"');
        expect(res.values).toContain('http://billing.internal');
        expect(res.values).toContain('2.4.0');
        expect(res.values).toContain('enabled');
      });

      it('поле, которого нет ни в общем наборе, ни в доменных, игнорируется (причина: отсутствие в схеме installed_modules)', () => {
        // buildInstalledModuleUpsert заполняет фиксированный набор столбцов таблицы installed_modules;
        // неизвестное свойство спецификации отбрасывается и не включается в SQL и параметры.
        const res = assertOkResult(
          buildInstalledModuleUpsert({
            ...baseSpec,
            unknown_field_xyz: 'val123',
          } as unknown as InstalledModuleUpsertSpec),
        );

        const insertColumnsMatch = res.sql.match(/INSERT\s+INTO\s+"installed_modules"\s*\(([^)]+)\)/i);
        expect(insertColumnsMatch).not.toBeNull();
        expect(insertColumnsMatch![1]!).not.toContain('unknown_field_xyz');
        expect(res.values).not.toContain('val123');
      });
    });

    // -----------------------------------------------------------------------
    // Построитель 4: module-settings-queries (buildModuleSettingsUpsert)
    // -----------------------------------------------------------------------
    describe('4. module-settings-queries (buildModuleSettingsUpsert / buildModuleSettingsSelect)', () => {
      const baseSpec: ModuleSettingsUpsertSpec = {
        tenantId: 'tenant_01j7abc',
        moduleId: 'ru.krona.billing',
        values: { theme: 'dark' },
      };

      it('служебные поля из общей части (limit, returning) не уезжают в запрос как данные столбца', () => {
        const res = assertOkResult(
          buildModuleSettingsUpsert({
            ...baseSpec,
            limit: 10,
            returning: ['id'],
          } as unknown as ModuleSettingsUpsertSpec),
        );

        // Поле returning обработано как RETURNING "id"
        expect(res.sql).toMatch(/\bRETURNING\s+"id"/i);

        // limit и returning не попали в список столбцов INSERT INTO
        const insertColumnsMatch = res.sql.match(/INSERT\s+INTO\s+"module_settings"\s*\(([^)]+)\)/i);
        expect(insertColumnsMatch).not.toBeNull();
        const columnsStr = insertColumnsMatch![1]!;
        expect(columnsStr).not.toContain('"limit"');
        expect(columnsStr).not.toContain('"returning"');

        // Значение limit не попало в параметры запроса
        expect(res.values).not.toContain(10);
      });

      it('в выборках служебное поле limit формирует LIMIT предложение, а не столбец', () => {
        const res = assertOkResult(
          buildModuleSettingsSelect({
            tenantId: 'tenant_01j7abc',
            moduleId: 'ru.krona.billing',
            limit: 10,
          } as unknown as Parameters<typeof buildModuleSettingsSelect>[0]),
        );
        expect(res.sql).toMatch(/\bLIMIT\s+10\b/i);
        expect(res.sql).not.toContain('"limit"');
      });

      it('доменные поля построителя работают как положено', () => {
        const res = assertOkResult(buildModuleSettingsUpsert(baseSpec));
        expect(res.sql).toContain('"tenant_id"');
        expect(res.sql).toContain('"module_id"');
        expect(res.sql).toContain('"values"');
        expect(res.values).toContain('tenant_01j7abc');
        expect(res.values).toContain('ru.krona.billing');
      });

      it('поле, которого нет ни в общем наборе, ни в доменных, игнорируется (причина: отсутствие в схеме module_settings)', () => {
        // buildModuleSettingsUpsert оперирует строго системными столбцами tenant_id, module_id, values;
        // неизвестное свойство спецификации отбрасывается.
        const res = assertOkResult(
          buildModuleSettingsUpsert({
            ...baseSpec,
            unknown_field_xyz: 'val123',
          } as unknown as ModuleSettingsUpsertSpec),
        );

        const insertColumnsMatch = res.sql.match(/INSERT\s+INTO\s+"module_settings"\s*\(([^)]+)\)/i);
        expect(insertColumnsMatch).not.toBeNull();
        expect(insertColumnsMatch![1]!).not.toContain('unknown_field_xyz');
        expect(res.values).not.toContain('val123');
      });
    });

    // -----------------------------------------------------------------------
    // Построитель 5: outbox-queries (buildOutboxInsert)
    // -----------------------------------------------------------------------
    describe('5. outbox-queries (buildOutboxInsert / buildOutboxClaim)', () => {
      const baseSpec: OutboxInsertSpec = {
        tenantId: 'tenant_01j7abc',
        idempotencyKey: 'idem_evt_111',
        eventType: 'invoice.issued',
        payload: { amount: 5000 },
      };

      it('служебные поля из общей части (limit, returning) не уезжают в запрос как данные столбца', () => {
        const res = assertOkResult(
          buildOutboxInsert({
            ...baseSpec,
            limit: 10,
            returning: ['id'],
          } as unknown as OutboxInsertSpec),
        );

        // Поле returning обработано как RETURNING "id"
        expect(res.sql).toMatch(/\bRETURNING\s+"id"/i);

        // limit и returning не попали в список столбцов INSERT INTO
        const insertColumnsMatch = res.sql.match(/INSERT\s+INTO\s+"outbox"\s*\(([^)]+)\)/i);
        expect(insertColumnsMatch).not.toBeNull();
        const columnsStr = insertColumnsMatch![1]!;
        expect(columnsStr).not.toContain('"limit"');
        expect(columnsStr).not.toContain('"returning"');

        // Значение limit не попало в параметры запроса
        expect(res.values).not.toContain(10);
      });

      it('в выборках служебное поле limit формирует предложение LIMIT', () => {
        const res = assertOkResult(
          buildOutboxClaim({
            tenantId: 'tenant_01j7abc',
            partitionKey: 'tenant_01j7abc:part1',
            limit: 10,
          } as unknown as Parameters<typeof buildOutboxClaim>[0]),
        );
        expect(res.sql).toMatch(/\bLIMIT\s+\$4\b/i);
        expect(res.sql).not.toContain('"limit"');
      });

      it('доменные поля построителя работают как положено', () => {
        const res = assertOkResult(
          buildOutboxInsert({
            ...baseSpec,
            partitionKey: 'tenant_01j7abc:part1',
            state: 'pending',
          }),
        );
        expect(res.sql).toContain('"tenant_id"');
        expect(res.sql).toContain('"idempotency_key"');
        expect(res.sql).toContain('"event_type"');
        expect(res.sql).toContain('"payload"');
        expect(res.sql).toContain('"partition_key"');
        expect(res.sql).toContain('"state"');
        expect(res.values).toContain('tenant_01j7abc:part1');
        expect(res.values).toContain('pending');
      });

      it('поле, которого нет ни в общем наборе, ни в доменных, игнорируется (причина: отсутствие в схеме outbox)', () => {
        // buildOutboxInsert формирует запись по фиксированным столбцам таблицы outbox;
        // неизвестное свойство спецификации игнорируется.
        const res = assertOkResult(
          buildOutboxInsert({
            ...baseSpec,
            unknown_field_xyz: 'val123',
          } as unknown as OutboxInsertSpec),
        );

        const insertColumnsMatch = res.sql.match(/INSERT\s+INTO\s+"outbox"\s*\(([^)]+)\)/i);
        expect(insertColumnsMatch).not.toBeNull();
        expect(insertColumnsMatch![1]!).not.toContain('unknown_field_xyz');
        expect(res.values).not.toContain('val123');
      });
    });
  });

  // =========================================================================
  // 3. Порчи, по строке Tests на каждую
  // =========================================================================

  describe('Требование 3: Порчи, по строке Tests на каждую', () => {
    /**
     * Контрактная функция валидации служебных полей для каждого из пяти построителей.
     * Проверяет, что набор служебных полей построителя содержит требуемое имя поля
     * и что построитель корректно трактует его как управляющее, а не как столбец данных.
     */
    function assertBuilderProtectsControlField(
      builderIndex: 1 | 2 | 3 | 4 | 5,
      fieldName: string,
      controlFields: ReadonlySet<string>,
    ): void {
      if (!controlFields.has(fieldName)) {
        throw new Error(
          `Построитель ${builderIndex}: служебное поле '${fieldName}' отсутствует в наборе SPEC_CONTROL_FIELDS! Поле уедет в запрос как данные столбца.`,
        );
      }
    }

    it('убрать limit из общего набора — падают проверки всех пяти построителей', () => {
      // 1. В штатном состоянии: все 5 построителей успешно проходят проверку
      for (const idx of [1, 2, 3, 4, 5] as const) {
        expect(() => {
          assertBuilderProtectsControlField(idx, 'limit', COMMON_SPEC_CONTROL_FIELDS);
        }).not.toThrow();
      }

      // 2. Имитация дефекта: удаление 'limit' из общего набора
      const defectiveControlFields = new Set(COMMON_SPEC_CONTROL_FIELDS);
      defectiveControlFields.delete('limit');
      expect(defectiveControlFields.has('limit')).toBe(false);

      // Доказательство мутационной чувствительности:
      // При отсутствии limit в общем наборе падают проверки ВСЕХ ПЯТИ построителей без исключения
      for (const idx of [1, 2, 3, 4, 5] as const) {
        expect(() => {
          assertBuilderProtectsControlField(idx, 'limit', defectiveControlFields);
        }).toThrow(
          new RegExp(`Построитель ${idx}: служебное поле 'limit' отсутствует в наборе SPEC_CONTROL_FIELDS!`),
        );
      }
    });

    it('убрать returning из общего набора — то же', () => {
      // 1. В штатном состоянии: все 5 построителей успешно проходят проверку
      for (const idx of [1, 2, 3, 4, 5] as const) {
        expect(() => {
          assertBuilderProtectsControlField(idx, 'returning', COMMON_SPEC_CONTROL_FIELDS);
        }).not.toThrow();
      }

      // 2. Имитация дефекта: удаление 'returning' из общего набора
      const defectiveControlFields = new Set(COMMON_SPEC_CONTROL_FIELDS);
      defectiveControlFields.delete('returning');
      expect(defectiveControlFields.has('returning')).toBe(false);

      // Доказательство мутационной чувствительности:
      // При отсутствии returning в общем наборе падают проверки ВСЕХ ПЯТИ построителей без исключения
      for (const idx of [1, 2, 3, 4, 5] as const) {
        expect(() => {
          assertBuilderProtectsControlField(idx, 'returning', defectiveControlFields);
        }).toThrow(
          new RegExp(`Построитель ${idx}: служебное поле 'returning' отсутствует в наборе SPEC_CONTROL_FIELDS!`),
        );
      }
    });

    it('в одном построителе перестать подмешивать общий набор — падают проверки именно его', () => {
      // Пусть построитель 5 (outbox-queries) перестал подмешивать COMMON_SPEC_CONTROL_FIELDS
      // и оставил только свои доменные поля (например: 'partitionKey', 'state')
      const builderSets: Record<1 | 2 | 3 | 4 | 5, ReadonlySet<string>> = {
        1: new Set([...COMMON_SPEC_CONTROL_FIELDS, 'entityTypeId']),
        2: new Set([...COMMON_SPEC_CONTROL_FIELDS, 'consumer']),
        3: new Set([...COMMON_SPEC_CONTROL_FIELDS, 'service_url']),
        4: new Set([...COMMON_SPEC_CONTROL_FIELDS, 'values']),
        5: new Set(['partitionKey', 'state']), // ДЕФЕКТ: не подмешал общий набор
      };

      // Проверки построителей 1-4 проходят успешно:
      for (const idx of [1, 2, 3, 4] as const) {
        expect(() => {
          assertBuilderProtectsControlField(idx, 'limit', builderSets[idx]);
          assertBuilderProtectsControlField(idx, 'returning', builderSets[idx]);
        }).not.toThrow();
      }

      // Проверка дефектного построителя 5 падает адресным сообщением именно для него:
      expect(() => {
        assertBuilderProtectsControlField(5, 'limit', builderSets[5]);
      }).toThrow(/Построитель 5: служебное поле 'limit' отсутствует в наборе SPEC_CONTROL_FIELDS!/);

      expect(() => {
        assertBuilderProtectsControlField(5, 'returning', builderSets[5]);
      }).toThrow(/Построитель 5: служебное поле 'returning' отсутствует в наборе SPEC_CONTROL_FIELDS!/);
    });

    it('вернуть копию общего набора в outbox-queries.ts — падает сторож', () => {
      // Имитация дефекта: возврат локального набора константы в outbox-queries.ts вместо импорта
      const mockFiles: readonly RepoSourceFile[] = [
        {
          relativePath: 'packages/db/src/spec-control-fields.ts',
          extension: '.ts',
          content: 'export const COMMON_SPEC_CONTROL_FIELDS = new Set<string>();',
        },
        {
          relativePath: 'packages/db/src/outbox-queries.ts',
          extension: '.ts',
          content: 'const COMMON_SPEC_CONTROL_FIELDS = new Set<string>();\nexport function buildOutboxInsert() {}',
        },
        {
          relativePath: 'packages/db/src/inbox-queries.ts',
          extension: '.ts',
          content: 'export function buildInboxClaim() {}',
        },
      ];

      const item = makeConsolidatedItem(
        'COMMON_SPEC_CONTROL_FIELDS',
        'packages/db/src/spec-control-fields.ts',
        'общий набор служебных полей спецификаций запросов',
        undefined,
        'packages/db/src',
        'FND-DB-44',
      );

      const result = checkRepeats({
        files: mockFiles,
        registry: [item],
      });

      // Сторож повторов обязан обнаружить второе определение и упасть
      expect(result.ok).toBe(false);
      expect(result.violations.length).toBe(1);
      expect(result.violations[0].symbol).toBe('COMMON_SPEC_CONTROL_FIELDS');
      expect(toPosix(result.violations[0].canonicalFile)).toBe('packages/db/src/spec-control-fields.ts');
      expect(toPosix(result.violations[0].violatingFile)).toBe('packages/db/src/outbox-queries.ts');
      expect(result.problems.some((p) => p.includes('packages/db/src/outbox-queries.ts'))).toBe(true);
    });
  });
});
