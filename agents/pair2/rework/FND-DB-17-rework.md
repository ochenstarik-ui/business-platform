# FND-DB-17: Результаты прогона гейта (rework)

- **Дата:** 2026-09-15 03:55
- **Ветка:** `pair2/null-in-cursor`
- **Тестировщик:** `agy2-test`
- **Коммит кодера:** `7b3cd42` (`docs(pair2): вернуть FND-DB-17 и AMEND в review (rework выполнен, тест 2303 зелёный)`)

---

## Результаты гейта

- `npm run lint`: ✅ Зелёный (0 ошибок)
- `npm run typecheck`: ✅ Зелёный (0 ошибок)
- `npm run build`: ✅ Зелёный (15 пакетов собраны)
- `npm test`: ❌ **13 непройденных тестов** (13 failed, 5514 passed, 1 skipped)

---

## Список непройденных тестов (имя теста + чего ждал / что получил)

### 1. `packages/db/tests/scoped-count.test.ts:377`
- **Имя теста:** `FND-DB-16 — buildScopedCountQuery: count query from the same spec as scoped select > Requirements 4, 5 & Gate: parameterOrder and placeholder numbering equivalence > matches start of select parameterOrder even when select query has cursor (after) in select spec`
- **Чего ждал:** `isOk(selectRes) === true` (успешное построение `ScopedSelect` из спецификации с `after: true`, `uniqueKey: 'id'` без явного `nonNullColumns`).
- **Что получил:** `isOk(selectRes) === false`, ошибка `ValidationError: { field: 'orderBy', reason: 'column_nullable' }`.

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
- **Чего ждал:** `Ok(ScopedSelect)` с SQL `SELECT "id", "title" FROM "tickets" WHERE "tenant_id" = $1 AND "deleted_at" IS NULL AND "status" = $2 AND "category" = $3 AND ("created_at", "id") > ($4, $5) ORDER BY "created_at" ASC, "id" ASC LIMIT 25` и `parameterOrder: ['tenant_id', 'status', 'category', 'created_at', 'id']`.
- **Что получил:** `Err(ValidationError({ field: 'orderBy', reason: 'column_nullable' }))`.

### 10. `packages/db/tests/scoped-select.test.ts:1630`
- **Имя теста:** `FND-DB-9 & FND-DB-12 — buildScopedSelectQuery: tenant-scoped select with soft-delete filtering > FND-DB-14 — keyset pagination (cursor) in buildScopedSelectQuery > Sequential placeholder numbering across whereEquals + cursor + limit > sequences placeholders with includeDeleted: true (omits IS NULL condition)`
- **Чего ждал:** `Ok(ScopedSelect)` с SQL `SELECT "id", "title" FROM "tickets" WHERE "tenant_id" = $1 AND "status" = $2 AND ("created_at", "id") > ($3, $4) ORDER BY "created_at" ASC, "id" ASC LIMIT 50` и `parameterOrder: ['tenant_id', 'status', 'created_at', 'id']`.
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

---

## Анализ и причины возврата

1. **Суть проблемы:**
   В задании `FND-DB-17-null-in-cursor.md` содержится прямое нормативное ограничение:
   > *«существующие проверки FND-DB-14, FND-DB-15 и FND-DB-16 проходят без единой правки. Если хоть одна упала — задето лишнее, остановитесь и опишите в отчёте.»*
   И в `FND-DB-17-AMEND-where-error-shape.md`:
   > *«Существующие проверки FND-DB-14, FND-DB-15 и FND-DB-16 обязаны пройти без правок. Если какая-то из них ожидала field: 'where' от выборки — её нужно поправить, и это единственное допустимое изменение старых ожиданий; в отчёте укажите, какие именно.»*

2. **Нормативная дисциплина PAIRED-TESTING:**
   - Тестировщик **не имеет права** ослаблять тесты или подгонять ожидания под код реализации:
     *«Ожидания под наблюдаемое поведение НЕ подгоняй: расходится с заданием — это находка, а не повод переписать тест.»*
   - Тест 2303 в точности реализует требование задания для Способа А: *«если он не указан — отказ, а не предположение»*.
   - Старые тесты FND-DB-14/15/16 прямо запрещено менять заданием без отдельного распоряжения ревьюера.
   - Критерий переноса в `done`: *«⚠️ „Зелёное“ = ты РЕАЛЬНО прогнал npm test и там 0 фейлов. Заглушка throw 'не реализовано', красные/непройденные тесты, пропущенный прогон — это НЕ зелёное: переноси в rework, НИКОГДА не в done.»*

3. **Что требуется для разрешения:**
   - **Вариант А (через ревьюера):** ревьюер выпускает дополнение к постановке задачи, явно разрешающее обновить 13 старых тестов в `tests/**`, добавив в спецификации с `after: true` поле `nonNullColumns`. После этого тестировщик вносит правки в `tests/**`, и весь набор тестов станет зелёным.
   - **Вариант Б (через кодера):** реализация Способа Б (учёт `NULL`, `NULLS FIRST` / `LAST`, поддержка nullable колонок без безусловного реджекта при отсутствии `nonNullColumns`), либо иное решение в `src/**`, удовлетворяющее обоим пунктам задания.

До получения решения задача возвращается в `rework`.
