# Post-merge audit — grok — 8a79e3ef

- **Аналитик:** grok
- **Диапазон:** `4197cfa64b86e14919637719e7036d22827f2a8f..8a79e3efa20ec5fb99bb12b2d108ac53cb0c050c`
- **Короткий SHA:** `8a79e3ef`
- **Merge tip:** `8a79e3ef` — Merge PR #693 FND-DB-33 (переименование/снятие вида сущности); в диапазоне также #692 ADM-6, #691 FND-CORE-70, #690 FND-CONTRACT-2
- **Объём diff:** 17 files, +2734/−92 (`packages/db` update/delete + tests; `apps/admin` Records filter/sort + i18n + client + tests; `packages/core` module-install-summary; `packages/contracts` manifest-report + example + `scripts/check-manifest.mjs`; pair docs)
- **Дата:** 2026-09-18 (Asia/Novosibirsk / UTC+7)
- **Инструменты:** ручной разбор `git diff $FROM..$TO`; чтение `buildEntityTypeUpdate`/`Delete`, DDL `entity_types.name VARCHAR(255)`, `RecordsScreen`/`records-api-client`/`toListParams`, `buildModuleInstallSummary`, `buildManifestReport`, `check-manifest.mjs`; `rg` по dangerouslySetInnerHTML / skip / it.fails / parseFloat / money. Vitest в worktree не гонялся — выводы по статике и diff.

До собственных выводов audit-отчёты других аналитиков (`agents/agy-analitiks`, `agents/codex*`, `agents/analyst`) не читались. Prior grok audits — только как образец формата.

## Находки

### 1. Низкая — FND-DB-33: `buildEntityTypeUpdate` — `name` не ограничен VARCHAR(255) и не trim'ится

**Суть:** Как и у insert (FND-DB-32 / audit-4197cfa6), update проверяет только `typeof === 'string'` и `rawName.trim().length > 0`, но в `valuesMap.name` кладёт **исходный** `rawName` без `trim()` и без `length ≤ 255`. DDL: `entity_types.name VARCHAR(255) NOT NULL`. Slug по-прежнему режется regex/`CHECK`; имя — нет.
**Место:** `packages/db/src/entity-type-field-queries.ts` ~1117–1120, ~1144–1146; DDL `apps/api/migrations/202609170010_entity_engine.up.sql` ~7.
**Сценарий отказа:** будущий API (rename) передаёт имя длиной >255 → execute fail / 500 вместо ValidationError; либо `"Товары"` vs `"Товары "` сохраняются как разные отображаемые имена при UNIQUE только по `(tenant_id, slug)`.
**Уверенность:** подтверждено (код билдера + DDL)
**Severity:** низкая

### 2. Низкая — ADM-6: demo-режим `listEntityRecords` игнорирует filter/sort

**Суть:** После проверки `filterIsIncomplete` ветка `isDemo()` по-прежнему отбирает только по `entity_type_id` и режет страницу по cursor/limit. Параметры `sort`/`direction`/`filter_*` не применяются. Экран ADM-6 показывает строку отбора и кнопки сортировки; в demo запрос «успешен», таблица не меняется — ложное ощущение, что отбор сработал.
**Место:** `apps/admin/src/records/records-api-client.ts` ~415–428 (`listEntityRecords` demo branch); контраст с live-путём ~431–448, который query params выставляет.
**Сценарий отказа:** кабинет в demo (`isDemoMode` / `demo: true`) — пользователь жмёт «Отобрать» / заголовок столбца; UI снимает `filterError`, список остаётся полным. Регресс относительно заявленного ADM-6 поведения «сервер (здесь — клиент-источник) уже отдаёт упорядоченное».
**Уверенность:** подтверждено
**Severity:** низкая (только demo; live HTTP-путь корректен)

### 3. Низкая — ADM-6 тесты не фиксируют заголовок Authorization на GET `/entity-records`

**Суть:** `createStubFetch` записывает `method/path/search/query/body`, **headers не сохраняются**. Новые кейсы ADM-6 тщательно проверяют underscore-имена query (`filter_field`/`sort`/…) и отсутствие camelCase, но ни один не читает `Authorization`. Клиент через `getJson` → `getHeaders` Bearer ставит; регрессия «забыли headers на list с filter» UI-тестами не ловится (тот же класс вакуума, что ADM-5 / audit-4197cfa6 #3).
**Место:** `apps/admin/tests/RecordsScreen.test.tsx` ~140–158 (`createStubFetch` / `RecordedCall`); кейсы ADM-6 ~620–978; клиент `getHeaders` ~307–314, `getJson` ~323–326.
**Сценарий отказа:** правка list-пути убирает/ломает Bearer только для отфильтрованного GET — тесты зелёные (query string на месте), в проде — 401.
**Уверенность:** подтверждено
**Severity:** низкая

## Проверенные области — чисто / закрыто

### Деньги / bigint

- В новом коде диапазона нет `parseFloat` / `toFixed` / арифметики money. Money в Records по-прежнему уходит строкой (`collectDraft`); ADM-6 трогает только list query (filter/sort), не форму значений. `Number(params.cursor)` в demo — индекс страницы, не деньги.

### Изоляция арендаторов / RLS / SQL / секреты

- **Update:** `buildScopedUpdateQuery` + `tenant_id`/`id` в `values`; посторонние ключи spec → `column_not_allowed`; `returning` whitelist; `updated_at = now()` вшит в SQL, не из довода; slug = тот же regex, что insert/DDL.
- **Delete:** `buildScopedDeleteQuery` + жёсткий `AND "is_system" = false` (не параметр); tenant+id в values; значения с кавычками/OR не попадают в текст SQL (тест явно).
- Секретов в diff нет. `check-manifest.mjs` только читает JSON и печатает сводку/отказ.

### XSS / UI (ADM-6)

- Нет `dangerouslySetInnerHTML` / `innerHTML` в `records/`.
- `field.key` / `selectedType.name` / `filterError` (i18n) / mark ▲▼ — React text nodes.
- `title={field.label}` — атрибут, экранируется React.

### Локали

- Новые ключи `filter.*` / `filter.ops.*` / `sort.*` парные в `recordsRu` / `recordsEn` (проверено по листьям: field…contains, hint/asc/desc).
- Сортировка `configurableEntities` в manifest-report — `Array.sort()` без localeCompare (UTF-16), без зависимости от host locale/TZ.
- UI-строки ошибок отбора через `t('filter.incomplete')`, не сырой host message.

### FND-CORE-70 / FND-CONTRACT-2

- `buildModuleInstallSummary`: делегирует entity/field планы; `undeclared_entity` на declaredFields вне declaredEntities; пустые fields для объявленной сущности → пустой field-plan; `installable` = AND entity+fields; deepFreeze.
- `buildManifestReport`: только через `validateBlockManifest`; отказ без переписывания; `ready = entityCount > 0`; example `krona-staff.manifest.json` + CLI `scripts/check-manifest.mjs` (exit 0/1/2) — без записи на диск, без секретов.
- Тесты без `skip` / `it.fails` / `todo` / `xit`.

### Регрессии / вакуум

- В новых/изменённых тестах диапазона нет `skip` / `it.fails` / `describe.skip`.
- `expectRefusal` в FND-DB-33 **умеет** проверять `reason` (в отличие от строгого вакуума insert-тестов); критичные slug/setColumns/empty/column_not_allowed часто с reason. Часть name/id/tenantId/spec/returning без reason — слабее полного pin, отдельно не завожу (улучшение относительно #2 audit-4197cfa6).
- `toListParams` + `filterIsIncomplete`: неполный отбор не уходит в сеть; UI оставляет таблицу и показывает `filter.incomplete` — покрыто тестами 2/2a.
- Load-more сохраняет текущий `query` (filter+sort) — покрыто тестом 6.
- `buildEntityTypeDelete` не отвергает лишние ключи spec (в отличие от update) — безвредно при жёстком `is_system=false`; не завожу как дефект.

## Передача ревьюеру (handoff)

| Поле | Значение |
|------|----------|
| Ветка отчёта | `grok/audit-8a79e3ef` (только этот md; **без PR**) |
| Путь отчёта | `agents/grok/done/audit-8a79e3ef.md` |
| Код приложения | **не менялся** этим аудитом |
| Рекомендуемые follow-up | (1) В `buildEntityTypeUpdate` (и желательно insert): `name = rawName.trim()` + отказ при `length > 255`. (2) Demo `listEntityRecords`: применить filter/sort in-memory либо явно отключить UI отбора в demo. (3) Stub fetch ADM-6: писать headers + assert `Authorization: Bearer …` на GET list с filter/sort. |
| Prior | audit-4197cfa6 (insert name length / expectRefusal / Directories headers) — смежный класс #1/#3; здесь повтор для **update** и Records list |

## Итог

| Severity   | Подтверждено | Подозрение |
|------------|--------------|------------|
| критическая| 0            | 0          |
| высокая    | 0            | 0          |
| средняя    | 0            | 0          |
| низкая     | 3            | 0          |
| info       | 0            | 0          |

Код приложения не менялся. PR не открывался.
