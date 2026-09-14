# Post-merge audit — grok — 79a8e15d

- **Аналитик:** grok
- **Диапазон:** `1a6733c45c7aa40893ed8c0cef9dc55b77f06771..79a8e15d6a9abe2999e015d5db284ee6a76984ff`
- **Короткий SHA:** `79a8e15d`
- **Merge tip:** 79a8e15 — Merge PR #337 `refactor(api): убрать чёрный ход и волшебную строку из хоста модулей (FND-API-23)` (`pair3/no-back-doors`); в диапазоне также #336 FND-API-22 unwrap-once / ValidationError→422, #335 `npm ci`, архив аудита f62f5ce9, inbox FND-CORE-13
- **Объём diff (apps/ + CI):** `apps/api/src/{paging-unwrap,module-host,server,history,companies,contacts,dashboard,orders}.ts` + соответствующие тесты; `.github/workflows/validate.yml` (`npm install` → `npm ci`); agents docs/inbox/done (вне code-фокуса)
- **Дата:** 2026-09-14 (Asia/Novosibirsk / UTC+7)
- **Инструменты:** ручной разбор `git diff $FROM..$TO` в worktree `/home/box/krona/wt-grok-analyst`; чтение `paging-unwrap.ts`, `module-host.ts`, `history.ts`, фрагментов `server.ts`; сверка тестов FND-API-22 / FND-API-22-AMEND / FND-API-23; статический поиск `skip`/`it.fails`/секретов/float на money-пути в затронутых файлах. Локальный `vitest` в worktree не гонялся (нет гарантии `node_modules`) — выводы по diff и статике.

До собственных выводов audit-отчёты других аналитиков (`agents/agy-analitiks/done`, `agents/codex*/done`) не читались. Prior grok audits — только как образец формата.

## Находки

### 1. Низкая — `HistoryService.list` валидирует ULID у peek-строки (`limit+1`) до slice страницы

**Суть:** После выборки `LIMIT limit+1` добавлен цикл `for (const row of rows) assertUlid(row.id)` **до** `hasMore` / `pageRows = rows.slice(0, limit)`. Раньше `assertUlid` шёл только по `pageRows` в `map` (и `last.id as Ulid` уходил в `encodeCursor` без повторной проверки). Теперь битый `id` у **только** overflow-строки валит весь ответ `ValidationError`, хотя сама страница из `limit` валидных строк могла бы отдаться с `hasMore: true`. Тест FND-API-22-AMEND как раз кладёт `not-a-valid-ulid` во вторую строку при `limit: 1` и ждёт throw — поведение закреплено. Fail-closed разумен при порче `audit_log`, но клиент с тем же курсором получит устойчивый 422 и не продвинется по ленте, пока overflow-ряд не исправлен/не вытеснен.
**Место:** `apps/api/src/history.ts` ~137–145 (новый цикл), ~175 (`encodeCursor(assertUlid(last.id), …)`); тест `apps/api/tests/history.test.ts` («throws ValidationError when boundary id is invalid…»).
**Сценарий отказа:** страница N валидна, `(limit+1)`-я строка с не-ULID `id` → 422 на каждый запрос с тем же курсором; пагинация history «залипает».
**Уверенность:** подтверждено (код + тест)
**Severity:** низкая

### 2. Низкая — вакуумный край у теста boundary ULID в history

**Суть:** Новый кейс на невалидный ULID у boundary/overflow проверяет только `expect(caughtError).toBeInstanceOf(ValidationError)` — без `details.field` / `details.reason`, в отличие от параллельных AMEND-тестов в `companies` / `contacts` / `dashboard` / `paging-unwrap` (там exact `{ field, reason }`). Регрессия, подменившая контракт assert/unwrap без exact details, останется зелёной.
**Место:** `apps/api/tests/history.test.ts` (блок FND-API-22-AMEND, конец describe).
**Сценарий отказа:** ослабление контракта (другой `ValidationError` без field/reason) не ловится тестом.
**Уверенность:** подтверждено (текст теста)
**Severity:** низкая

## Проверенные области — чисто / закрыто

### Деньги / bigint

- Diff сервисов companies/contacts/dashboard/orders — только замена локального `unwrapPage` на импорт из `paging-unwrap.ts`; денежные пути и `bigint`/rational в этом диапазоне не менялись.
- Статический `Number(...)` в затронутых сервисах (лимиты/индексы/версии) — прежний; новых `parseFloat` / `toFixed` на money-пути в diff нет.

### Изоляция арендаторов / RLS / SQL / секреты / XSS

- Tenant scope в `HistoryService` SQL (`tenant_id = $1` + target) сохранён; курсорные параметры по-прежнему плейсхолдеры; `assertUlid(anchor.id)` вместо сырого `cursorId` в keyset — ужесточение, не ослабление.
- FND-API-23: убран чёрный ход `host.registry` / `this.registry` в `requiredPermissionFor`; `resolveModuleRequiredPermission` больше не читает подложенный `registry`/`permissionRegistry`; magic `moduleId.:denied` заменён на явный `null` + ранний `handle(..., null, …)` → 404 `not_found` (закрытое решение; forged permissions вроде `:denied` / `*` не помогают — покрыто тестами).
- Убрано тройное сопоставление путей и retry `resolveModuleRequest` с «альтернативным» path; `normalizeApiPath` один раз (export из `module-host`); `pathMatchesPrefix` больше не считает `prefix === '/'` матчем всего дерева — закрывает back-door root.
- Секретов/credentials в diff нет; `cursorSecret` по-прежнему только аргумент/env, в лог не попадает. `unwrapPagingResult` логирует лишь `field`/`reason` из `details`, internals non-ValidationError → generic `paging_failed` без утечки (тесты на «secret»/«signing» в message).
- XSS/HTML поверхностей в диапазоне нет.

### Локали / хост

- UI ru/en ключей diff не добавляет. `localeCompare` в сортировке field-history — прежнее. CI: `npm ci` вместо `npm install` на Node 22 — воспроизводимость lock.

### FND-API-22 / AMEND — контракт ошибок

- Общий `paging-unwrap.ts`: `ValidationError` пробрасывается (server `sendAuthenticatedError` → **422** с `details`); прочие ошибки → `Error('paging_failed')` без field/reason/items.
- Call sites companies/contacts/dashboard/orders/history переведены на общий хелпер; дубликаты локальных unwrap удалены.
- Тесты AMEND на ValidationError + отдельный кейс internal leak — в companies/contacts/dashboard/orders/paging-unwrap/history (кроме вакуума находки 2).

### Регрессии и вакуум

- В изменённых тест-файлах нет `skip` / `it.fails` / `todo` / `xit` / `.only` (статический поиск).
- FND-API-23: нет `registry` на host; detached/`call(null)` не ломает permission; single-pass `resolveModuleRequest` (spy call count = 1); forged registry на Object.create(host) не bypass.
- Локальный прогон тестов в этом worktree не выполнен; опора на гейт мержа и статический разбор.

## Передача ревьюеру (handoff)

| Поле | Значение |
|------|----------|
| Ветка отчёта | `grok/audit-79a8e15d` (только этот md; **без PR**) |
| Путь отчёта | `agents/grok/done/audit-79a8e15d.md` |
| Код приложения | **не менялся** этим аудитом |
| Рекомендуемые follow-up | (1) В `HistoryService.list` валидировать ULID на `pageRows` (и `last` для курсора), а overflow использовать только для `hasMore` — или явно документировать fail-closed на peek (находка 1). (2) Добить history AMEND-тест exact `details` как у siblings (находка 2). |
| Высокие / средние | нет |
| Низкие подтверждённые | 2 |
| Низкие подозрения | 0 |
