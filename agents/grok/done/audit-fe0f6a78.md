# Post-merge audit — grok — fe0f6a78

- **Аналитик:** grok
- **Диапазон:** `bf024b245beb3e3b09f325ab3c40571a4340786a..fe0f6a786fc271b3d1400983d14c384469728718`
- **Короткий SHA:** `fe0f6a78`
- **Merge tip:** fe0f6a7 — Merge PR #319 `chore(agents): раздать grok задачу FND-CORE-10`; в диапазоне также влиты FND-API-20 (`moduleHost` в `createApiServer`), FND-DB-13 (`tenantColumn` в `buildCountQuery`), FND-CORE-9 (docs), диспетчи FND-API-21 / FND-DB-14 / FND-CORE-8-AMEND / FND-CORE-10
- **Объём diff (apps/ + packages/):** `apps/api/src/server.ts` + `apps/api/tests/server.test.ts`; `packages/db/src/count-query.ts` + `packages/db/tests/count-query.test.ts`
- **Дата:** 2026-09-14 (Asia/Novosibirsk / UTC+7)
- **Инструменты:** ручной разбор `git diff $FROM..$TO` по двум код-фичам; чтение `module-host` / `module-http` / `tenant-scope` / `module-request` для контекста вызовов; сверка с `agents/pair3/done/FND-API-20-wire-host.md` и `agents/pair3/coder-inbox/FND-API-21-module-access.md` (спека в том же диапазоне, не audit-отчёты чужих аналитиков); `npm test`/`vitest` в worktree не стартовал (нет локального vitest/node_modules) — выводы по diff и статике

До собственных выводов audit-отчёты других аналитиков (`agents/agy-analitiks/done`, `agents/codex*/done`) не читались. Prior grok audits — только как образец формата.

## Находки

### 1. Высокая — модульная ветка до Bearer: маршруты модуля без сессии и без прав

**Суть:** FND-API-20 подключает `options.moduleHost` сразу после `requireJsonAccept` и **до** разбора `Authorization` / `sessionService.authenticate` / `runWithRequestContext`. Для любого не-builtin пути вызывается `moduleHost.handle(pathname, undefined, [])`: требуемое право всегда `undefined`, выданные — пустой список. При `kind: 'proceed'` сервер отвечает `200` с `module_id`/`rest` любому клиенту без токена. Пока реальных модулей нет, дыра «бумажная», но инвариант доступа ядра (`/contacts` → `401` без Bearer) для модульных префиксов уже сломан. В том же диапазоне постановщик уже выложил `FND-API-21` с тем же диагнозом — это подтверждает дефект влитого кода, а не снимает его с аудита FND-API-20.
**Место:** `apps/api/src/server.ts` ~392–490 (ветка `moduleHost` до login/session); ~425 (`handle(pathname, undefined, [])`); ~472–478 (`proceed` → 200). Тесты `apps/api/tests/server.test.ts` ~73–102 (`requestWithHost` всегда подставляет Bearer) и ~613–644 (позитивы без кейса «без токена → 401»).
**Сценарий отказа:** после установки любого enabled-модуля анонимный `GET /api/v1/<prefix>/…` получает `200` (или `503`/`404` от хоста) без сессии; реестр прав хоста не спрашивается; арендатор в контекст не попадает.
**Уверенность:** подтверждено (код + тесты + FND-API-21 в том же диапазоне)
**Severity:** высокая

### 2. Низкая — тело `proceed` дублирует `module_id` и `moduleId`; тест ловит только `status`

**Суть:** ответ при `outcome.kind === 'proceed'` отдаёт один и тот же идентификатор под двумя именами (`module_id` и `moduleId`). Позитивные тесты проверяют лишь `expect(body.status).toBe('ok')` — зелёные при любых лишних полях. Два контракта на одно поле потом нельзя убрать без ломающего изменения; вакуум маскирует удвоение.
**Место:** `apps/api/src/server.ts` ~472–478; `apps/api/tests/server.test.ts` ~623–643.
**Сценарий отказа:** клиенты начинают зависеть от camelCase `moduleId`, а ядро везде в snake_case (`request_id`) — расхождение API; ослабленная проверка не ловит регресс формы тела.
**Уверенность:** подтверждено (код + тесты; FND-API-21 тоже фиксирует)
**Severity:** низкая

### 3. Низкая — вакуум в негативных тестах count-query: OR-списки `field`/`reason`

**Суть:** хелпер `assertValidationError` по-прежнему принимает массивы ожидаемых `field`/`reason` и проверяет `toContain`. Новые кейсы FND-DB-13 в основном точные, но старые/смежные негативы (allowedColumns type, whereEquals not allowed и т.п.) остаются зелёными при любом из перечисленных кодов.
**Место:** `packages/db/tests/count-query.test.ts` ~26–57 (хелпер); примеры OR ~407–420, ~1042–1054, ~1138–1254.
**Сценарий отказа:** регрессия меняет точный `{field,reason}` на соседний из списка — гейт зелёный, вызывающий код по точному коду ломается незаметно.
**Уверенность:** подтверждено (статический разбор тестов; carry-forward с audit-9e367d21)
**Severity:** низкая

## Проверенные области — чисто / закрыто

### Деньги / bigint

- В code diff нет денежной арифметики, qty, `parseFloat` / `Number(...)` на money-путях / `toFixed`. `Number.parseInt` на `Content-Length` и счётчик байт тела — лимиты размера, не money.

### Изоляция арендаторов / RLS / SQL / секреты / XSS

- **FND-DB-13 count-query:** `tenantColumn` обязателен (trim/empty → `required`); должен быть в `allowedColumns`; `buildTenantScope` всегда первым в WHERE (`$1`); `whereEquals` стартует с `$2`; дубль tenant в `whereEquals` → `tenant_column_duplicated`; soft-delete `IS NULL` по умолчанию; идентификаторы через `quoteIdentifier` / `quoteQualifiedIdentifier`. Инвариант «нет COUNT SQL без арендатора» закрыт — находка высокой severity из audit-9e367d21 по FND-DB-12 снята этим мержем.
- **FND-API-20:** quoting/SQL нет. Внутренний `reason` (`module_disabled` / `module_failed`) снимается с тела ответа перед `sendJson`; в журнал при 503 допускается — по спеке. Секретов/credentials в code diff нет. HTML/XSS-поверхностей нет (JSON). **Доступ/арендатор на модульном пути отсутствует** — см. находку 1.
- Builtin-приоритет через `isBuiltinRoute` (exact + prefix `/…/`) закрывает подмену ядра модулем с тем же префиксом — тесты на `/contacts` и `/health` есть.

### Локали / хост

- Diff не добавляет UI-строк / `localeCompare` / зависимости от TZ хоста. Тестовый `locale: 'en-US'` в моке сессии — фикстура.

### Регрессии и вакуум

- В изменённых тест-файлах нет `skip` / `it.fails` / `todo` / `xit` / `describe.skip` / `.only` (статический разбор).
- FND-API-20: без `moduleHost` поведение ядра не меняется; 413 по `MAX_BODY_BYTES` на модульном пути; security headers / `x-request-id` применяются до ветки хоста.
- Тело модульного запроса только дренируется по лимиту (в `handle` уходит `undefined`) — осознанный stub wire-host, не парсинг JSON.
- Широкий `catch` в модульной IIFE → `500 internal_error` без утечки стека.
- OR-vacuum в assertValidationError и слабый `status === 'ok'` на proceed — см. находки 2–3.
- Локальный прогон тестов в этом worktree не выполнен (нет vitest/node_modules); опираться на гейт мержа / статический разбор.

### Docs в диапазоне (вторично)

- `agents/pair3/coder-inbox/FND-API-21-module-access.md` — уже поставленная правка ровно на находки 1–2 (перенос за Bearer, права из реестра, одно имя `module_id`, точный `toEqual` тела).
- `agents/pair2/done/FND-DB-13-count-tenant.md` — закрытие обязательного арендатора в COUNT.
- Inbox FND-DB-14 / FND-CORE-10 / FND-CORE-8-AMEND — диспетч, не код этого аудита.

## Передача ревьюеру (handoff)

| Поле | Значение |
|------|----------|
| Ветка отчёта | `grok/audit-fe0f6a78` (только этот md; **без PR**) |
| Путь отчёта | `agents/grok/done/audit-fe0f6a78.md` |
| Код приложения | **не менялся** этим аудитом |
| Рекомендуемые follow-up | (1) Закрыть FND-API-21: модульная ветка после auth + права из реестра + контекст арендатора. (2) Одно поле `module_id` в proceed + `toEqual` всего тела. (3) Ужесточить оставшиеся OR-негативы count-query до одного `{field,reason}`. |
| Prior | audit-9e367d21: высокая по COUNT без tenant — **закрыта** FND-DB-13 в этом диапазоне |

## Итог

| Severity   | Подтверждено | Подозрение |
|------------|--------------|------------|
| критическая| 0            | 0          |
| высокая    | 1            | 0          |
| средняя    | 0            | 0          |
| низкая     | 2            | 0          |
| info       | 0            | 0          |

Код приложения не менялся. PR не открывался.
