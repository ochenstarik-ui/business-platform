# Post-merge audit — grok — 55d0841b

- **Аналитик:** grok
- **Диапазон:** `13a485e841cf1c0a643c8d4749e28c09db501fdf..55d0841b26217854857414f2fa883f8490507080`
- **Короткий SHA:** `55d0841b`
- **Merge tip:** 55d0841 — Merge PR #362 `chore(agents): дополнение 2 к FND-API-27`; в диапазоне код-мержи FND-API-24 (#359, requiredPermissions / все права модуля) и FND-API-28 (#361, isolation-test repeatable), плюс docs/dispatch
- **Объём diff (apps/):** `apps/api/src/db/isolation-test.ts`, `apps/api/src/module-host.ts`, `apps/api/src/module-request.ts`, `apps/api/src/server.ts`; `apps/api/tests/module-host.test.ts`, `apps/api/tests/module-request.test.ts`, `apps/api/tests/server.test.ts`
- **Дата:** 2026-09-15 (Asia/Novosibirsk / UTC+7)
- **Инструменты:** разбор `/tmp/audit-55d0841b-src.diff` + `/tmp/audit-55d0841b-tests.diff`; чтение изменённых src; focused vitest `module-request` + `module-host` (176 ok) и `server.test` (54 ok). Чужие audit-отчёты (`agy-analitiks` / `codex`) до выводов не читались. Prior grok audits — только как образец формата.

## Находки

### 1. Низкая — `host.handle(path, undefined, …)` обходит permission-гейт через пустой registry

**Суть:** FND-API-24 на HTTP-пути требует **все** объявленные права модуля (`requiredPermissionsFor` → массив → AND в `resolveModuleRequest`). Но `ModuleHost.handle` при `requiredPermissions === undefined` подменяет живой registry на `Object.freeze({ permissions: [] })` и не передаёт `requiredPermissions` в `resolveModuleRequest`. Ветка «omit + пустой registry» видит `modulePerms.length === 0` и делает **dispatch** без проверки grants. Это закреплено тестом `proceeds when requiredPermission is undefined` (`module-host.test.ts` ~633–644: `/api/v1/users/public`, grants `[]` → `proceed`). Прямой вызов `resolveModuleRequest` без поля даёт более мягкий **OR** (`hasAny`), а не AND — тоже слабее контракта FND-API-24, но на production server не используется: `createApiServer` всегда передаёт результат `requiredPermissionsFor` (массив / `null` / `undefined` только для unmatched → дальше `not_found` по mount).
**Место:** `apps/api/src/module-host.ts` ~223 (подмена registry), ~213–228; `apps/api/src/module-request.ts` ~118–148 (`hasAny` / empty→dispatch); тест `apps/api/tests/module-host.test.ts` ~633.
**Сценарий отказа:** внутренний/будущий caller вызывает `host.handle(mountedPath, undefined, grants)` минуя `requiredPermissionsFor` → модуль обслуживается без прав. HTTP-гейт при корректном server.ts не затронут.
**Уверенность:** подтверждено (код + проходящий тест; vitest зелёный)
**Severity:** низкая

## Проверенные области — чисто / закрыто

### Деньги / bigint

- В code diff нет денежной арифметики / `parseFloat` / `toFixed` / `Number(...)` на money-путях. В `isolation-test.ts` INSERT `order_lines` по-прежнему с целочисленными литералами `1, 1, 1, 0, 1, 0, 1` (миноры), без float.

### Изоляция арендаторов / RLS / SQL / секреты / XSS

- **FND-API-28:** scoped self-cleanup перед seed — DELETE только по известным ULID константам и `tenant_id IN (A,B)`; порядок FK-safe. Интерполяция в `--command` — те же compile-time константы, что и прежние INSERT (не user input). `crossTenantOrderLineId` / `rolledBackAuditId` вынесены в consts — поведение кросс-tenant FK / rollback audit без регрессии по смыслу.
- Catch-блоки isolation: ожидаемый `23503` / `ConflictError` / `force rollback` — иначе rethrow; не вакуум.
- Тестовые cursor-secret строки (`*-isolation-cursor-secret-at-least-32-bytes`) — фикстуры, не прод-секреты; в diff не добавлялись новые credentials.
- **FND-API-24:** старое поле `requiredPermission` жёстко отвергается (`invalid_type`); stolen-permission (permission чужого moduleId) → forbidden; empty/`null` → closed 404; deniedPermissions на сессии вычитаются до AND-гейта (покрыто server.test).
- XSS/HTML-поверхностей в diff нет (JSON API).

### Локали / хост

- UI-строк / пар ru/en в code diff нет. `locale: 'en-US'` только в моке сессии server.test — не зависимость от TZ/locale хоста. Сравнения прав — точное `includes` по строкам, без `localeCompare`.

### Регрессии и вакуум

- Смысл FND-API-24 закрыт тестами: один / два / три permission, reverse manifest order, only-first / only-second alphabetically → 404; оба → proceed; zero declared → null + 404. Vitest: module-request+host 176, server 54 — все зелёные.
- В изменённых тест-файлах нет `skip` / `it.fails` / `todo` / `xit` / `describe.skip` / `.only` (статический разбор).
- Известное ограничение (задокументировано в interface): гейт на весь api_prefix модуля, без различения route/method — by design FND-API-24, не дефект diff.
- Alias `resolveModuleRequiredPermissions = resolveModuleRequiredPermission` — совместимость имени; битых ссылок на `requiredPermissionFor` в `apps/` после переименования нет (только тесты/новый API).

### Docs / inbox в диапазоне (вторично)

- Dispatch/дополнения FND-API-27, перенос FND-API-24/28 done — не предмет code-audit.

## Передача ревьюеру (handoff)

1. Находка 1 — опционально: запретить `undefined` в `handle` (всегда требовать результат `requiredPermissionsFor`) или не подменять registry пустым; обновить/удалить тест «proceeds when … undefined». Иначе accepted residual для non-HTTP callers.
2. FND-API-24 (AND всех прав, без sort-order bias) и FND-API-28 (scoped wipe) с точки зрения этого SHA замечаний по HTTP/isolation нет.
3. Триаж после сбора панели; код не менялся.
