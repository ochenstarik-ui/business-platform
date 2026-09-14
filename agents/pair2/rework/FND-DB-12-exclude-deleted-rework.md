# Разбор доработки (rework): FND-DB-12 — мягко удалённые строки всё ещё видны

- **Задача:** `FND-DB-12` (`мягко удалённые строки всё ещё видны`)
- **Полоса:** `pair2`
- **Ветка:** `pair2/exclude-deleted`
- **Дата проверки:** 2026-09-14
- **Проверяющий:** `agy2-test` (тестировщик пары)

## Результаты гейта

- `npm run lint`: **ПРОЙДЕН** (0 ошибок, 0 предупреждений)
- `npm run typecheck`: **ПРОЙДЕН** (0 ошибок)
- `npm run build`: **ПРОЙДЕН** (все 15 пакетов собраны успешно через Turbo)
- `npm test`: **НЕ ПРОЙДЕН** (1 failed | 151 passed | 1 skipped, 4928 passed / 1 failed)

---

## Непройденные тесты

### 1. `packages/db/tests/scoped-select.test.ts > FND-DB-9 & FND-DB-12 — buildScopedSelectQuery: tenant-scoped select with soft-delete filtering > Requirement 8: Inherited rules from select-query > whereEquals validation > rejects whereEquals column not in allowedColumns`

- **Чего ждал:**
  Согласно существующему контракту функции `buildScopedSelectQuery` и требованию 7 задания FND-DB-12:
  > «7. Остальное поведение обеих функций **не меняется**: экранирование, сортировка, постраничность, порядок параметров `whereEquals`.»

  Тест проверяет валидацию колонок `whereEquals` на принадлежность к `allowedColumns`:
  ```ts
  assertValidationError(
    untypedBuild({
      table: 'users',
      columns: ['id'],
      allowedColumns: ['id', 'tenant_id', 'deleted_at'],
      tenantColumn: 'tenant_id',
      deletedAtColumn: 'deleted_at',
      whereEquals: ['disallowed_col'],
    }),
    {
      reason: 'field_not_allowed',
    },
  );
  ```
  - **Ожидалось:** `reason: 'field_not_allowed'`.

- **Что получил:**
  - **Получено:** `reason: 'column_not_allowed'`:
  ```
  AssertionError: expected 'column_not_allowed' to be 'field_not_allowed' // Object.is equality

  Expected: "field_not_allowed"
  Received: "column_not_allowed"

   ❯ assertValidationError packages/db/tests/scoped-select.test.ts:59:22
   ❯ packages/db/tests/scoped-select.test.ts:1014:9
  ```

- **Причина и контекст:**
  1. В задании FND-DB-12 требование 2 гласит:
     > «2. `deletedAtColumn` отсутствует, не строка, пустая или с пробелами по краям → `{field:'deletedAtColumn', reason:'required'}`. Не входит в `allowedColumns` → `column_not_allowed`. Те же коды, что у `tenantColumn`.»
     Код ошибки `column_not_allowed` явно специфицирован только для колонок `tenantColumn` и `deletedAtColumn`.
  2. Для условий `whereEquals` колонка проверяется базовым построителем (`buildWhereEquals` / `buildSelectQuery`), который при обнаружении недопустимой колонки возвращает `{ field: 'whereEquals', reason: 'field_not_allowed' }` (как и для `columns: ['secret']` возвращается `field_not_allowed`).
  3. В текущей реализации `scoped-select.ts` проверка `whereEquals` была переписана с возвратом ошибки `{ field: 'whereEquals', reason: 'column_not_allowed' }` вместо сохранения прежнего контракта `field_not_allowed`.
  4. По правилам `PAIRED-TESTING.md` тестировщик не подгоняет ожидания тестов под изменившееся поведение.
  5. Кодеру необходимо в `packages/db/src/scoped-select.ts` при проверке колонок `whereEquals` на принадлежность к `allowedColumns` возвращать `reason: 'field_not_allowed'` (либо делегировать построение через `buildWhereEquals`, который формирует именно эту ошибку).
