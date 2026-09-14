# Post-merge audit — grok — 6c4f24dc

- **Аналитик:** grok
- **Диапазон:** `f5507d00f321e96b1bd9bcecd796b62432dc50d3..6c4f24dc3b5adca69ce36569935d57cb31d9c94e`
- **Короткий SHA:** `6c4f24dc`
- **Merge tip:** 6c4f24d — Merge PR #295 `chore(agents): три задачи простаивающим полосам` from `dispatch/round-next2`
- **Код в диапазоне:** FND-API-16 `buildModuleInstallPlan` (`apps/api/src/module-install-plan.ts` + тесты; `export MODULE_ID_RE` в `module-permissions.ts`, импорт в `module-registry-event.ts`), FND-DB-9 `buildScopedSelectQuery` (`packages/db/src/scoped-select.ts` + тесты + экспорт), FND-CORE-4 `migrateEntityRecord` (`packages/core/src/entity-record-migrate.ts` + тесты + экспорт). Agents: inbox→done / новые задачи полосам, VALIDATION-REPORT.
- **Дата:** 2026-09-14 (UTC+7)
- **Инструменты:** ручной разбор `git diff` диапазона; локальная симуляция зеркальной логики `buildModuleInstallPlan` (id/moduleId) и чтения полей `buildScopedSelectQuery` (Object.prototype pollution + `Object.create(proto)`); semgrep OSS (`--config=auto`) по трём новым исходникам — без находок; vitest в worktree не гонялся (зависимости не ставились) — статический разбор тестов

До собственных выводов отчёты других аналитиков (`agents/agy-analitiks/done`, `agents/codex*/done`) не читались.

## Находки

### 1. Средняя — `buildModuleInstallPlan`: валидация берёт `moduleId`, а конфликты — пустой `id`

**Суть:** при записи таблицы вида `{ id: '', moduleId: 'ru.krona.staff', apiPrefix: '…' }` этап валидации считает `hasId` ложным (`length > 0`) и принимает запись по `moduleId` + `MODULE_ID_RE`. Этап конфликтов выбирает идентификатор иначе: `hasOwn(id) && typeof id === 'string'` **без** проверки длины → в сравнение уходит `''`. Итог: `duplicate_module_id` / `duplicate_short_name` не срабатывают, хотя модуль с тем же `moduleId` уже «стоит» в таблице; `installable` остаётся `true`.
**Место:** `apps/api/src/module-install-plan.ts` ~119–140 (валидация `hasId`/`rawId`) vs ~254–258 и ~275–279 (конфликтный `mId`)
**Сценарий отказа:**
1. В mount-таблицу попадает (баг вызывающего / миграция / ручной JSON) запись с own-свойством `id: ''` и валидным `moduleId`.
2. Администратор ставит модуль с тем же id → план говорит `installable: true`, конфликтов по id/short-name нет (prefix/permissions могут сработать отдельно).
3. Последующая установка/хост ловит дубль уже после «зелёного» плана.
**Уверенность:** подтверждено (локальная симуляция mirror-логики: `{id:'', moduleId:'ru.krona.staff'}` → validation OK, `duplicateModuleIdCount=0`; только `{moduleId:'ru.krona.staff'}` → count=1; `{id:'ru.krona.staff', moduleId:'ru.krona.other'}` → count=1 по `id`)
**Severity:** средняя (нужна аномальная запись с пустым `id`; штатный `ModuleMountTable` с непустым `id` не бьётся; но это внутренняя рассинхронизация одного и того же файла, ложный «можно ставить»)

### 2. Низкая — `buildScopedSelectQuery` читает поля spec по цепочке прототипа без own-property

**Суть:** после проверки «это объект» поля (`tenantColumn`, `table`, `columns`, `allowedColumns`, `whereEquals`, …) читаются обычным доступом без `Object.hasOwn` / `hasOwnProperty.call`. Из-за этого:
1. `Object.create({ tenantColumn, table, columns, allowedColumns })` с пустыми own-полями проходит и собирает SQL по унаследованным значениям.
2. После отравления `Object.prototype` теми же ключами даже литерал `{}` проходит ранние проверки и уходит в `buildSelectQuery` / `buildTenantScope`.
Контраст: `migrateEntityRecord` и `buildModuleInstallPlan` в том же мерже для входа используют own-only.
**Место:** `packages/db/src/scoped-select.ts` ~29–69
**Сценарий отказа:** gadget отравления прототипа или объект с неожиданным прототипом → scoped SELECT собирается не из own-полей вызова, а из прототипа (арендатор/`table` чужие). Значения колонок всё равно проходят allowlist/`quoteIdentifier` нижележащих кирпичей.
**Уверенность:** подтверждено (симуляция mirror-чтения: `Object.create(proto)` и `{}` после pollution → принимают `tenant_id`/`users` с прототипа)
**Severity:** низкая (нужен pollution gadget или странный прототип; тот же класс, что у прошлых аудитов `buildTenantScope` / `buildModuleRegistryEvent`)

### 3. Низкая — `buildScopedSelectQuery` вызывает `buildTenantScope`, но SQL-условие арендатора берёт из `buildWhereEquals`

**Суть:** FND-DB-9 требует собирать условие арендатора через `buildTenantScope`, а остальное — через `buildSelectQuery`/составные части. Реализация вызывает `buildTenantScope` только как валидатор (результат `.clause` отбрасывается), затем препендит `tenantColumn` в `whereEquals` и отдаёт сборку `buildSelectQuery` → фактически предикат арендатора идёт через `buildWhereEquals`. Сегодня формы совпадают (`"col" = $1` + `quoteIdentifier`), тесты зелёные на ожидаемом SQL; при будущем расхождении формата `buildTenantScope` (каст, иной плейсхолдер, доп. предикат) scoped-select его не унаследует.
**Место:** `packages/db/src/scoped-select.ts` ~48–70
**Сценарий отказа:** изменение контракта/формата `buildTenantScope` без правок `scoped-select` → «обязательный арендатор» формально вызывается, но SQL остаётся на старом пути `whereEquals`.
**Уверенность:** подозрение (поведение сейчас эквивалентно тестам; нарушение — композиционное относительно текста FND-DB-9 §1)
**Severity:** низкая (нет текущей дырки в изоляции; риск расхождения при эволюции кирпича)

## Проверенные области — чисто / закрыто

### Деньги / bigint

- `migrateEntityRecord` переносит money/integer как есть; тесты держат bigint выше `Number.MAX_SAFE_INTEGER` без `Number`/`parseFloat`/`toFixed`.
- Смена типа → `losses` + исключение из `values`, без coercion (явно в ТЗ и тестах).
- Повторная проверка carried **намеренно** не делается (FND-CORE-4 §6) — это работа `validateEntityRecord`; number на money-пути в runtime возможен только если уже лежал в записи (контракт типов `string|bigint|boolean` при этом не enforced) — не регрессия мержа.
- В `module-install-plan` / `scoped-select` денежных путей нет (`count` — число конфликтов/прав, не деньги).

### Изоляция / SQL / RLS / секреты / XSS

- `buildScopedSelectQuery`: `tenantColumn` обязателен; дубль в `whereEquals` отвергается; WHERE всегда с арендатором первым (`$1`); идентификаторы через `quoteIdentifier` / allowlist нижележащих кирпичей. Секретов в code-diff нет (в тестах фиктивные `secret` / `classifiedsecret*` — проверяют, что имена не текут в conflict JSON).
- XSS/HTML/UI в diff нет.
- `buildModuleInstallPlan` — чистый расчёт, ничего не монтирует; конфликты только `{kind,count}` без имён.

### Локали / TZ хоста

- Сортировки `conflicts` / `losses` / `carried` / `requiresValue` через `<`/`>`, не `localeCompare`; тесты на ASCII vs locale.
- `Date.now` / `new Date` / `toLocale*` в новых исходниках нет; тесты install-plan явно шпионят отсутствие Date.

### Вакуумные тесты / регрессии

- Три набора тестов плотные: exact `{field,reason}`, tenant SQL/`parameterOrder`, bigint money, freeze, non-mutation, conflict aggregation+sort.
- `not.toThrow()` рядом с проверкой `Result` — не вакуум.
- `skip` / `it.fails` / `xit` / пустые `catch` в новых тестах не найдены.
- Шаг 0 API-16: единый `MODULE_ID_RE` из `module-permissions` — дубликат в `module-registry-event` убран; замечаний нет.

### Прочее по `migrateEntityRecord`

- Own-only обход `values`, проброс ошибок `diffEntitySchema`, `safe` iff пустые `losses` и `requiresValue`, deepFreeze, игнор ключей вне схем — по ТЗ, замечаний нет.
