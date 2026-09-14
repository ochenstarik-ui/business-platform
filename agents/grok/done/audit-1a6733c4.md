# Post-merge audit — grok — 1a6733c4

- **Аналитик:** grok
- **Диапазон:** `f62f5ce91844f8ec5e11cf7a6b63d7d98210780e..1a6733c45c7aa40893ed8c0cef9dc55b77f06771`
- **Короткий SHA:** `1a6733c4`
- **Merge tip:** 1a6733c — FND-CORE-12 freeze shared constants (#333); в диапазоне также FND-API-21 module access (#330), FND-DB-15 one unique + boolean after (#331), FND-DB-16 / FND-API-23 task docs + README (#332)
- **Объём diff:** `apps/api/src/{module-host,server}.ts` + тесты; `packages/db/src/scoped-select.ts` + тесты; `packages/core/src/{audit-trail,data-import,outbox,validation}.ts` + freeze-тесты; docs/agents (skim)
- **Дата:** 2026-09-14 (UTC+7)
- **Инструменты:** ручной разбор `git diff $FROM..$TO` по `apps/**`/`packages/**`; статический разбор тестов на skip/fails/todo; `vitest`/node_modules в worktree отсутствуют — выводы по diff и статике

До собственных выводов отчёты других аналитиков (`agents/agy-analitiks/done`, `agents/codex*/done`) не читались.

## Находки

### 1. Средняя — `requiredPermissionFor` берёт только лексикографически первое право модуля на весь префикс

**Суть:** FND-API-21 корректно переносит модульные маршруты за Bearer-аутентификацию и передаёт в `handle` вычисленные `requiredPermission` / `grantedPermissions`. Но `requiredPermissionFor` после match по `apiPrefix` фильтрует реестр по `moduleId` и возвращает **`modulePerms[0]?.permission`**. Реестр прав глобально отсортирован по `permission` ↑ (`buildModulePermissionRegistry`), поэтому «первое» = лексикографически наименьшее среди прав модуля. Все пути под префиксом модуля требуют одно и то же право; более «сильные» права с большим именем (`users.write` при наличии `users.read`) **не** становятся гейтом. Обратная сторона: актор только с `users.write` без `users.read` получит 404 даже на write-пути.
**Место:** `apps/api/src/module-host.ts` ~179–184 (`modulePerms[0]?.permission`); сортировка реестра — `apps/api/src/module-permissions.ts` ~122–127
**Сценарий отказа:** модуль `ru.krona.users` с `permissions: ['users.read', 'users.write']` → `requiredPermissionFor('/api/v1/users/…')` = `users.read`; вызывающий только с `users.read` получает `proceed` на любой путь под `/api/v1/users` (включая мутации), пока модульный handler сам не ужесточит проверку. До появления per-route/method ACL это единый coarse-gate для всего префикса.
**Уверенность:** подтверждено (код tip + порядок сортировки реестра; в тестах FND-API-21 модули в основном с одним правом, мутационно-чувствительного кейса multi-permission нет)
**Severity:** средняя

### 2. Низкая — fallback `resolveModuleRequiredPermission` игнорирует pathname

**Суть:** экспортированная `resolveModuleRequiredPermission` при отсутствии `requiredPermissionFor` и наличии `registry`/`permissionRegistry` возвращает **первое** `permission` из всего реестра, без сопоставления с путём/модулем. Рабочий путь сервера вызывает `moduleHost.requiredPermissionFor(pathname)` напрямую (у `createModuleHost` метод есть), поэтому на штатном host это мёртвый fallback. Риск — тесты/кастомные host-заглушки только с `registry`, либо будущий вызов helper’а как «источника правды».
**Место:** `apps/api/src/server.ts` ~357–379 (цикл по `reg.permissions` без match pathname); call-site ~580–583 предпочитает `requiredPermissionFor`
**Сценарий отказа:** host-stub `{ registry }` без `requiredPermissionFor` → любой модульный путь получает одно и то же «первое» право реестра (или, при иной ветке, `undefined` и фактически открытый dispatch при `requiredPermission === undefined` в `resolveModuleRequest`).
**Уверенность:** подтверждено (чтение tip `server.ts`)
**Severity:** низкая

## Проверенные области — чисто / закрыто

### Деньги / bigint

- В code diff нет денежной арифметики на путях money/qty/charts. `Number.parseInt` в `server.ts` — только Content-Length / PORT / REDIS_PORT. Freeze в core не трогает money-схемы; в `validation.test.ts` по-прежнему `moneyTransportSchema` с `amount_minor` → `bigint`. `parseFloat` / `toFixed` на изменённых money-путях нет.

### Изоляция арендаторов / RLS / SQL / секреты / XSS

- **FND-API-21:** модульная ветка перенесена **после** `bearerToken` + `sessions.authenticate` внутрь `runWithRequestContext` — устранена дыра «модуль без токена». Отказ по правам → 404 `{ status: 'not_found' }` (через `forbidden`→404 в `module-http`), без утечки `reason`/`moduleId` в теле. `deniedPermissions` вычитаются из granted. Closed decision для `permissions: []`: sentinel `${moduleId}.:denied` + доп. блок в `handle` на dispatch. `moduleId` убран из proceed-тела (остался `module_id`).
- **FND-DB-15:** tenant-scope и soft-delete сохранены; `after` только `boolean`; уникальность только через `uniqueKey` (алиасы `uniqueColumn` / `isLastKeyUnique` / `uniqueColumns` удалены и отвергаются тестами). Колонки по-прежнему через whitelist + `quoteIdentifier` / `quoteQualifiedIdentifier`; cursor-значения — плейсхолдеры. Чтение полей через `hasOwn` (prototype-safe).
- SQL-инъекций, секретов в diff, HTML/XSS-поверхностей нет.

### Локали / хост

- UI-строк / i18n-ключей в code diff нет. Сортировка прав — `<`/`>`, без `localeCompare`. TZ/locale хоста не используются.

### Object.freeze (FND-CORE-12)

- `DEFAULT_PARSE_LIMITS`, `DEFAULT_IMPORT_LIMITS`, `DEFAULT_RETRY_POLICY`, `FIELD_ABSENT` обёрнуты в `Object.freeze`; объекты плоские (глубокая заморозка не требуется). Добавлены mutation-тесты в соответствующих `packages/core/tests/*`.

### Регрессии и вакуум

- В затронутых тестах (`module-host.test.ts`, `server.test.ts` FND-API-21 suite, `scoped-select.test.ts`, core freeze suites) **нет** `skip` / `it.fails` / `todo` / `xit` / `describe.skip` / `.only` (статический `rg`).
- Покрытие FND-DB-15: invalid `after` types, removed uniqueness aliases → `last_key_not_unique`, conflicts with offset — выглядит мутационно-чувствительным.
- Покрытие FND-API-21: 401 без/с плохим токеном, spy на granted, 404 indistinguishability, empty permissions closed, `deniedPermissions`, snake_case proceed body.
- Локальный прогон vitest **не выполнен** (нет `node_modules`/vitest в worktree); опираться на гейт мержа / статику.

### Прочее (не дефект / зафиксировано спекой)

- `registry` объявлен в интерфейсе `ModuleHost` как optional, но `createModuleHost` не кладёт его на frozen-объект — права идут через замыкание / `requiredPermissionFor` (и `this.registry` для spy-host). Согласовано с REVIEW-FINDING; отдельный follow-up на публикацию `registry` возможен, не блокер.
- `findMountedModule` — first-match по порядку таблицы; `buildModuleMountTable` сортирует по длине prefix desc → согласовано с longest-prefix в `matchModuleRoute` для штатных таблиц. Префикс `/` в mount table отвергается (`invalid_prefix`).
- Docs/agents (#332) и README вне runtime-поверхности.

## Передача ревьюеру (handoff)

| Поле | Значение |
|------|----------|
| Ветка отчёта | `grok/audit-1a6733c4` (только этот md; **без PR**) |
| Путь отчёта | `agents/grok/done/audit-1a6733c4.md` |
| Код приложения | **не менялся** этим аудитом |
| Рекомендуемые follow-up | (1) явная политика ACL: per-route/method permission map **или** «любое из прав модуля» / «все права модуля» вместо `modulePerms[0]`; тест на multi-permission (`read`+`write`). (2) либо удалить/починить pathname-blind fallback в `resolveModuleRequiredPermission`, либо всегда требовать `requiredPermissionFor`. (3) опционально опубликовать `registry` на `ModuleHost` для единого контракта. |
| Prior | n/a для этого диапазона |

## Итог

| Severity   | Подтверждено | Подозрение |
|------------|--------------|------------|
| критическая| 0            | 0          |
| высокая    | 0            | 0          |
| средняя    | 1            | 0          |
| низкая     | 1            | 0          |

Код приложения не менялся. PR не открывался.
