# Post-merge audit — grok — 3f66db20

- **Аналитик:** grok
- **Диапазон:** `a87de04e5bb93635e2105551673ff3eb7fad34cd..3f66db207471028094a1b801e8e5b97f2c3680fd`
- **Короткий SHA:** `3f66db20`
- **Merge tip:** `3f66db20` — Merge PR #698 FND-API-75 (заведение вида сущности: справочники из кабинета)
- **Объём diff:** 5 files, +1107/−3 (`apps/api/src/entity-types.ts`, `server.ts`, `index.ts`; `apps/api/tests/entity-types-create.test.ts`; перенос `agents/pair3/.../FND-API-75-REVIEW-FINDING.md`)
- **Дата:** 2026-09-19 (Asia/Novosibirsk / UTC+7)
- **Инструменты:** ручной разбор `git diff $FROM..$TO` в worktree `/home/box/krona/wt-grok-analyst`; чтение `EntityTypesService.create`, POST `/entity-types` в `server.ts`, `buildEntityTypeInsert`, `requireTenantOwner` / `isTenantOwner`, миграция `202609170010_entity_engine.up.sql` (VARCHAR/UNIQUE/RLS), `entity-types-create.test.ts`, сверка с `requiredText(..., 255)` в companies/contacts/orders; пути `api/openapi.yaml`. Vitest/Semgrep в этом тике не гонялись.

До собственных выводов audit-отчёты других аналитиков (`agents/agy-analitiks`, `agents/codex*`) не читались.

## Находки

### 1. Низкая — `name` по-прежнему без потолка VARCHAR(255); длинное имя даёт 500 вместо 400

**Суть:** DDL: `entity_types.name VARCHAR(255) NOT NULL`. HTTP и `EntityTypesService.create` проверяют тип и `trim().length > 0`, trim перед INSERT делают (закрыли хвостовые пробелы из FND-DB-32 на API-пути), но **длину ≤ 255 не проверяют**. Соседние CRUD (`companies` / `contacts` / `orders`) режут через `requiredText(..., 255)`. `buildEntityTypeInsert` (вне этого diff, FND-DB-32) тоже без потолка. Имя длиннее 255 проходит валидацию слоя API → ошибка драйвера/PG на execute → не `invalid_name` 400, а необработанный 500 (generic Error path).
**Место:** `apps/api/src/entity-types.ts` ~250–257 (`rawName` / `name = rawName.trim()` без `length`); `apps/api/src/server.ts` ~1592–1595 (зеркало без потолка); эталон DDL `apps/api/migrations/202609170010_entity_engine.up.sql` ~7; контраст `apps/api/src/companies.ts` `requiredText(..., 255)`.
**Сценарий отказа:** владелец POST `{ slug: "products", name: "x".repeat(300) }` → 500 вместо `{ error: { reason: "invalid_name" } }` / ValidationError; кабинет «Справочники» показывает общую ошибку.
**Уверенность:** подтверждено (код create/server + DDL + отсутствие assert длины в тестах раздела 4)
**Severity:** низкая

### 2. Низкая — любой PostgreSQL `23505` на create мапится в `slug_taken`

**Суть:** В `create` catch уникальности и в HTTP catch POST любой `error.code === '23505'` (хелпер `isUniqueViolation`) превращается в `SlugTakenError` / ответ `{ error: { reason: "slug_taken" } }`. У таблицы два UNIQUE: `(tenant_id, slug)` и `(tenant_id, id)`. Коллизия по `id` (сгенерированный ULID / подставленный `createId` в тестах/ошибка генератора) тоже получит текст «slug занят», хотя slug свободен. Основной путь slug-дубля покрыт корректно.
**Место:** `apps/api/src/entity-types.ts` `isUniqueViolation` ~48–53, catch в `create` ~276–280; `apps/api/src/server.ts` ~1605–1612 (`isUniqueViolation(error)` в OR с `SlugTakenError`).
**Сценарий отказа:** крайне редкий повтор `id` при INSERT → клиент/UI показывает «slug занят», повтор с другим slug снова 409, пока id не сменится; диагностика уходит в сторону.
**Уверенность:** подтверждено как класс ошибки (код не смотрит constraint/detail; вероятность PK-коллизии ULID пренебрежимо мала)
**Severity:** низкая

## Проверенные области — чисто / закрыто

### Деньги / bigint

- В diff нет денежной арифметики, `parseFloat` / `toFixed` / `Number` на money-путях. Только заведение метаданных вида сущности.

### Изоляция арендаторов / RLS / SQL / секреты

- `tenant_id` берётся только из `getRequestContext()` / `authenticated.context`; тело `tenant_id` / `tenantId` игнорируется (тесты раздела 7).
- INSERT через `buildEntityTypeInsert` → `buildScopedInsertQuery` с `tenantColumn: 'tenant_id'`; значения параметризованы; slug = тот же regex, что CHECK в DDL.
- Сделка: BEGIN → `set_config('app.tenant_id', …)` → INSERT → COMMIT; при 23505 — ROLLBACK (тесты 5/8). Таблица с ENABLE+FORCE RLS + `tenant_isolation` (миграция, контекст).
- Право писать: только `requireTenantOwner` (роль/permission owner); участник с `records:write` и гость — 404 `NotFoundError` до разбора тела; без жетона — 401. Двойной вызов owner-check (HTTP + service) — defense in depth.
- `is_system` с клиента не принимается: в INSERT всегда `isSystem: false` (тесты раздела 2). Ответ тоже фиксирует `is_system: false` (осознанно по договору/тестам).
- Секретов в diff нет. Дублирующий re-export `isTenantOwner`/`requireTenantOwner` из `index.ts` устранён (модуль — единый источник).

### XSS / отражение

- Ответ JSON (`sendJson`); нет HTML-шаблонов / `dangerouslySetInnerHTML`. Имя/slug уходят как JSON-строки — отражённый XSS на этом слое не появляется.

### Локали / TZ хоста

- UI/i18n в diff нет. Даты ответа через `Date.toISOString()` / `String(...)` — без `toLocale*` / зависимости от TZ хоста.

### Регрессии и вакуум

- В `entity-types-create.test.ts` нет `skip` / `skipIf` / `it.fails` / `todo` / `xit` / `.only`.
- Пустой RETURNING (0 rows) → явная ошибка и откат, не 201 с выдуманной записью (раздел 8) — анти-вакуум по FND-API-75-REVIEW.
- Негативы slug/name/409/owner/tenant/Content-Type/503 покрыты с assert точного `reason` и «база не трогается».
- OpenAPI (`api/openapi.yaml`) по-прежнему pilot1 без `/entity-types` (как и GET list до этого merge) — системный пробел контракта entity engine, не уникальный регресс только POST; в находки не выносил.

## Передача ревьюеру (handoff)

| Поле | Значение |
|------|----------|
| Ветка отчёта | `grok/audit-3f66db20` (только этот md; **без PR**) |
| Путь отчёта | `agents/grok/done/audit-3f66db20.md` |
| Код приложения | **не менялся** этим аудитом |
| Рекомендуемые follow-up | (1) В HTTP + `create` (и желательно в `buildEntityTypeInsert`): отказ при `name.trim().length > 255` тем же `invalid_name` / отдельным `too_long`, по образцу `requiredText(..., 255)`. (2) В `isUniqueViolation` / catch: различать constraint slug vs id (по `constraint`/`detail`) либо не мапить «чужой» 23505 в `slug_taken`. |
| Prior в том же контуре | audit-4197cfa6 (FND-DB-32 name без trim/255) — trim на API-пути FND-API-75 закрыт; потолок 255 остаётся и теперь бьёт в живой POST |

## Итог

| Severity    | Подтверждено | Подозрение |
|-------------|-------------:|-----------:|
| критическая | 0            | 0          |
| высокая     | 0            | 0          |
| средняя     | 0            | 0          |
| низкая      | 2            | 0          |
