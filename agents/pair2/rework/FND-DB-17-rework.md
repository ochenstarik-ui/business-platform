# Отчёт о непройденных тестах (rework): FND-DB-17

**Дата:** 2026-09-15  
**Полоса:** `pair2`  
**Тестировщик:** `agy2-test`  
**Ветка:** `pair2/null-in-cursor`  
**Гейт:** `npm run lint` (зелёный), `npm run typecheck` (зелёный), `npm test` (НЕ ПРОЙДЕН: 13 тестов упали), `npm run build` (зелёный).

---

## Суть проблемы и расхождение с заданием

В спецификации `FND-DB-17-null-in-cursor.md` явно зафиксировано нормативное требование:
> **«И независимо от способа:  
> - существующие проверки FND-DB-14, FND-DB-15 и FND-DB-16 проходят без единой правки.  
> Если хоть одна упала — задето лишнее, остановитесь и опишите в отчёте.»**

Кодер выбрал **Способ А** и реализовал его в `packages/db/src/scoped-select.ts` следующим образом:
```ts
const nonNullSet = new Set(Array.isArray(nonNullColumns) ? nonNullColumns : []);
for (const col of cursorColumns) {
  if (!nonNullSet.has(col)) {
    return err(new ValidationError({ field: 'orderBy', reason: 'column_nullable' }));
  }
}
```
При отсутствии `nonNullColumns` в объекте спецификации любой вызов курсора (`after: true`) немедленно завершается отказом `{ field: 'orderBy', reason: 'column_nullable' }`.

В отчёте кодера указано:
> *«Старые позитивные тесты FND-DB-14/15, вызывавшие `after: true` без `nonNullColumns`, ожидаемо получают этот отказ до обновления их описаний тестером под новый контракт.»*

В соответствии с правилами `agents/PAIRED-TESTING.md`:
> *«Тестировщику — подгонять ожидания под наблюдаемое поведение запрещено. Тест пишется от того, что должно быть по заданию. Если реализация делает иначе — это находка, а не повод переписать ожидание.»*

Поскольку требование задания прямо запрещает ломать существующие тесты FND-DB-14/15/16 («проходят без единой правки»), тесты не подгоняются под данную реализацию. Реализация требует доработки в `packages/db/src/**` (например, выбор Способа Б, либо иное согласованное решение, не ломающее обратную совместимость существующих тестов).

---

## Список непройденных тестов (13 тестов)

### 1. `packages/db/tests/scoped-count.test.ts:377`
- **Имя теста:** `FND-DB-16 — buildScopedCountQuery: count query from the same spec as scoped select > Requirements 4, 5 & Gate: parameterOrder and placeholder numbering equivalence > matches start of select parameterOrder even when select query has cursor (after) in select spec`
- **Чего ждал:** `isOk(selectRes)` равен `true` (успешное построение `ScopedSelect` со срезом параметров `['tenant_id', 'w1']`).
- **Что получил:** `isOk(selectRes)` равен `false`, ошибка `ValidationError({ field: 'orderBy', reason: 'column_nullable' })`.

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
- **Чего ждал:** `Ok(ScopedSelect)` с SQL `... AND ("created_at", "id") > ($2, $3) ORDER BY "created_at" ASC, "id" ASC` и `parameterOrder: ['tenant_id', 'created_at', 'id']`.
- **Что получил:** `Err(ValidationError({ field: 'orderBy', reason: 'column_nullable' }))`.

### 6. `packages/db/tests/scoped-select.test.ts:1536`
- **Имя теста:** `FND-DB-9 & FND-DB-12 — buildScopedSelectQuery: tenant-scoped select with soft-delete filtering > FND-DB-14 — keyset pagination (cursor) in buildScopedSelectQuery > Multi-column (tuple) cursor comparison > builds two-column tuple cursor with DESC direction: ("created_at", "id") < ($2, $3)`
- **Чего ждал:** `Ok(ScopedSelect)` с SQL `... AND ("created_at", "id") < ($2, $3) ORDER BY "created_at" DESC, "id" DESC` и `parameterOrder: ['tenant_id', 'created_at', 'id']`.
- **Что получил:** `Err(ValidationError({ field: 'orderBy', reason: 'column_nullable' }))`.

### 7. `packages/db/tests/scoped-select.test.ts:1558`
- **Имя теста:** `FND-DB-9 & FND-DB-12 — buildScopedSelectQuery: tenant-scoped select with soft-delete filtering > FND-DB-14 — keyset pagination (cursor) in buildScopedSelectQuery > Multi-column (tuple) cursor comparison > builds three-column tuple cursor with ASC direction: ("priority", "created_at", "id") > ($2, $3, $4)`
- **Чего ждал:** `Ok(ScopedSelect)` с SQL `... AND ("priority", "created_at", "id") > ($2, $3, $4) ORDER BY "priority" ASC, "created_at" ASC, "id" ASC` и `parameterOrder: ['tenant_id', 'priority', 'created_at', 'id']`.
- **Что получил:** `Err(ValidationError({ field: 'orderBy', reason: 'column_nullable' }))`.

### 8. `packages/db/tests/scoped-select.test.ts:1581`
- **Имя теста:** `FND-DB-9 & FND-DB-12 — buildScopedSelectQuery: tenant-scoped select with soft-delete filtering > FND-DB-14 — keyset pagination (cursor) in buildScopedSelectQuery > Multi-column (tuple) cursor comparison > builds three-column tuple cursor with DESC direction: ("priority", "created_at", "id") < ($2, $3, $4)`
- **Чего ждал:** `Ok(ScopedSelect)` с SQL `... AND ("priority", "created_at", "id") < ($2, $3, $4) ORDER BY "priority" DESC, "created_at" DESC, "id" DESC` и `parameterOrder: ['tenant_id', 'priority', 'created_at', 'id']`.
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

---

## Примечание по FND-DB-17-AMEND

Тест на `whereEquals` вне белого списка (`Requirement 8: Inherited rules from select-query > whereEquals validation > rejects whereEquals column not in allowedColumns`) актуализирован тестировщиком под единую форму `{ field: 'whereEquals', reason: 'column_not_allowed' }` в соответствии с разделом «Тесты» `FND-DB-17-AMEND-where-error-shape.md`. По этой части расхождений нет.
