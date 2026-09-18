# Post-merge audit — grok — 7bbf0659

- **Аналитик:** grok
- **Диапазон:** `8a79e3efa20ec5fb99bb12b2d108ac53cb0c050c..7bbf0659dfd5230b7daaa9fd7945faac83fb2e93`
- **Короткий SHA:** `7bbf0659`
- **Merge tip:** `7bbf0659` — Merge PR #696 (замечание приёмки FND-API-75, docs); в диапазоне также #695 FND-API-74 (установка модуля / реестр / пересылка), #694 ADM-7 (настройки модуля в кабинете)
- **Объём diff:** 22 files, +3962/−176 (`apps/api` `modules.ts` + маршруты `/modules*` + Caddyfile + `modules.test.ts`; `apps/admin` `module-settings/**` + RouteView/Sidebar/i18n + `ModuleSettingsScreen.test.tsx`; pair docs)
- **Дата:** 2026-09-19 (Asia/Novosibirsk / UTC+7)
- **Инструменты:** ручной разбор `git diff $FROM..$TO`; чтение `ModulesService`, `createApiServer` module-dispatch ветки, `parseModuleServiceUrl`, `buildInstalledModuleUpsert`/`buildScopedUpsertQuery`, `ModuleSettingsScreen`/`module-settings-api-client`/`i18n`, тесты modules + ModuleSettingsScreen; `rg` по dangerouslySetInnerHTML / skip / it.fails / parseFloat / Number / sql.replace. Vitest в worktree не гонялся — выводы по статике и diff.

До собственных выводов audit-отчёты других аналитиков (`agents/agy-analitiks`, `agents/codex*`, `agents/analyst`) не читались. Prior grok audits — только как образец формата.

## Находки

### 1. Средняя — FND-API-74: fallback `resolveRoute` в `createApiServer` обходит проверку прав модуля

**Суть:** Раньше диспетчер всегда звал `moduleHost.handle(pathname, requiredPermissions, grantedPermissions)` (внутри — `resolveModuleRequest` → forbidden/not_found/proceed). В этом мерже добавлена ветка: если у хоста нет `handle`, но есть `resolveRoute`, маршрут берётся **без** передачи `permArg` / `grantedPermissions`. Исход `proceed` сразу уходит в `forwardRequestToModule` / stub 200. Продакшен-`createModuleHost` всегда кладёт `handle`, но серверный код теперь принимает неполный host и **не** применяет уже посчитанные required/granted permissions. Интеграционные тесты раздела «Пересылка» как раз подставляют mock **только** с `resolveRoute` и не проверяют отказ по правам — вакуум на новом пути.
**Место:** `apps/api/src/server.ts` ~966–989 (ветка `resolveRoute`); контраст с `handle` ~968–975 и `apps/api/src/module-host.ts` ~188–231; тесты `apps/api/tests/modules.test.ts` ~1078–1108, ~1130–1162.
**Сценарий отказа:** любой `moduleHost` без `handle` (кастомный/частичный/ошибочный double) с `resolveRoute → { kind: 'proceed' }` — аутентифицированный пользователь без module permissions получает пересылку на `service_url` enabled-модуля. На дефолтном host риск низкий; дефект — в новом серверном контракте + тестах, которые его закрепляют.
**Уверенность:** подтверждено (код ветки + тесты без authz assert)
**Severity:** средняя

### 2. Низкая — FND-API-74: выключенный / не-enabled модуль на смонтированном префиксе отвечает 200 `ok` вместо 404/503

**Суть:** При `modulesService.resolveServiceUrl` → `undefined` (state ≠ `enabled` или нет записи) и отсутствии `moduleAddressResolver` сервер не пересылает (хорошо), но падает в fallback `sendJson(200, { status: 'ok', module_id, rest })`. Тест «не пересылает… disabled» явно ожидает `status === 200` и `module_id === 'ru.krona.crm'`. Клиент видит успех и узнаёт, что префикс занят модулем, хотя служба выключена.
**Место:** `apps/api/src/server.ts` ~1055–1083; `ModulesService.resolveServiceUrl` ~505–509; тест `apps/api/tests/modules.test.ts` ~1111–1162.
**Сценарий отказа:** модуль `disabled` / только `installed`, префикс всё ещё в mount table → GET на `/api/v1/crm/...` даёт 200 ok без тела модуля; мониторинг/клиент считают маршрут живым.
**Уверенность:** подтверждено
**Severity:** низкая

### 3. Низкая — ADM-7: `collectDraft` кладёт integer через `Number(trimmed)` (потеря точности > MAX_SAFE_INTEGER)

**Суть:** Целое проходит `/^-?\d+$/`, затем `Number(trimmed)`. Для значений за `Number.MAX_SAFE_INTEGER` IEEE-двойка округляет; в JSON уйдёт уже искажённое число. Чеклист пост-мерж аудита отдельно требует ловить значения за safe integer на числовых путях (в т.ч. если модуль объявит integer под крупные счётчики/минорные единицы).
**Место:** `apps/admin/src/module-settings/ModuleSettingsScreen.tsx` ~81, ~138–142.
**Сценарий отказа:** схема модуля с integer-полем; пользователь вводит `9007199254740993` → на сервер уходит `9007199254740992` (или иное округление) без `invalidInteger`.
**Уверенность:** подтверждено (код); влияние — подозрение (зависит от схем манифестов)
**Severity:** низкая

### 4. Низкая — ADM-7 тесты: stub fetch не фиксирует Authorization

**Суть:** Тот же класс вакуума, что ADM-5/ADM-6: `RecordedCall` хранит `method/path/body`, headers не пишутся; ни один кейс не читает `Authorization`. Клиент через `getAccessToken` Bearer ставит; регрессия «забыли headers на GET schema/values или PUT save» UI-тестами не ловится.
**Место:** `apps/admin/tests/ModuleSettingsScreen.test.tsx` ~73–106 (`RecordedCall` / `createStubFetch`); клиенты `module-settings-api-client.ts` / `modules-api-client.ts` (Bearer в headers).
**Сценарий отказа:** правка getJson/postJson убирает Bearer только на settings save — тесты зелёные (path/body на месте), в проде — 401.
**Уверенность:** подтверждено
**Severity:** низкая

### 5. Низкая — FND-API-74: хрупкая строковая перестановка колонок SQL после `buildInstalledModuleUpsert`

**Суть:** После успешного билдера `install` и `setState` делают `sql.replace` первых двух имён колонок `"tenant_id", "id"` → `"id", "tenant_id"` и меняют местами первые два values. При текущем `buildScopedUpsertQuery` (`allColumns = [tenantColumn, ...columns]`) это семантически эквивалентный no-op, но завязан на точный префикс текста SQL. Смена порядка в scoped upsert / кавычек / whitespace → ветка молча перестанет срабатывать или (при правке только одной стороны) разъедет binding.
**Место:** `apps/api/src/modules.ts` ~321–331 и ~417–429; билдер `packages/db/src/scoped-write.ts` ~547–551.
**Сценарий отказа:** рефакторинг `buildScopedUpsertQuery` меняет порядок/форматирование INSERT — сервису нужна уже не эта хирургия; либо будущая правка replace без swap values → `id`/`tenant_id` перепутаны в INSERT.
**Уверенность:** подтверждено (код); поломка — подозрение до смены билдера
**Severity:** низкая (гигиена / хрупкость)

## Проверенные области — чисто / закрыто

### Деньги / bigint

- В API-диапазоне нет money/`parseFloat`/`toFixed`. ADM-7 integer settings — не money-path платформы; единственный числовой риск зафиксирован в находке #3.

### Изоляция арендаторов / RLS / SQL / секреты

- Все запросы `ModulesService` через `buildInstalledModulesSelect` / `Select` / `Upsert` / `Delete` с `tenant_id` из `getRequestContext()`; параметризованные values.
- `install` гоняет `parseModuleServiceUrl` до записи (отсев path/userinfo/query/non-http) — закрывает класс «service_url без parse» из audit-0e9b8584 для этого входа. Link-local/private по-прежнему допускаются парсером (дизайн внутренних модулей); в этом diff парсер не менялся — отдельно не завожу.
- `ON CONFLICT (tenant_id, module_id)`; default `updateColumns` исключает `id`/`created_at`; `setState` явно `updateColumns: ['state']`.
- `duplicate_module_id` через `buildModuleInstallPlan` → 409 conflicts.
- Мутации install/state/remove: `requireTenantOwner` (404 при отказе); list: `requireSettingsRead`. Секретов в diff нет. Caddy: добавлен `/modules /modules/*`.

### XSS / UI (ADM-7)

- Нет `dangerouslySetInnerHTML` / `innerHTML` в `module-settings/`.
- `field.label` / ошибки / имена модулей — React text / Input `label` (экранирование React).
- JSON settings: `JSON.parse` в draft → значение объектом в API; UI не вставляет HTML.

### Локали

- `moduleSettingsRu` / `moduleSettingsEn`: листья совпадают (title…resetError, modules.*, settings.*, states.*).
- Нет `toLocale*` / host-TZ в новом UI-коде.

### Регрессии / вакуум

- В новых тестах диапазона нет `skip` / `it.fails` / `describe.skip` / `todo`.
- Порчи installable/parse URL/state покрыты reject-кейсами.
- Вакуум: resolveRoute-путь без authz (#1) и headers stub (#4); disabled→200 закреплён тестом (#2).

## Передача ревьюеру (handoff)

| Поле | Значение |
|------|----------|
| Ветка отчёта | `grok/audit-7bbf0659` (только этот md; **без PR**) |
| Путь отчёта | `agents/grok/done/audit-7bbf0659.md` |
| Код приложения | **не менялся** этим аудитом |
| Рекомендуемые follow-up | (1) Убрать `resolveRoute`-fallback или после него вызывать тот же authz, что `handle`/`resolveModuleRequest`; тесты диспетча — на полном host с `handle` + кейс forbidden. (2) Нет адреса / не-enabled → 404 (или 503), не 200 ok. (3) Integer: BigInt/string или отказ при `!Number.isSafeInteger`. (4) Stub: писать headers + assert Bearer. (5) Убрать SQL string-surgery — править порядок в билдере/consumers явно. |
| Prior | audit-0e9b8584 (service_url без parse / link-local / maxResponseBytes) — здесь parse на install есть; link-local в парсере без изменений. audit-8a79e3ef #3 — тот же класс vacuum headers, теперь ADM-7. |

## Итог

| Severity   | Подтверждено | Подозрение |
|------------|--------------|------------|
| критическая| 0            | 0          |
| высокая    | 0            | 0          |
| средняя    | 1            | 0          |
| низкая     | 4            | 0          |
| info       | 0            | 0          |

Код приложения не менялся. PR не открывался.
