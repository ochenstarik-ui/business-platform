# Post-merge audit — grok — e60ff72f

- **Аналитик:** grok
- **Диапазон:** `af612192cec9cf69e34da1e4dadb2e415d171f8a..e60ff72fad3698eeef10be804e2cc8dadab9e03c`
- **Короткий SHA:** `e60ff72f`
- **Merge tip:** e60ff72 — feat(api): план заведения — колонки, домен арендатора, почта-логин (FND-API-41) (#423)
- **Объём diff:** `apps/api/src/db/bootstrap-plan.ts`, `apps/api/tests/bootstrap-plan.test.ts`; переносы pair-заданий FND-API-41 / FND-CORE-27; `VALIDATION-REPORT.md`
- **Дата:** 2026-09-16 (UTC+7)
- **Инструменты:** ручной разбор `git diff $FROM..$TO` в worktree `/home/box/krona/wt-grok-analyst`; сверка с `normalizeTenantDomain` / `normalizeLoginEmail` в `@krona/core`; сверка схемы `apps/api/migrations/*.sql` на наличие `tenant_domains` и RLS peers. Сканеры/полный test suite в этом тике не гонялись.

До собственных выводов отчёты других аналитиков (`agents/agy-analitiks/done`, `agents/codex*/done`) не читались.

## Кратко о merge

`buildBootstrapPlan` принимает обязательный `domain`, валидирует его через `normalizeTenantDomain` (с пробросом `reason`), email через `normalizeLoginEmail` (причины ядра схлопываются в `invalid_value`), `defaultLocale` через `Intl.getCanonicalLocales`. SQL строится через `buildInsertSql`/`createBootstrapStatement` с явным массивом `columns`; в план добавлен `INSERT INTO tenant_domains`, роли собирают `permissions` как `ARRAY[$n…]`. Тесты сильно расширены (порядок statements, pairing columns/params, домен/почта/locale/password confidentiality).

## Находки

### 1. Низкая — план пишет в `tenant_domains`, таблицы в миграциях ещё нет

**Суть:** Statement 1 — `INSERT INTO tenant_domains (tenant_id, domain, kind) VALUES ($1, $2, $3)`. Во всех `apps/api/migrations/*.sql` таблицы `tenant_domains` нет (нет CREATE, RLS, GRANT). Foundation знает только `tenants` / `users` / `roles` / `user_roles`. Пока исполнителя плана нет (экспорт только из `apps/api/src/index.ts`), это отложенный контракт; любой ранний runner против текущей БД упадёт на отсутствующей таблице.
**Место:** `apps/api/src/db/bootstrap-plan.ts` ~224; контраст `apps/api/migrations/` (пусто по `tenant_domains`).
**Сценарий отказа:** подключили исполнение плана до миграции → `relation "tenant_domains" does not exist`; заведение арендатора не завершается, хотя валидация входа уже прошла.
**Уверенность:** подтверждено (diff + полный список миграций)
**Severity:** низкая (осознанный долг плана без исполнителя; станет высокой, если исполнение появится раньше DDL)

### 2. Низкая — будущий RLS/GRANT для `tenant_domains` в этом merge не зафиксирован

**Суть:** Peers (`tenants`, `users`, `roles`, `user_roles`) идут с `ENABLE` + `FORCE ROW LEVEL SECURITY`, политикой `tenant_isolation` и `GRANT` на `krona_app`. Новый statement уже требует ту же модель изоляции по `tenant_id`, но миграции/политики в диапазоне нет. Риск не в текущем runtime (таблицы нет), а в том, что следующий DDL может забыть FORCE RLS / уникальность `domain` / grant — и bootstrap-строки окажутся шире tenant scope или без уникальности домена.
**Место:** `apps/api/src/db/bootstrap-plan.ts` ~224; эталон RLS — `apps/api/migrations/202609050001_foundation.up.sql` ~62–85 (вне diff, контраст).
**Сценарий отказа:** миграция создала `tenant_domains` без FORCE RLS → роль `krona_app` при пустом/чужом `app.tenant_id` читает/пишет чужие домены; или без UNIQUE(domain) — два арендатора с одним лейблом.
**Уверенность:** подозрение (дефект проявится только на будущей миграции; в этом diff только зависимость)
**Severity:** низкая

### 3. Низкая — причины отказа email схлопнуты, в отличие от domain

**Суть:** Для domain код читает `domainRes.error.details?.reason` и отдаёт `reserved` / `too_short` / `too_long` / `invalid_hyphen` / `invalid_character` / `invalid_type` дословно. Для email при любом `!emailRes.ok` всегда `reason: 'invalid_value'`, хотя `normalizeLoginEmail` различает `invalid_type`, `required`, `too_long`, `invalid_value`. Поведение закреплено тестами («any core reason maps to invalid_value») — клиент/админ-UI не отличит «пустой» vs «слишком длинный» vs «не тот тип».
**Место:** `apps/api/src/db/bootstrap-plan.ts` ~117–121 vs ~127–129; тесты ~443–610.
**Сценарий отказа:** API/форма показывает одно и то же «invalid_value» на пустой email, non-string и email на 255 символов — хуже диагностика, не security-bypass.
**Уверенность:** подтверждено
**Severity:** низкая

### 4. Низкая — `defaultLocale` через `Intl.getCanonicalLocales` зависит от ICU/Node

**Суть:** Канонизация и отбраковка локали делегированы `Intl.getCanonicalLocales`. Поведение может отличаться между версиями ICU/Node (редкие теги, алиасы). Тесты фиксируют `ru-ru→ru-RU`, `en-us→en-US`, отказ `ru_RU` / мусора — на текущем рантайме ок, но это не чистый allowlist BCP-47 приложения.
**Место:** `apps/api/src/db/bootstrap-plan.ts` ~165–178; тесты ~832–890.
**Сценарий отказа:** другой Node/ICU в CI vs prod канонизирует редкий тег иначе или принимает то, что другой отверг → расхождение `tenants.default_locale` между средами.
**Уверенность:** подозрение
**Severity:** низкая

### 5. Инфо — `buildInsertSql` склеивает идентификаторы таблицы/колонок в SQL-текст

**Суть:** `INSERT INTO ${table} (${colNames…})` без quoting. Сейчас все вызовы — литералы (`tenants`, `tenant_domains`, `roles`, …; колонки из констант/`BOOTSTRAP_ADMIN_PERMISSIONS.map(() => 'permissions')`), значения только в `$n`. Инъекции пользовательского ввода в идентификаторы нет. Риск — будущий reuse хелпера с внешними именами.
**Место:** `apps/api/src/db/bootstrap-plan.ts` ~48–75, ~222–227.
**Сценарий отказа:** кто-то прокинет user-controlled column/table в `createBootstrapStatement` → классическая identifier injection. Сейчас call sites закрыты.
**Уверенность:** подтверждено как класс риска при misuse; в текущем diff эксплуатации нет
**Severity:** info

## Проверенные области — чисто / закрыто

### Деньги / bigint

- В code diff нет денежной арифметики, `number` / `parseFloat` / `toFixed` на money-путях. Только bootstrap SQL-план и валидация строк/locale.

### Изоляция арендаторов / SQL-параметры / секреты

- Все динамические значения (ids, name, domain, email, password_hash, kind, permissions, locale) уходят в `params` / `$n`; в SQL-тексте их нет (тесты ~379–397, ~933–996).
- `tenant_id` в `tenant_domains` / `roles` / `users` / `user_roles` берётся из того же ULID, что и `tenants.id` — согласованный FK-порядок statements.
- Сырой password не попадает в plan/SQL/error details (отдельный describe Security).
- Password policy identityParts строятся из **нормализованного** login-email (не raw) — согласовано с lowercase identity, регрессии «обход через регистр raw» закрыты тестом identity parts.

### XSS / отражение

- HTML/UI в diff нет. Строки плана — SQL params для API/DB слоя.

### Локали / хост TZ

- `toLowerCase()` для domain/email без locale-sensitive турецкой I (ASCII-пути). TZ хоста не используется. Замечание по ICU — находка 4.

### Вакуумные тесты / регрессии

- `skip` / `it.fails` / `.todo` в `bootstrap-plan.test.ts` не найдены.
- Ранние `if (!result.ok) return` стоят после `expect(isOk/isErr)` — сужение типов, не глотание провала.
- Покрыты: 5 statements и pairing columns↔params (в т.ч. permissions ARRAY), нормализация domain/email (+ vs dots), reserved/too_short/too_long/hyphen/charset domain, locale canonical + reject, password policy и confidentiality, ULID ids, scrypt hash prefix.
- Слабое место тестов (не дефект продукта): порядок tables проверяется `toContain('roles')` и т.п. по подстроке SQL — дополняется индексными asserts и column pairing; вакуумом не считаю.
- Регрессия `normalizeEmail` (CRM, strip dots) vs `normalizeLoginEmail` явно ловится тестом Gmail dots.

## Сводка severity

| Severity | Count |
|----------|------:|
| критическая | 0 |
| высокая | 0 |
| средняя | 0 |
| низкая | 4 |
| info | 1 |

Блокирующих находок для самого merge плана нет: исполнителя плана ещё нет, DDL `tenant_domains` ожидается отдельной миграцией. Перед подключением runner — закрыть находки 1–2 (DDL + RLS/UNIQUE/GRANT).
