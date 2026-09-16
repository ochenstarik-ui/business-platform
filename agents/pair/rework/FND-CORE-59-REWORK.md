# Непройденные тесты FND-CORE-59: сборка схемы сущности из определений хранилища

- **Ветка:** `pair/entity-type-registry`
- **Дата:** 2026-09-17
- **Тестировщик:** `agy-test`

---

## Результаты гейта

- `npm run lint` (`eslint .`) — **ПРОЙДЕН** (0 ошибок по всему монорепозиторию)
- `npm run typecheck` (`tsc --build`) — **ПРОЙДЕН** (0 ошибок)
- `npm test` — **НЕ ПРОЙДЕН** (2 failed в `packages/core/tests/entity-type-registry.test.ts`)
- `npm run build` (`turbo run build`) — **ПРОЙДЕН** (все 15 пакетов успешно собраны)

---

## Список непройденных проверок

### 1. `buildSchemaFromFieldRows (FND-CORE-59) > Requirement 5: Ordering and assembly of schema fields > works with empty systemFields and non-empty rows`

- **Файл:** `packages/core/tests/entity-type-registry.test.ts:529:22`
- **Чего ждал:** Успешный результат `Ok(EntitySchema)` с собранной схемой, содержащей только кастомные поля (`schema.fields.length === 2`, поля `approval_notes` и `billing_code` со свойством `system: false`).
- **Что получил:** Ошибка `Err(ValidationError)`: `{"field":"systemFields","reason":"empty"}`
- **Вывод ошибки:**
  ```text
  Error: Expected Ok, got Err: {"field":"systemFields","reason":"empty"}
   ❯ assertSuccess packages/core/tests/entity-type-registry.test.ts:13:11
   ❯ packages/core/tests/entity-type-registry.test.ts:529:22
  ```

### 2. `buildSchemaFromFieldRows (FND-CORE-59) > Requirement 5: Ordering and assembly of schema fields > works with both empty systemFields and empty rows`

- **Файл:** `packages/core/tests/entity-type-registry.test.ts:540:22`
- **Чего ждал:** Успешный результат `Ok(EntitySchema)` с пустой схемой (`schema.entity === 'empty_entity'`, `schema.fields === []`).
- **Что получил:** Ошибка `Err(ValidationError)`: `{"field":"systemFields","reason":"empty"}`
- **Вывод ошибки:**
  ```text
  Error: Expected Ok, got Err: {"field":"systemFields","reason":"empty"}
   ❯ assertSuccess packages/core/tests/entity-type-registry.test.ts:13:11
   ❯ packages/core/tests/entity-type-registry.test.ts:540:22
  ```

---

## Анализ расхождения и позиции сторон

1. **Позиция кодера (`agy-codex`):**
   - Требование 3 задания FND-CORE-59 прямо обязывает:
     > *«Не переписывать готовое. Собрать из rows список определений и передать его в buildEntitySchema вместе с entity и systemFields. Порядок, заморозку и затенение системных полей делает он — дублировать его правила запрещено. Если buildEntitySchema вернул отказ, вернуть его отказ как есть, ничего не подменяя.»*
   - `buildEntitySchema` (норматив FND-CORE-1) при пустом массиве системных полей (`systemFields.length === 0`) возвращает отказ `{ field: 'systemFields', reason: 'empty' }`.
   - Подгонять реализацию под тесты кодеру запрещено правилом 8 задания и регламентом `agents/PAIRED-TESTING.md`.

2. **Позиция тестов:**
   - Тесты предполагали сценарий, где сущность может быть создана без системных полей либо системные поля могут временно отсутствовать.
   - Однако согласно `agents/PAIRED-TESTING.md` тестировщику строго запрещено самостоятельно подгонять ожидания под наблюдаемое поведение реализации.
   - Пункт 5 регламента: *«Расхождение решает ревьюер. Если тест падает, вопрос не "кто прав", а "что говорит задание". Ошибка может быть в реализации, а может — в тесте.»*

Задача возвращается в `agents/pair/rework/` для согласования/решения ревьюером:
- Если сущности в платформе обязаны иметь хотя бы одно системное поле (текущий контракт `buildEntitySchema`), то после подтверждения ревьюером эти 2 теста будут скорректированы тестировщиком на ожидание отказа `empty`.
- Если же вызов `buildSchemaFromFieldRows` должен допускать сущности без системных полей, потребуется изменение соответствующего контракта.
