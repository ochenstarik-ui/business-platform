# Разбор доработки (rework): FND-API-11 — пространство имён прав: захват чужого namespace

- **Задача:** `FND-API-11` (`пространство имён прав: захват чужого namespace`)
- **Полоса:** `pair3`
- **Ветка:** `pair3/permission-namespace`
- **Дата проверки:** 2026-09-14
- **Проверяющий:** `agy3-test` (тестировщик пары)

## Результаты гейта

- `npm run lint`: **ПРОЙДЕН** (0 ошибок)
- `npm run typecheck`: **ПРОЙДЕН** (0 ошибок)
- `npm run build`: **ПРОЙДЕН** (15 пакетов собраны)
- `npm test`: **НЕ ПРОЙДЕН** (1 failed | 131 passed | 1 skipped, 3744 passed / 1 failed)

---

## Непройденные тесты

### 1. `apps/api/tests/module-host.test.ts > createModuleHost event routing (FND-API-8) > Requirement 1 & 6: buildModuleEventRoutes integration and error propagation > propagates duplicate_emitter error as is when two modules emit the same event`

- **Чего ждал:**
  Успешного прохождения ранее зелёного теста `propagates duplicate_emitter error as is when two modules emit the same event`:
  ```ts
  const mod1 = createManifest({
    id: 'ru.krona.orders',
    apiPrefix: '/api/v1/orders',
    permissions: ['orders.read'],
    eventsEmitted: ['orders.created'],
  });
  const modOtherOrders = createManifest({
    id: 'ru.krona.marketplace.orders',
    apiPrefix: '/api/v1/marketplace_orders',
    permissions: ['orders.write'],
    eventsEmitted: ['orders.created'],
  });

  const result = createModuleHost([mod1, modOtherOrders]);
  expect(isErr(result)).toBe(true);
  if (isErr(result)) {
    expect(result.error).toBeInstanceOf(ValidationError);
    expect(result.error.details.reason).toBe('duplicate_emitter');
  }
  ```
  - Ожидалось: `result.error.details.reason === 'duplicate_emitter'`

- **Что получил:**
  - Получено: `result.error.details.reason === 'duplicate_short_name'`
  ```
  AssertionError: expected 'duplicate_short_name' to be 'duplicate_emitter' // Object.is equality

  Expected: "duplicate_emitter"
  Received: "duplicate_short_name"

   ❯ apps/api/tests/module-host.test.ts:718:45
      716|       if (isErr(result)) {
      717|         expect(result.error).toBeInstanceOf(ValidationError);
      718|         expect(result.error.details.reason).toBe('duplicate_emitter');
         |                                             ^
      719|       }
      720|     });
  ```

- **Контекст и примечание:**
  По спецификации задачи FND-API-11:
  > «6. Уже зелёные тесты должны остаться зелёными без правок.»
  > «Гейт: npm run lint && npm run typecheck && npm test && npm run build — зелёные.»
  
  В хосте `createModuleHost` построение реестра прав (`buildModulePermissionRegistry`, шаг 5) вызывается до построения маршрутов событий (`buildModuleEventRoutes`, шаг 6).
  Так как оба модуля имеют идентификаторы `ru.krona.orders` и `ru.krona.marketplace.orders`, они дают одинаковый `shortName` (`orders`). При вызове `buildModulePermissionRegistry` на шаге 5 происходит ошибка `duplicate_short_name`, и выполнение до шага 6 (`duplicate_emitter`) не доходит.
  
  Тестировщик в соответствии с дисциплиной PAIRED-TESTING и границами задачи FND-API-11 не может модифицировать файлы тестов других компонентов (`apps/api/tests/module-host.test.ts`), файлы реализации (`src/**`), или подгонять ожидания под наблюдаемое поведение.
  
  Кодер отметил эту коллизию в своём отчёте, однако общий гейт `npm test` на ветке остаётся красным (1 фейл). Задача переносится в rework для согласования с ревьюером или устранения регрессии существующего сценария согласно требованию 6 спецификации.
