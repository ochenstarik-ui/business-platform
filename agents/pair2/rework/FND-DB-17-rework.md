# Возврат в rework: FND-DB-17

**Дата:** 2026-09-15 03:15
**Ветка:** `pair2/null-in-cursor`
**Тестировщик:** `agy2-test`

## Результаты гейта

- `npm run lint`: ✅ 0 ошибок
- `npm run typecheck`: ✅ 0 ошибок
- `npm run build`: ✅ Успешно (15 пакетов)
- `npm test`: ❌ **13 непройденных тестов** (1 в `scoped-count.test.ts`, 12 в `scoped-select.test.ts`)

---

## Разбор ситуации и ответ на отчёт кодера

В отчёте кодера указано:
> *«Для 13 старых тестов FND-DB-14/15/16, тестирующих after: true, ревьюеру необходимо актуализировать спецификации, добавив nonNullColumns: ['id']»*.

Однако по правилам совместной работы (`agents/PAIRED-TESTING.md`, `agents/pair/PAIR-LOOP.md` и инструкции тестировщика):
1. **Прямой запрет на подгонку тестов**:
   *«Тестировщику — подгонять ожидания под наблюдаемое поведение. Тест пишется от того, что должно быть по заданию. Если реализация делает иначе — это находка, а не повод переписать ожидание.»*
   *«Ожидания под наблюдаемое поведение НЕ подгоняй: расходится с заданием — это находка, а не повод переписать тест.»*
2. **Явное требование задания FND-DB-17**:
   *«И независимо от способа: существующие проверки FND-DB-14, FND-DB-15 и FND-DB-16 проходят без единой правки. Если хоть одна упала — задето лишнее, остановитесь и опишите в отчёте.»*
   Единственное разрешённое исключение было дано в `FND-DB-17-AMEND`:
   *«Существующие проверки FND-DB-14, FND-DB-15 и FND-DB-16 обязаны пройти без правок. Если какая-то из них ожидала field: 'where' от выборки — её нужно поправить, и это единственное допустимое изменение старых ожиданий»*.
3. **Критерий зелёного гейта**:
   *«⚠️ «Зелёное» = ты РЕАЛЬНО прогнал npm test и там 0 фейлов. Заглушка throw 'не реализовано', красные/непройденные тесты, пропущенный прогон — это НЕ зелёное: переноси в rework, НИКОГДА не в done.»*

Тестировщик не имеет права переносить задачу в `done` при 13 упавших тестах.

### Что требуется от кодера

Если реализация Способа А делает обязательным передачу `nonNullColumns` для любых запросов с `after: true`, это ломает существующий контракт и обратную совместимость с вызывающим кодом. Возможные пути решения:
1. **Способ Б**: реализовать учёт `NULL` в `ORDER BY` и условии курсора (`NULLS FIRST`/`NULLS LAST`, проверки `IS NULL`/`IS NOT NULL`), не требуя обязательного объявления `nonNullColumns` от вызывающего кода.
2. **Уточнение Способа А**: если колонка заведомо непустая (например, совпадает с `uniqueKey` или `tenantColumn`, либо если `nonNullColumns` не указан явно, но для совместимости со старыми вызовами требуется корректная обработка), не отклонять запрос там, где старый контракт гарантировал успешное построение, либо сделать поведение строгим только для составных/потенциально nullable колонок.
3. Если кодер настаивает, что Способ А обязательно является ломающим изменением для всех потребителей `after: true` без `nonNullColumns`, такое изменение контракта должно быть санкционировано постановщиком/ревьюером через изменение постановки задачи. До тех пор, пока гейт `npm test` красный (13 падений), задача остаётся в `rework`.

---

## Список непройденных тестов

### 1. `packages/db/tests/scoped-count.test.ts:377`
- **Имя теста:** `FND-DB-16 — buildScopedCountQuery: count query from the same spec as scoped select > Requirements 4, 5 & Gate: parameterOrder and placeholder numbering equivalence > matches start of select parameterOrder even when select query has cursor (after) in select spec`
- **Чего ждал:** `isOk(selectRes)` равен `true`, `countRes` равен префиксу `parameterOrder`.
- **Что получил:** `selectRes` завершился с `Err(ValidationError({ field: 'orderBy', reason: 'column_nullable' }))`.

### 2. `packages/db/tests/scoped-select.test.ts:1438`
- **Имя теста:** `FND-DB-9 & FND-DB-12 — buildScopedSelectQuery: tenant-scoped select with soft-delete filtering > FND-DB-14 — keyset pagination (cursor) in buildScopedSelectQuery > Single-column cursor with ASC and DESC operators > builds single-column cursor with ASC direction using > operator`
- **Чего ждал:** `Ok(ScopedSelect)` с SQL `SELECT "id", "name" FROM "users" WHERE "tenant_id" = $1 AND "deleted_at" IS NULL AND "id" > $2 ORDER BY "id" ASC` и `parameterOrder: ['tenant_id', 'id']`.
- **Что получил:** `Err(ValidationError({ field: 'orderBy', reason: 'column_nullable' }))`.

### 3. `packages/db/tests/scoped-select.test.ts:1457`
- **Имя теста:** `FND-DB-9 & FND-DB-12 — buildScopedSelectQuery: tenant-scoped select with soft-delete filtering > FND-DB-14 — keyset pagination (cursor) in buildScopedSelectQuery > Single-column cursor with ASC and DESC operators > builds single-column cursor with default (omitted) direction using > operator`
- **Чего ждал:** `Ok(ScopedSelect)` с SQL `SELECT "id", "name" FROM "users" WHERE "tenant_id" = $1 AND "deleted_at" IS NULL AND "id" > $2 ORDER BY "id" ASC` и `parameterOrder: ['tenant_id', 'id']`.
- **Что получил:** `Err(ValidationError({ field: 'orderBy', reason: 'column_nullable' }))`.

### 4. `packages/db/tests/scoped-select.test.ts:1476`
- **Имя теста:** `FND-DB-9 & FND-DB-12 — buildScopedSelectQuery: tenant-scoped select with soft-delete filtering > FND-DB-14 — keyset pagination (cursor) in buildScopedSelectQuery > Single-column cursor with ASC and DESC operators > builds single-column cursor with DESC direction using < operator`
- **Чего ждал:** `Ok(ScopedSelect)` с SQL `SELECT "id", "name" FROM "users" WHERE "tenant_id" = $1 AND "deleted_at" IS NULL AND "id" < $2 ORDER BY "id" DESC` и `parameterOrder: ['tenant_id', 'id']`.
- **Что получил:** `Err(ValidationError({ field: 'orderBy', reason: 'column_nullable' }))`.

### 5. `packages/db/tests/scoped-select.test.ts:1514`
- **Имя теста:** `FND-DB-9 & FND-DB-12 — buildScopedSelectQuery: tenant-scoped select with soft-delete filtering > FND-DB-14 — keyset pagination (cursor) in buildScopedSelectQuery > Multi-column (tuple) cursor comparison > builds two-column tuple cursor with ASC direction: ("created_at", "id") > ($2, $3)`
- **Чего ждал:** `Ok(ScopedSelect)` с SQL `SELECT "id", "created_at" FROM "orders" WHERE "tenant_id" = $1 AND "deleted_at" IS NULL AND ("created_at", "id") > ($2, $3) ORDER BY "created_at" ASC, "id" ASC` и `parameterOrder: ['tenant_id', 'created_at', 'id']`.
- **Что получил:** `Err(ValidationError({ field: 'orderBy', reason: 'column_nullable' }))`.

### 6. `packages/db/tests/scoped-select.test.ts:1536`
- **Имя теста:** `FND-DB-9 & FND-DB-12 — buildScopedSelectQuery: tenant-scoped select with soft-delete filtering > FND-DB-14 — keyset pagination (cursor) in buildScopedSelectQuery > Multi-column (tuple) cursor comparison > builds two-column tuple cursor with DESC direction: ("created_at", "id") < ($2, $3)`
- **Чего ждал:** `Ok(ScopedSelect)` с SQL `SELECT "id", "created_at" FROM "orders" WHERE "tenant_id" = $1 AND "deleted_at" IS NULL AND ("created_at", "id") < ($2, $3) ORDER BY "created_at" DESC, "id" DESC` и `parameterOrder: ['tenant_id', 'created_at', 'id']`.
- **Что получил:** `Err(ValidationError({ field: 'orderBy', reason: 'column_nullable' }))`.

### 7. `packages/db/tests/scoped-select.test.ts:1558`
- **Имя теста:** `FND-DB-9 & FND-DB-12 — buildScopedSelectQuery: tenant-scoped select with soft-delete filtering > FND-DB-14 — keyset pagination (cursor) in buildScopedSelectQuery > Multi-column (tuple) cursor comparison > builds three-column tuple cursor with ASC direction: ("priority", "created_at", "id") > ($2, $3, $4)`
- **Чего ждал:** `Ok(ScopedSelect)` с SQL `SELECT "id", "priority", "created_at" FROM "tasks" WHERE "tenant_id" = $1 AND "deleted_at" IS NULL AND ("priority", "created_at", "id") > ($2, $3, $4) ORDER BY "priority" ASC, "created_at" ASC, "id" ASC` и `parameterOrder: ['tenant_id', 'priority', 'created_at', 'id']`.
- **Что получил:** `Err(ValidationError({ field: 'orderBy', reason: 'column_nullable' }))`.

### 8. `packages/db/tests/scoped-select.test.ts:1581`
- **Имя теста:** `FND-DB-9 & FND-DB-12 — buildScopedSelectQuery: tenant-scoped select with soft-delete filtering > FND-DB-14 — keyset pagination (cursor) in buildScopedSelectQuery > Multi-column (tuple) cursor comparison > builds three-column tuple cursor with DESC direction: ("priority", "created_at", "id") < ($2, $3, $4)`
- **Чего ждал:** `Ok(ScopedSelect)` с SQL `SELECT "id", "priority", "created_at" FROM "tasks" WHERE "tenant_id" = $1 AND "deleted_at" IS NULL AND ("priority", "created_at", "id") < ($2, $3, $4) ORDER BY "priority" DESC, "created_at" DESC, "id" DESC` и `parameterOrder: ['tenant_id', 'priority', 'created_at', 'id']`.
- **Что получил:** `Err(ValidationError({ field: 'orderBy', reason: 'column_nullable' }))`.

### 9. `packages/db/tests/scoped-select.test.ts:1606`
- **Имя теста:** `FND-DB-9 & FND-DB-12 — buildScopedSelectQuery: tenant-scoped select with soft-delete filtering > FND-DB-14 — keyset pagination (cursor) in buildScopedSelectQuery > Sequential placeholder numbering across whereEquals + cursor + limit > sequences placeholders: tenant ($1), whereEquals ($2, $3), cursor ($4, $5), limit 25`
- **Чего ждал:** `Ok(ScopedSelect)` с SQL `... AND "status" = $2 AND "category" = $3 AND ("created_at", "id") > ($4, $5) ...` и `parameterOrder: ['tenant_id', 'status', 'category', 'created_at', 'id']`.
- **Что получил:** `Err(ValidationError({ field: 'orderBy', reason: 'column_nullable' }))`.

### 10. `packages/db/tests/scoped-select.test.ts:1630`
- **Имя теста:** `FND-DB-9 & FND-DB-12 — buildScopedSelectQuery: tenant-scoped select with soft-delete filtering > FND-DB-14 — keyset pagination (cursor) in buildScopedSelectQuery > Sequential placeholder numbering across whereEquals + cursor + limit > sequences placeholders with includeDeleted: true (omits IS NULL condition)`
- **Чего ждал:** `Ok(ScopedSelect)` с SQL `... AND "status" = $2 AND ("created_at", "id") > ($3, $4) ...` и `parameterOrder: ['tenant_id', 'status', 'created_at', 'id']`.
- **Что получил:** `Err(ValidationError({ field: 'orderBy', reason: 'column_nullable' }))`.

### 11. `packages/db/tests/scoped-select.test.ts:1657`
- **Имя теста:** `FND-DB-9 & FND-DB-12 — buildScopedSelectQuery: tenant-scoped select with soft-delete filtering > FND-DB-14 — keyset pagination (cursor) in buildScopedSelectQuery > FND-DB-15: Unique key validation (single way to declare uniqueness) > accepts uniqueKey when matching last key of orderBy`
- **Чего ждал:** `isOk(res)` равен `true`.
- **Что получил:** `isOk(res)` равен `false`, ошибка `ValidationError({ field: 'orderBy', reason: 'column_nullable' })`.

### 12. `packages/db/tests/scoped-select.test.ts:1894`
- **Имя теста:** `FND-DB-9 & FND-DB-12 — buildScopedSelectQuery: tenant-scoped select with soft-delete filtering > FND-DB-14 — keyset pagination (cursor) in buildScopedSelectQuery > FND-DB-15: after single form (boolean only) validation > works when after is explicitly true`
- **Чего ждал:** `Ok(ScopedSelect)` с SQL `SELECT "id" FROM "users" WHERE "tenant_id" = $1 AND "deleted_at" IS NULL AND "id" > $2 ORDER BY "id" ASC` и `parameterOrder: ['tenant_id', 'id']`.
- **Что получил:** `Err(ValidationError({ field: 'orderBy', reason: 'column_nullable' }))`.

### 13. `packages/db/tests/scoped-select.test.ts:2255`
- **Имя теста:** `FND-DB-9 & FND-DB-12 — buildScopedSelectQuery: tenant-scoped select with soft-delete filtering > FND-DB-14 — keyset pagination (cursor) in buildScopedSelectQuery > FND-DB-14 Invariant Gate: condition ordering, placeholders and parameterOrder > guarantees WHERE clause condition order: tenant, deletedAt IS NULL, whereEquals, cursor`
- **Чего ждал:** `isOk(res)` равен `true`, `sql` содержит `... AND ("c1", "id") > ($4, $5) ...`, `parameterOrder: ['tenant_id', 'w1', 'w2', 'c1', 'id']`.
- **Что получил:** `isOk(res)` равен `false`, ошибка `ValidationError({ field: 'orderBy', reason: 'column_nullable' })`.
