# Post-merge audit — grok — 4197cfa6

- **Аналитик:** grok
- **Диапазон:** `0e9b858473013e001209c6c7c539ada337d400d4..4197cfa64b86e14919637719e7036d22827f2a8f`
- **Короткий SHA:** `4197cfa6`
- **Merge tip:** `4197cfa6` — Merge PR #689 ADM-5 (раздел «Справочники»); в диапазоне также влит PR #688 FND-DB-32 (`buildEntityTypeInsert`)
- **Объём diff:** 14 files, +1466/−3 (`apps/admin` DirectoriesScreen + api-client + i18n + nav/RouteView/Sidebar/tests; `packages/db` entity-type insert + export + tests)
- **Дата:** 2026-09-18 (Asia/Novosibirsk / UTC+7)
- **Инструменты:** ручной разбор `git diff $FROM..$TO`; чтение `buildEntityTypeInsert` / `buildScopedInsertQuery` / migration `202609170010_entity_engine.up.sql` (VARCHAR/CHECK slug); `directories-api-client` / `DirectoriesScreen` / i18n / `DirectoriesScreen.test.tsx`; сверка паттерна auth с `fields-api-client`; `rg` по dangerouslySetInnerHTML / skip / it.fails / parseFloat. Vitest в worktree не гонялся — выводы по статике и diff.

До собственных выводов audit-отчёты других аналитиков (`agents/agy-analitiks`, `agents/codex*`, `agents/analyst`) не читались. Prior grok audits — только как образец формата.

## Находки

### 1. Низкая — FND-DB-32: `name` не ограничен длиной VARCHAR(255) и не trim'ится перед записью

**Суть:** В миграции `entity_types.name` — `VARCHAR(255) NOT NULL`. `buildEntityTypeInsert` проверяет только `typeof === 'string'` и `trim().length > 0`, но в `values` кладёт **исходный** `rawName` без `trim()` и без проверки `length ≤ 255`. Для сравнения `slug` валидируется тем же regex, что CHECK в DDL (`^[a-z][a-z0-9_]{0,62}$`). Имя длиннее 255 пройдёт билдер и упадёт только на execute (или обрежется/ошибётся драйвером); имя с ведущими/хвостовыми пробелами сохранится как отличное от визуально того же без пробелов (UNIQUE только по `(tenant_id, slug)`).
**Место:** `packages/db/src/entity-type-field-queries.ts` ~724–727, ~755–759 (`rawName` → `valuesMap.name`); DDL `apps/api/migrations/202609170010_entity_engine.up.sql` ~3–11.
**Сценарий отказа:** API-слой (будущий FND-API-75) передаёт `name` из тела без своей длины → INSERT fail / неочевидный 500 вместо ValidationError `{field:'name', reason:…}`; либо два справочника с именами `"Товары"` и `"Товары "` выглядят одинаково в ADM-5.
**Уверенность:** подтверждено (код билдера + DDL)
**Severity:** низкая

### 2. Низкая — вакуум в негативах FND-DB-32: `expectRefusal` проверяет только `field`, не `reason`

**Суть:** Хелпер `expectRefusal(spec, field)` утверждает `details.field` и класс `ValidationError`, но **не** `details.reason`. Кейсы slug/tenantId/name/is_system/returning различаются по reason (`invalid_slug` / `invalid_type` / `column_not_allowed`), однако регрессия, подменяющая reason на соседний при том же field, остаётся зелёной.
**Место:** `packages/db/tests/entity-type-insert.test.ts` ~14–23 (`expectRefusal`); вызовы ~67–126.
**Сценарий отказа:** меняется контракт отказа (например slug → `invalid_type` вместо `invalid_slug`) — unit-гейт зелёный, вызывающий API/UI, завязанный на точный reason, ломается незаметно.
**Уверенность:** подтверждено (статический разбор тестов)
**Severity:** низкая

### 3. Низкая — ADM-5 тесты не фиксируют заголовок Authorization на POST/GET

**Суть:** `createClient` передаёт `getAccessToken: () => 'test-token'`, а `DirectoriesApiClient.createDirectory` / делегированный `FieldsApiClient` действительно ставят `Authorization: Bearer …` при непустом токене. Но `createStubFetch` записывает только `method/path/search/query/body` — **headers не сохраняются**, и ни один кейс не читает `init.headers`. Регрессия «забыли Bearer на createDirectory» (локальная сборка headers в `createDirectory`, не через общий `getHeaders`) тестами ADM-5 не ловится.
**Место:** `apps/admin/tests/DirectoriesScreen.test.tsx` ~117–137 (`createStubFetch`), ~168–175 (`createClient`); `apps/admin/src/directories/directories-api-client.ts` ~160–172 (`createDirectory` headers).
**Сценарий отказа:** правки клиента убирают/ломают подстановку Bearer на POST `/entity-types` — UI-тесты зелёные (тело `{slug,name}` на месте), в проде после появления FND-API-75 — стабильный 401.
**Уверенность:** подтверждено (stub + отсутствие assert на headers)
**Severity:** низкая

## Проверенные области — чисто / закрыто

### Деньги / bigint

- В code diff нет денежной арифметики, `parseFloat` / `Number(...)` / `toFixed` на money-путях. В фикстуре теста есть `field_type: 'money'` у поля booking — только мок списка полей для счётчика, UI справочников money не трогает.

### Изоляция арендаторов / RLS / SQL / секреты

- **FND-DB-32:** INSERT через `buildScopedInsertQuery({ table: 'entity_types', tenantColumn: 'tenant_id', … })` — `tenant_id` всегда первый параметр (`parameterOrder`); значения только в `values`, не в SQL-literal (тест явно проверяет отсутствие tenant/slug/name в тексте и отсутствие `'`); идентификаторы столбцов/таблицы через scoped/insert quoting; `returning` whitelist по `ENTITY_TYPES_SYSTEM_COLUMNS`; `validatePlaceholders`; slug = DDL CHECK. Привилегии INSERT — на слое API (в этом диапазоне POST `/entity-types` ещё нет, см. commit ADM-5 / FND-API-75) — билдер сам по себе не claim'ит auth.
- Таблица `entity_types` уже с ENABLE+FORCE RLS + `tenant_isolation` (вне этого diff, проверено по миграции как контекст).
- Секретов/credentials в diff нет. Bearer из `getAccessToken` только в заголовок клиента.

### XSS / UI (ADM-5)

- Нет `dangerouslySetInnerHTML` / `innerHTML` / `document.write` в `directories/`.
- `directory.name` / `slug` / `created_at`, тексты ошибок и i18n — React text nodes (экранирование по умолчанию).
- Ссылки `#/fields` / `#/records` — фиксированные hash (без подстановки user input в href). Глубокий выбор вида сущности на целевых экранах не передаётся — в рамках ADM-5 зафиксировано тестом 8; follow-up UX, не дефект безопасности этого diff.

### Локали

- `directoriesRu` / `directoriesEn` — деревья ключей парные (31/31, diff ключей пуст).
- Nav `navigation:directories` ru/en добавлены в `apps/admin/src/demo/index.ts` тем же side-effect паттерном, что modules/fields/records (канонический `locales/*/navigation.json` по-прежнему без admin-only ключей — не регресс уникальный для ADM-5).
- Экранные тесты гоняют `changeLanguage('ru')`; en покрыт assert'ом `i18n.t('navigation:directories', { lng: 'en' })` в кейсе маршрута.

### Регрессии и вакуум

- В `DirectoriesScreen.test.tsx` / `entity-type-insert.test.ts` нет `skip` / `it.fails` / `todo` / `xit` / `describe.skip` / `.only`.
- `toContain` в баннере 503/empty — подстроки конкретных i18n-строк внутри составного `textContent` (title+body), не OR-список кодов отказа; допустимо.
- Пустой `catch` в `loadDirectories` при `countFields` — продуктовый UX («—» / `countUnknown` при сбое счётчика), не test-vacuum.
- `canAdd` включает submit при непустом slug без клиентской валидации формы; невалидный slug режется на submit через `isValidSlug` без автоправки — по спеке/commit, покрыто тестом 4.
- Client-side filter `!is_system` после GET `/entity-types` (вместо query `is_system=false`) при текущем API без default limit корректен; риск проявится только если list начнёт резать страницу по умолчанию — вне обязательных находок.
- Локальный vitest не запускался.

### Docs / соседний контракт

- Commit ADM-5 явно: маршрута заведения вида в API ещё нет (FND-API-75). POST в клиенте + stub в тестах — ожидаемо; не заводится как дефект этого merge.

## Передача ревьюеру (handoff)

| Поле | Значение |
|------|----------|
| Ветка отчёта | `grok/audit-4197cfa6` (только этот md; **без PR**) |
| Путь отчёта | `agents/grok/done/audit-4197cfa6.md` |
| Код приложения | **не менялся** этим аудитом |
| Рекомендуемые follow-up | (1) В `buildEntityTypeInsert`: `name = rawName.trim()` + отказ при `length > 255` (или reason `too_long`). (2) В `expectRefusal` добавить точный `reason`. (3) В stub fetch ADM-5 писать headers и assert `Authorization: Bearer test-token` на GET list / POST create. (4) FND-API-75: POST `/entity-types` + права write + не принимать `is_system:true` от клиента кабинета без elevated permission. |
| Prior | audit-0e9b8584 (module URL / maxResponseBytes / SSRF калибровка) — **вне** этого диапазона; здесь не пересматривался |

## Итог

| Severity   | Подтверждено | Подозрение |
|------------|--------------|------------|
| критическая| 0            | 0          |
| высокая    | 0            | 0          |
| средняя    | 0            | 0          |
| низкая     | 3            | 0          |
| info       | 0            | 0          |

Код приложения не менялся. PR не открывался.
