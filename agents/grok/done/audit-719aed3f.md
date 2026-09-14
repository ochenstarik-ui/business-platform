# Post-merge audit — grok — 719aed3f

- **Аналитик:** grok
- **Диапазон:** `46697acfee05c7cc385bc17a6059091218df40a5..719aed3f62540e99bce42f1077a8f3f060421f7f`
- **Короткий SHA:** `719aed3f`
- **Merge tip:** 719aed3 — Merge PR #301 `chore(agents): три задачи простаивающим полосам` from `dispatch/round4`
- **Код в диапазоне:** FND-DB-10 `buildScopedUpdateQuery` / `buildScopedDeleteQuery` (`packages/db/src/scoped-write.ts` + тесты + экспорт); FND-CORE-5 `selectDeliveryBatch` (`packages/core/src/delivery-batch.ts` + тесты + экспорт); FND-CTR-11 `settingsSchema` в `validateBlockManifest` (`packages/contracts/src/validate-manifest.ts` + тесты); FND-API-17 консолидация `MODULE_ID_RE` + own-property в `buildModuleRegistryEvent` (`apps/api/src/module-{events,mount,registry-event,ui-extensions}.ts` + тесты). Agents: inbox→done / новые задачи полосам, VALIDATION-REPORT, прошлый `audit-6c4f24dc`.
- **Дата:** 2026-09-14 (UTC+7)
- **Инструменты:** ручной разбор `git diff` диапазона; локальная симуляция зеркальной логики `selectDeliveryBatch` (null/undefined в `records`) и чтения полей `buildScopedUpdateQuery`/`buildScopedDeleteQuery` (`Object.create(proto)`); код-дифф без секретов; vitest в worktree не гонялся (зависимости не ставились) — статический разбор тестов

До собственных выводов отчёты других аналитиков (`agents/agy-analitiks/done`, `agents/codex*/done`) не читались.

## Находки

### 1. Средняя — `selectDeliveryBatch`: `null`/`undefined` в `records` дают throw вместо `Result`

**Суть:** функция принимает `unknown` и по ТЗ FND-CORE-5 «без throw — только `Result`». Валидируются тип `input`, что `records` — массив, `nowMs`/`limit` — safe integer. Элементы массива не проверяются. Цикл `for (const record of records) { if (record.state === 'sending') … }` на `null`/`undefined` бросает `TypeError: Cannot read properties of null/undefined (reading 'state')`. Примитивы (`1`, `'x'`) не бросают (доступ к `.state` даёт `undefined` и запись молча пропускается) — дырка именно на nullish-элементах.
**Место:** `packages/core/src/delivery-batch.ts` ~102–116 (`blockedSet` / `bestByPartition` циклы)
**Сценарий отказа:**
1. Вызывающий (воркер outbox / снимок БД) кладёт в `records` дыру: `null` после `JSON.parse`, пропущенный join, ошибочный map.
2. `selectDeliveryBatch({ records: [null, …], nowMs, limit })` падает исключением вместо `err(ValidationError)`.
3. Батч-цикл доставки останавливается на необработанном throw; соседние партиции в этом тике не выбираются.
**Уверенность:** подтверждено (локальная симуляция тех же циклов: `null`/`undefined` → `TypeError`; тесты бьют только «`records` не массив», не элементы)
**Severity:** средняя (нужен дефект вызывающего; контракт `unknown` + «без throw» нарушен; простой guard/`invalid_type` на элемент закрыл бы)

### 2. Низкая — `buildScopedUpdateQuery` / `buildScopedDeleteQuery` читают поля spec по цепочке прототипа без own-property

**Суть:** после проверки «это объект» поля (`tenantColumn`, `table`, `setColumns`/`whereEquals`, `allowedColumns`, `returning`) читаются обычным доступом без `Object.hasOwn` / `hasOwnProperty.call`. Из-за этого:
1. `Object.create({ tenantColumn, table, setColumns, allowedColumns, … })` с пустыми own-полями проходит и собирает SQL по унаследованным значениям.
2. После отравления `Object.prototype` теми же ключами даже литерал `{}` может пройти ранние проверки (если типы совпали) и уйти в `buildUpdateQuery` / `buildDeleteQuery`.
Контраст в том же мерже: `validateBlockManifest` / `readSettingsSchema` и `buildModuleRegistryEvent` (FND-API-17) для входа используют own-only.
**Место:** `packages/db/src/scoped-write.ts` ~36–90 (update), ~126–170 (delete)
**Сценарий отказа:** gadget отравления прототипа или объект с неожиданным прототипом → scoped UPDATE/DELETE собирается не из own-полей вызова. Значения колонок всё равно проходят allowlist/`quoteIdentifier` нижележащих кирпичей; арендатор по-прежнему обязателен в `WHERE`, если `tenantColumn` доступен с прототипа.
**Уверенность:** подтверждено (симуляция mirror-чтения: `Object.create(proto)` видит `tenant_id`/`users`/`setColumns` с прототипа; тот же класс, что у аудита `6c4f24dc` для `buildScopedSelectQuery`)
**Severity:** низкая (нужен pollution gadget или странный прототип)

### 3. Низкая — scoped-write вызывает `buildTenantScope`, но SQL-условие арендатора берёт из `whereEquals`/`buildUpdateQuery`/`buildDeleteQuery`

**Суть:** FND-DB-10 требует строить на `buildTenantScope` + `buildUpdateQuery`/`buildDeleteQuery`. Реализация вызывает `buildTenantScope` как валидатор (результат `.clause` отбрасывается), затем препендит `tenantColumn` в `whereEquals` и отдаёт сборку update/delete → фактически предикат арендатора идёт через путь whereEquals нижележащих кирпичей. Сегодня формы совпадают (`"col" = $N` + `quoteIdentifier`), тесты зелёные на ожидаемом SQL (UPDATE: SET `$1..$N`, tenant следующим; DELETE: tenant `$1`). При будущем расхождении формата `buildTenantScope` (каст, иной плейсхолдер, доп. предикат) scoped-write его не унаследует — тот же композиционный зазор, что у FND-DB-9 / `scoped-select`.
**Место:** `packages/db/src/scoped-write.ts` ~71–91 (update), ~152–171 (delete)
**Сценарий отказа:** изменение контракта/формата `buildTenantScope` без правок `scoped-write` → «обязательный арендатор» формально вызывается, но SQL остаётся на пути whereEquals.
**Уверенность:** подозрение (поведение сейчас эквивалентно тестам и инварианту «tenant всегда в WHERE»; нарушение — композиционное относительно формулировки «строить на buildTenantScope»)
**Severity:** низкая (нет текущей дырки в изоляции; риск расхождения при эволюции кирпича)

## Проверенные области — чисто / закрыто

### Деньги / bigint

- В `scoped-write`, `selectDeliveryBatch`, `settingsSchema`, API-17 денежных путей нет (`nowMs`/`limit`/`eventId` — не деньги; `parameterOrder` — имена колонок).
- `Number.isSafeInteger` для `nowMs`/`limit` — уместно; `parseFloat`/`toFixed` в code-diff нет.

### Изоляция / SQL / RLS / секреты / XSS

- `buildScopedUpdateQuery` / `buildScopedDeleteQuery`: `tenantColumn` обязателен; дубль в `whereEquals` отвергается; tenant immutable в `setColumns`; DELETE без непустого `whereEquals` отвергается (нельзя случайно снести весь тенант одним лишь tenant-предикатом); `returning: []` → `empty_returning`; SQL только плейсхолдеры через `buildUpdateQuery`/`buildDeleteQuery`/`quoteIdentifier`. Секретов в code-diff нет.
- `settingsSchema` path: whitelist символов, обязательный суффикс `.json`, запрет `/`, `./`, `//`, сегмента `..` — по ТЗ FND-CTR-11; объектная форма — own `groups` массив, без глубокой схемы (так и задано). XSS-отражение в этом слое не строится (валидатор манифеста).
- `MODULE_ID_RE`: одно объявление в `module-permissions.ts`; импорт в events/mount/ui-extensions; `buildModuleRegistryEvent` читает `moduleId`/`from`/`to`/`occurredAt` через `hasOwn` — по ТЗ FND-API-17.

### Локали / TZ хоста

- `selectDeliveryBatch`: сортировка `eventId` / `blockedPartitions` через `<`/`>` (`compareEventId`), не `localeCompare`; `nowMs` инжектится снаружи, `Date.now` / `toLocale*` в исходнике нет.
- Остальной code-diff без UI-строк и без зависимости от пояса хоста.

### Вакуумные тесты / регрессии

- `scoped-write.test.ts` плотный: tenant обязателен, placeholder order SET-then-WHERE, DELETE requires whereEquals, empty_returning, freeze, non-mutation, инвариант «tenant всегда в SQL».
- `delivery-batch.test.ts`: eligible/blocked/limit/sort/freeze; пробел — нет кейса на nullish-элементы (см. находку 1). `not.toThrow()` рядом с Result — не вакуум.
- CTR-11 / API-17 тесты закрывают path traversal, invalid_type, hasOwn/prototype для registry-event, единственность `MODULE_ID_RE`.
- `skip` / `it.fails` / `xit` / пустые `catch` в новых тестах не найдены.

## Итог

| Severity | Count |
|----------|------:|
| критическая | 0 |
| высокая | 0 |
| средняя | 1 |
| низкая | 2 |

Код не менялся. PR не открывался.
