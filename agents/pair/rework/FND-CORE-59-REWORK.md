# Непройденные тесты FND-CORE-59: сборка схемы сущности из определений хранилища

- **Ветка:** `pair/entity-type-registry`
- **Дата:** 2026-09-17
- **Тестировщик:** `agy-test`

---

## Результаты гейта

- `npm run lint` (`eslint .`) — **ПРОЙДЕН** (0 ошибок по всему монорепозиторию)
- `npm run typecheck` (`tsc --build`) — **ПРОЙДЕН** (0 ошибок)
- `npm test` — **НЕ ПРОЙДЕН** (2 failed в `packages/core/tests/entity-type-registry.test.ts`, 11156 passed, 1 skipped)
- `npm run build` (`turbo run build`) — **ПРОЙДЕН** (все 15 пакетов успешно собраны)

---

## Список непройденных проверок

### 1. `buildSchemaFromFieldRows (FND-CORE-59) > Requirement 5: Ordering and assembly of schema fields > works with empty systemFields and non-empty rows`

- **Файл:** `packages/core/tests/entity-type-registry.test.ts:527-536`
- **Чего ждал:** Успешный результат `Ok(EntitySchema)` со схемой, содержащей только кастомные поля (`schema.fields.length === 2`, поля `approval_notes` и `billing_code` со свойством `system: false`).
- **Что получил:** Ошибка `Err(ValidationError)`: `{"field":"systemFields","reason":"empty"}`
- **Вывод ошибки:**
  ```text
  Error: Expected Ok, got Err: {"field":"systemFields","reason":"empty"}
   ❯ assertSuccess packages/core/tests/entity-type-registry.test.ts:13:11
   ❯ packages/core/tests/entity-type-registry.test.ts:529:22
  ```

### 2. `buildSchemaFromFieldRows (FND-CORE-59) > Requirement 5: Ordering and assembly of schema fields > works with both empty systemFields and empty rows`

- **Файл:** `packages/core/tests/entity-type-registry.test.ts:538-544`
- **Чего ждал:** Успешный результат `Ok(EntitySchema)` с пустой схемой (`schema.entity === 'empty_entity'`, `schema.fields === []`).
- **Что получил:** Ошибка `Err(ValidationError)`: `{"field":"systemFields","reason":"empty"}`
- **Вывод ошибки:**
  ```text
  Error: Expected Ok, got Err: {"field":"systemFields","reason":"empty"}
   ❯ assertSuccess packages/core/tests/entity-type-registry.test.ts:13:11
   ❯ packages/core/tests/entity-type-registry.test.ts:540:22
  ```

---

## Анализ расхождения и эскалация ревьюеру

1. **Позиция кодера (`agy-codex`):**
   - Требование 3 постановки FND-CORE-59 прямо гласит:
     > *«Не переписывать готовое. Собрать из rows список определений и передать его в buildEntitySchema вместе с entity и systemFields. Порядок, заморозку и затенение системных полей делает он — дублировать его правила запрещено. Если buildEntitySchema вернул отказ, вернуть его отказ как есть, ничего не подменяя.»*
   - `buildEntitySchema` (базовый контракт ядра FND-CORE-1) при пустом массиве системных полей (`systemFields.length === 0`) возвращает отказ `{ field: 'systemFields', reason: 'empty' }`.
   - Границы задачи FND-CORE-59 запрещают модифицировать `packages/core/src/entity-schema.ts`.
   - Подгонять реализацию под тесты кодеру запрещено регламентом `agents/PAIRED-TESTING.md` и п. 8 PAIR-LOOP.

2. **Позиция тестировщика (`agy-test`):**
   - Тесты писались по тексту задания без взгляда в реализацию и предполагали, что сущность может быть создана без системных полей.
   - Согласно регламенту `agents/PAIRED-TESTING.md`:
     > *«Тестировщику — подгонять ожидания под наблюдаемое поведение запрещено. Тест пишется от того, что должно быть по заданию. Если реализация делает иначе — это находка, а не повод переписать ожидание.»*
     > *«Расхождение решает ревьюер. Если тест падает, вопрос не "кто прав", а "что говорит задание". Ошибка может быть в реализации, а может — в тесте.»*
   - Согласно п. 3 инструкции: *«Ожидания под наблюдаемое поведение НЕ подгоняй: расходится с заданием — это находка, а не повод переписать тест.»*

3. **Решение:**
   - Так как гейт `npm test` содержит 2 непройденных теста, задача **не может** быть перенесена в `done/` (согласно правилу: *«⚠️ "Зелёное" = ты РЕАЛЬНО прогнал npm test и там 0 фейлов... это НЕ зелёное: переноси в rework, НИКОГДА не в done»*).
   - Задача и отчёт переносятся в `agents/pair/rework/` для вынесения вердикта ревьюером (Claude):
     - Либо ревьюер подтверждает, что сущность без системных полей недопустима по контракту ядра, и разрешает тестировщику обновить указанные 2 теста на ожидание `{"field":"systemFields","reason":"empty"}`;
     - Либо постановщик/ревьюер формулирует иное требование для контракта ядра.
