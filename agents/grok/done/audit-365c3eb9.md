# Post-merge audit — grok — 365c3eb9

- **Аналитик:** grok
- **Диапазон:** `0b9847052c5671cc956ea68f36cfe0f19e5ae4bd..365c3eb976abc2cc13d6f40bcea11c3623b54a77`
- **Короткий SHA:** `365c3eb9`
- **Merge tip:** 365c3eb9 — large code merge: money parse/format/compare, `@krona/config` (redact/URLs/env), `@krona/db` SQL builders, API middleware (Accept/Content-Type/security headers/pagination/date-range/fields), admin visual overhaul, BlockContract
- **Объём diff (код):** ~106 files under `apps/` / `packages/` / `scripts/` (+~22k / −~0.5k)
- **Дата:** 2026-09-11 (UTC+7)
- **Инструменты:** ручной разбор `git diff FROM..TO`; статический разбор исходников и тестов; node-пробы не гонялись (нет локального tsx/vitest/node_modules в worktree)

До собственных выводов отчёты других аналитиков (`agents/agy-analitiks/done`, `agents/codex*/done`) не читались.

## Находки

### 1. Средняя — `redactSecrets` не маскирует составные имена секретных ключей

**Суть:** проверка ключа — точное совпадение после нормализации (lowercase + снятие `-_ .`). Ключи вроде `session_secret` → `sessionsecret`, `database_password` → `databasepassword`, `access_token` → `accesstoken` **не** совпадают с дефолтами `secret` / `password` / `token`, поэтому значения остаются в копии объекта. Типичные формы конфигов/логов как раз составные.
**Место:** `packages/config/src/redact.ts` — `normalizeKey` + `buildKeyChecker` (~22–53), `redactInternal` (~169–178).
**Сценарий отказа:** логирование/сериализация конфига с `session_secret` / `DATABASE_PASSWORD` через `redactSecrets` → секрет уходит в лог/метрику/трейс незамаскированным.
**Уверенность:** подтверждено (по коду; тесты в diff покрывают только точные ключи `password`/`secret`/`api_key`/`token`, не составные)
**Severity:** средняя

### 2. Низкая — `redactUrl` маскирует в query только `password`/`pass`/`pwd`

**Суть:** userinfo-пароль маскируется корректно, но query allowlist уже, чем у `redactSecrets`: `token`, `api_key`, `secret` в query остаются как есть.
**Место:** `packages/config/src/redact-url.ts` — `SECRET_QUERY_KEYS` (~3), `redactQueryParams` (~5–26).
**Сценарий отказа:** URL `https://api/?token=…&api_key=…` попадает в лог через `redactUrl` → токены видны.
**Уверенность:** подтверждено (соответствует комментарию-спеке модуля, но даёт дыру относительно соседнего redact)
**Severity:** низкая

### 3. Подозрение среднее — `parseForwardedFor` берёт leftmost IP без модели доверенных прокси

**Суть:** новый хелпер возвращает **первый** непустой hop (client-supplied). При этом `sourceAddress` в `server.ts` для login по-прежнему берёт **последний** hop (closest). Хелпер ещё не подключён к login, но публичный API легко включить в rate-limit/auth. Без подсчёта trusted hops клиент может подставить произвольный IP.
**Место:** `apps/api/src/forwarded-for.ts` (~20–39); контраст — `apps/api/src/server.ts` `sourceAddress` (~98–106).
**Сценарий отказа:** будущий rate-limit/audit по `parseForwardedFor` → атакующий шлёт `X-Forwarded-For: victim` и обходит лимиты / портит audit subject.
**Уверенность:** подозрение (нет call-site в этом diff; риск при интеграции)
**Severity:** средняя

### 4. Низкая — SQL builders без практического cap на размер аллокации

**Суть:** `buildInClause` / `buildValuesPlaceholders` ограничивают только `start+count-1 ≤ MAX_SAFE_INTEGER`, но не ставят разумный max (например тысячи). `new Array(count)` при огромном count → OOM. Инъекция невозможна (только `$n`), но DoS возможен, если count придёт из query без clamp на call-site.
**Место:** `packages/db/src/in-clause.ts` (~38–43); `packages/db/src/values-placeholders.ts` (~51–60).
**Сценарий отказа:** будущий endpoint передаёт `ids.length` из тела без лимита → процесс падает по памяти.
**Уверенность:** подтверждено (нет upper bound в API хелперов; call-site в diff нет)
**Severity:** низкая

### 5. Подозрение низкое — дубли таблиц валют + fallback на host `Intl`

**Суть:** `CURRENCY_DECIMALS` скопирован в `money-parse.ts` и `money-format.ts`. Для кода вне таблицы scale берётся из `Intl.NumberFormat(...).resolvedOptions().maximumFractionDigits` с дефолтом 2. Разные ICU/хосты могут дать разный scale → расхождение parse↔format.
**Место:** `packages/core/src/money-parse.ts` (~14–88), `packages/core/src/money-format.ts` (~19–68).
**Сценарий отказа:** экзотическая валюта вне таблицы на двух рантаймах с разным ICU → разный `amount_minor` / отображение.
**Уверенность:** подозрение
**Severity:** низкая

## Проверенные области — чисто / закрыто

### Money / bigint

- `parseMoney` / `formatMoney` / `minMoney`/`maxMoney`/`clampMoney`: накопление и сравнение на `bigint`, без `parseFloat`/`toFixed`/`Number` на денежном пути.
- Admin: `BranchMetricsCard` рендерит revenue через `MoneyValue`; demo i18n — пары ru/en. В этом diff нет нового float-money на UI-пути.

### SQL / injection

- `quoteIdentifier` / `quoteQualifiedIdentifier`: всегда `"…"` с удвоением `"`, контроль длины/control chars.
- `buildOrderByClause` / `buildSetClause`: allowlist + quoted ids + `$n`.
- `buildLimitOffsetClause`: только safe integers в литералах LIMIT/OFFSET.
- Значения в SQL не интерполируются.

### Secrets / URLs / config

- `parseDatabaseUrl` / `parseRedisUrl`: пароль не попадает в результат; password-like query params отбрасываются.
- `applyEnvOverrides` / `getConfigPath` / `freeze-deep`: защита от `__proto__`/`constructor`/`prototype`.
- `parseCorsOrigins`: строгая проверка `origin === URL.origin`; `*` alone ок, conflict с concrete — ошибка.
- В код-диффе нет боевых секретов (только тестовые фикстуры).

### API security / XSS / locales

- `securityHeaders`: nosniff, DENY, CSP `default-src 'none'`, CORP same-origin; HSTS opt-in.
- Wiring в `createApiServer`: headers на каждый ответ; `requireJsonAccept` / `requireJsonContentType` / body limit 1 MiB.
- `parseFields` / `parsePagination` / `parseBooleanParam` / `parseDateRange`: ошибки только `{field,reason}` без отражения сырого ввода.
- Admin: нет `dangerouslySetInnerHTML` / `innerHTML` в diff; строки через `t(...)`.

### Vacuum / regression

- В новых `*.test.ts` из диапазона нет `skip` / `only` / `it.fails` / `todo` / `xit` (статический grep по diff).
- Покрытие helpers плотное; пробелы: составные ключи redact, cap на IN/VALUES size, интеграция XFF.

### Agents / docs / design assets

- Переносы pair inbox/done, дизайн-мокапы admin — вне runtime security surface.

## Handoff

- Branch: `grok/audit-365c3eb9` (report only; no pull request)
- Path: `agents/grok/done/audit-365c3eb9.md`
- App code unchanged by this audit
- Follow-up: (1) redact — suffix/contains или явный список составных ключей; (2) расширить query-маску `redactUrl`; (3) при wiring XFF — trusted hop count, согласовать с `sourceAddress`; (4) cap на count/rows×cols в db builders или обязательно на call-site; (5) единый модуль currency decimals без host-fallback drift

## Summary

- critical confirmed/suspicion: 0/0
- high confirmed/suspicion: 0/0
- medium confirmed/suspicion: 1/1
- low confirmed/suspicion: 2/1

App code unchanged. No pull request opened.
