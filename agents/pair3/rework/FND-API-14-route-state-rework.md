# Разбор доработки (rework): FND-API-14 — маршрутизатор переходит с булева enabled на состояние модуля

- **Задача:** `FND-API-14` (`маршрутизатор переходит с булева enabled на состояние модуля`)
- **Полоса:** `pair3`
- **Ветка:** `pair3/route-state`
- **Дата проверки:** 2026-09-14
- **Проверяющий:** `agy3-test` (тестировщик пары)

## Результаты гейта

- `npm run lint`: **ПРОЙДЕН** (0 ошибок, 0 предупреждений)
- `npm run typecheck`: **ПРОЙДЕН** (0 ошибок)
- `npm run build`: **ПРОЙДЕН** (15 пакетов собраны успешно)
- `npm test`: **НЕ ПРОЙДЕН** (1 failed | 135 passed | 1 skipped, 3998 passed / 1 failed)

---

## Непройденные тесты

### 1. `apps/api/tests/module-snapshot.test.ts > buildModuleSnapshot unit tests (FND-API-10) > Integration with foundational builders > accepts outputs of buildModuleMountTable, buildModulePermissionRegistry, buildModuleEventRoutes, and buildUiExtensionIndex`

- **Чего ждал:**
  Успешного прохождения интеграционного теста совместимости базовых билдеров платформы:
  ```ts
  const mountRes = buildModuleMountTable([
    { id: 'ru.krona.catalog', apiPrefix: '/api/v1/catalog' },
    { id: 'ru.krona.orders', apiPrefix: '/api/v1/orders' },
  ]);
  expect(isOk(mountRes)).toBe(true);

  // ...
  const result = buildModuleSnapshot({
    table: mountRes.value,
    registry: registryRes.value,
    eventRoutes: eventRes.value,
    uiExtensions: uiRes.value,
  });

  expect(isOk(result)).toBe(true);
  ```
  - Ожидалось: `buildModuleSnapshot` успешно принимает результат `buildModuleMountTable` (`isOk(result) === true`).

- **Что получил:**
  - Получено: `result` возвращает `ValidationError` с деталями `{ field: 'table', reason: 'invalid_type' }`:
  ```
  AssertionError: expected false to be true // Object.is equality

  - Expected
  + Received

  - true
  + false

   ❯ apps/api/tests/module-snapshot.test.ts:1005:30
      1003|         });
      1004| 
      1005|         expect(isOk(result)).toBe(true);
         |                              ^
      1006|         if (isOk(result)) {
      1007|           expect(result.value.totalModules).toBe(2);
  ```

- **Причина и контекст:**
  1. В рамках FND-API-14 требование 1 и требование 4 гласят:
     > «1. В `module-route.ts` заменить поле `enabled: boolean` на `state: ModuleState` (импорт из `./module-lifecycle.js`). Булева поля не оставлять: два источника истины о том, работает ли модуль, разойдутся при первом же изменении.»
     > «4. `module-mount.ts` и `module-host.ts` привести к новому полю. Если где-то состояние взять неоткуда, потому что источник его не передаёт, — не подставлять `enabled` по умолчанию.»
  2. В соответствии с этим `buildModuleMountTable` теперь возвращает `MountedModule` в форме `{ id, apiPrefix, state }` (без булева поля `enabled`).
  3. Однако функция `buildModuleSnapshot` в `apps/api/src/module-snapshot.ts` (строки 75-77), принимающая на вход `table: ModuleMountTable`, по-прежнему содержит валидацию:
     ```ts
     if (!hasOwn(mRecord, 'enabled') || typeof mRecord.enabled !== 'boolean') {
       return err(new ValidationError({ field: 'table', reason: 'invalid_type' }));
     }
     ```
     а также подсчитывает `enabledModules` через `m.enabled`.
  4. В результате `buildModuleSnapshot` отклоняет реальный результат `buildModuleMountTable`, считая его невалидным, и интеграционный тест `module-snapshot.test.ts:951` падает.
  5. В соответствии с правилами `PAIRED-TESTING.md` тестировщик не имеет права модифицировать файлы реализации (`apps/api/src/module-snapshot.ts`), а также не имеет права подгонять ожидания интеграционного теста под сломанное поведение.
  6. Кодеру необходимо в `src/**` обновить `buildModuleSnapshot` в `apps/api/src/module-snapshot.ts` для поддержки нового формата `MountedModule` (`state: ModuleState`, либо с выводом `enabled` из `state === 'enabled'`).
