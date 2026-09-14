# Post-merge audit — grok — 1363b4ec

- **Аналитик:** grok
- **Диапазон:** `d8c9ba42761c06be6d2cb275e931954f1b1442cf..1363b4ecde08e5023e790ab07635d3494f37a0c3`
- **Короткий SHA:** `1363b4ec`
- **Merge tip:** 1363b4e — Merge PR #267 chore(audit) архив; code-surface merges — `9066e83` feat(db) buildUpsertQuery FND-DB-5 (#265), `49f2acf` feat(contracts) buildLoadPlan FND-CTR-7 (#264), `9a5eb00` feat(api) permission namespace FND-API-11 (#263)
- **Объём diff (код):**
  - `apps/api/src/module-permissions.ts` (+seenShortNames / `duplicate_short_name`)
  - `packages/contracts/src/load-plan.ts` (new, +314) + export
  - `packages/db/src/write-query.ts` (`buildUpsertQuery` + optional `allowedSet` на хелперах) + export
  - тесты: `module-permissions.test.ts`, `module-events.test.ts`, `module-host.test.ts`, `load-plan.test.ts`, `write-query.test.ts`
  - Agents/inbox/VALIDATION markdown в объём аудита не входили
- **Дата:** 2026-09-14T01:31:18Z (UTC) / 2026-09-14 ~08:31 Asia/Novosibirsk
- **Инструменты:** полный разбор трёх code-surface + связанных тестов; сверка со спеками `agents/pair3/done/FND-API-11-permission-namespace.md`, `agents/pair/done/FND-CTR-7-load-plan.md`, `agents/pair2/done/FND-DB-5-upsert-query.md`; статическая проверка порядка валидации в `module-host.ts` / namespace в `module-events.ts`; локальная симуляция shortName/`MODULE_ID_RE` и вакуума injection-теста в Node. Vitest в worktree не запускался (`@krona/core` / workspace deps не установлены).

До собственных выводов отчёты других аналитиков (`agents/agy-analitiks/**`, `agents/codex/**`) не читались.

## Находки

### 1. Низкая — вакуум-тест «SQL injection» для `buildUpsertQuery` не подставляет payload в spec

**Суть:** тест `never places raw values or injection payloads into generated SQL string` объявляет `injectionAttempt = '"; DROP TABLE users; --'`, но собирает upsert со статическими `table: 'users'`, `columns: ['id','name']` — payload **нигде не участвует**. Assert `sql.not.toContain(DROP TABLE)` проходит на любом чистом билдере. Экранирование кавычек покрыто соседним тестом с `col"name` — этот кейс его не усиливает.
**Место:** `packages/db/tests/write-query.test.ts` (блок «Requirement 7: Security…», тест про injection payload)
**Сценарий отказа:** регрессия, при которой сырой идентификатор/значение всё же попал бы в SQL через другой путь, этим тестом не ловится.
**Уверенность:** подтверждено (чтение теста + симуляция: чистый SQL не содержит DROP → assert true)
**Severity:** low (гигиена тестов; реальная защита — `quoteIdentifier` / `quoteQualifiedIdentifier` / плейсхолдеры — в коде на месте и отдельно покрыта quoting-тестами)

### 2. Низкая — soft multi-reason asserts в upsert-тестах

**Суть:** `assertValidationError` для ряда upsert-кейсов принимает `reason: ['field_not_allowed', 'column_not_allowed', …]` / длинные OR-списки. Тест зелёный при любом из допустимых кодов, даже если реализация вернула «не тот» reason из спеки (например `field_not_allowed` вместо ожидаемого для conflict `column_not_allowed`).
**Место:** `packages/db/tests/write-query.test.ts` — upsert: columns/`allowedColumns`, empty `returning`, returning вне allowlist
**Сценарий отказа:** смена reason-кода без смены поведения SQL не падает в CI; калибровка ошибок для вызывающих размывается.
**Уверенность:** подтверждено
**Severity:** low (тестовая гигиена; прод-валидации отрабатывают)

### 3. Низкая / info — после FND-API-11 путь `duplicate_emitter` в `createModuleHost` фактически недостижим

**Суть:** хост по-прежнему: сначала `buildModulePermissionRegistry`, затем `buildModuleEventRoutes`. События, как и права, namespaced по последнему сегменту `moduleId`. Два модуля с одним shortName отвергаются на `duplicate_short_name` **до** маршрутизации событий. Одинаковое имя события при разных shortName невозможно без `event_out_of_namespace`. Host-тест, ранее ждавший `duplicate_emitter`, переписан на `duplicate_short_name`; unit-покрытие `duplicate_emitter` усилено в `module-events.test.ts` — этого достаточно для изолированной функции, но интеграционный путь хоста для emitter-коллизии больше не упражняется.
**Место:** `apps/api/src/module-host.ts` (порядок registry → events); `apps/api/src/module-events.ts` (namespace = shortName); `apps/api/tests/module-host.test.ts` (переписанный кейс)
**Сценарий отказа:** не функциональный баг FND-API-11 (как раз цель — ранний явный отказ). Риск только если когда-нибудь ослабят shortName-check или поменяют порядок валидации — регресс emitter на хосте останется без прямого теста.
**Уверенность:** подтверждено (чтение порядка + правил namespace)
**Severity:** low (info→low: ожидаемое следствие задачи; follow-up опционален — host-тест с разными shortName невозможен при текущих инвариантах)

## Проверенные области — чисто / закрыто

### Деньги / qty (integer minor units)

- В diff нет `Number` / `parseFloat` / `parseInt` / `toFixed` / деления на 100 на денежных путях.
- Upsert/`load-plan`/permissions оперируют идентификаторами и SQL-формой, не суммами. Колонки вроде `balance` / `amount` / `total_minor` в тестах — только имена идентификаторов.
- **Чисто.**

### RLS / tenant isolation

- Tenant/RLS SQL в diff нет. Upsert-тест с composite conflict `tenant_id` + `setting_key` / `order_no` — корректный паттерн идемпотентной записи с tenant-ключом, без ослабления изоляции на этом слое.
- **Чисто** для данного builder-слоя.

### SQL injection / string-built queries

- Таблица: `quoteQualifiedIdentifier`; колонки/conflict/update/returning: `quoteIdentifier` (контроль пустоты, control chars, длины, экранирование `"`).
- Значения только через `$N` плейсхолдеры; `DO UPDATE SET` берёт `EXCLUDED."col"` без доп. параметров — по спеке FND-DB-5 п.5–7.
- `allowedColumns` опционален **по опубликованной сигнатуре**; при отсутствии allowlist защита — quoting (как в спеке). Insert/Update по-прежнему всегда гоняют `parseAllowedSet` → поведение не сломано расширением `validateColumns`/`validateReturning` до optional `allowedSet`.
- **Чисто** (с оговоркой по вакуум-тесту выше).

### Secrets

- Секретов/токенов/credential-литералов в code-diff нет. Ошибки — только `{field, reason}` без отражения имён колонок/moduleId (покрыто тестами FND-API-11 / FND-DB-5).
- **Чисто.**

### XSS / reflection

- Нет HTML/DOM. `ValidationError.details` без сырого ввода. `extractModuleId` / `hasOwn` — prototype-safe.
- **Чисто.**

### Locale / TZ / host env

- Сортировки через `<` / `>` (`compareAsc` в load-plan; permissions sort без `localeCompare`). Нет `toLocale*`, `Date` parse, `process.env`.
- **Чисто.**

### FND-API-11 — `duplicate_short_name`

- `seenShortNames` + проверка **до** разбора `permissions`; reason `duplicate_short_name`; `MODULE_ID_RE` гарантирует непустой last segment.
- Сохранены: `duplicate_module_id`, `permission_out_of_namespace`, внутримодульный `duplicate_permission`, сортировка `<`/`>`.
- Тесты: коллизия с/без пересечения прав, empty permissions, reverse order, deep nesting, no reflection, check-before-parse, regression разных shortName.
- **Чисто** относительно спеки; host/events test churn — следствие, см. находку 3.

### FND-CTR-7 — `buildLoadPlan`

- Soft-partition: invalid / duplicate / missing (каскад) / cycle → `rejected`; независимые модули грузятся.
- `optionalDependencies` не дают `missing_dependency`; участвуют в cycle detection + порядке через `resolveModuleLoadOrder` — по спеке.
- Tarjan SCC + self-loop; финальный порядок только через существующий `resolveModuleLoadOrder`; `rejected` sort по числовому `index`; deep freeze.
- Каскадные тесты assert’ят оба (все) отвергнутых модуля — не вакуум.
- **Чисто.**

### FND-DB-5 — `buildUpsertQuery`

- DO NOTHING vs DO UPDATE SET EXCLUDED; `parameterOrder === columns`; conflict/update validation per spec; quoting; freeze; no throw.
- Расширение хелперов backward-compatible для insert/update.
- **Чисто** по коду; тестовые замечания — находки 1–2.

### Вакуумные / skip-тесты (кроме находок)

- `it.skip` / `it.fails` / `.todo` в затронутых test-файлах по diff не добавлялись.
- Каскад load-plan и большинство upsert failure-веток — жёсткие equals/reason.

## Сводка

| Поле | Значение |
|------|----------|
| Ветка отчёта | `grok/audit-1363b4ec` |
| Файл | `agents/grok/done/audit-1363b4ec.md` |
| Код приложения | **не менялся** этим аудитом |
| Рекомендуемые follow-up | (1) починить injection-тест: подставить payload в `table`/`columns` и ждать `err` или корректный quote; (2) ужесточить upsert asserts до одного reason по спеке; (3 опц.) зафиксировать в комментарии к host-тесту, что `duplicate_emitter` на хосте перекрыт `duplicate_short_name` |
| Vitest | не запускался — нет `@krona/core` в worktree; логический разбор тестов статически |

## Итог

| Severity   | Подтверждено | Подозрение |
|------------|--------------|------------|
| критическая| 0            | 0          |
| высокая    | 0            | 0          |
| средняя    | 0            | 0          |
| низкая     | 2            | 1 (host duplicate_emitter — info) |

**Вердикт панели:** три code-merge (FND-API-11 / FND-CTR-7 / FND-DB-5) по деньгам/SQL/RLS/XSS/locale/секретам чисты; блокеров нет. Находки только про тестовую гигиену и ожидаемое следствие порядка валидации хоста. Можно раздавать следующие задачи.
