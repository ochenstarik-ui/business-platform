# Post-merge audit — grok — c0a763e8

- **Аналитик:** grok
- **Диапазон:** `06991f162b355add2989bf8cf89637fdeba1d371..c0a763e8a8137f24300514e533df5b95c7d3afa0`
- **Короткий SHA:** `c0a763e8`
- **Merge tip:** c0a763e — Merge PR #428 `feat(api): … tenant domains / resolve by domain (FND-API-42)` from `pair3/tenant-domains-migration`
- **Объём diff:** `apps/api/migrations/202609160010_tenant_domains.{up,down}.sql`, `apps/api/src/db/isolation-test.ts`, `apps/api/tests/tenant-domains-migration.test.ts`; secondary — перенос `agents/pair3` FND-API-42 inbox→done
- **Дата:** 2026-09-16 (UTC+7)
- **Инструменты:** ручной разбор `git diff $FROM..$TO` в worktree `/home/box/krona/wt-grok-analyst`; сверка с `normalizeTenantDomain` (`packages/core/src/tenant-domain.ts`), `buildBootstrapPlan` INSERT (`apps/api/src/db/bootstrap-plan.ts`), peer `find_login_principals` / foundation RLS; чтение собственного prior `audit-e60ff72f` только как контраст закрытия долга DDL. Сканеры/полный vitest suite в этом тике не гонялись.

До собственных выводов отчёты других аналитиков (`agents/agy-analitiks/done`, `agents/codex*/done`) по этому SHA не читались.

## Кратко о merge

FND-API-42 закрывает долг prior grok audit e60ff72f: появляется DDL `tenant_domains` (PK `domain`, FK `tenant_id`, `kind` primary/custom, format CHECK без точек — label-only), partial UNIQUE на один `primary` на арендатора, `ENABLE`+`FORCE` RLS + `tenant_isolation` + `GRANT` на `krona_app`, SECURITY DEFINER `resolve_tenant_by_domain` с `row_security=off` / pinned `search_path` / `REVOKE PUBLIC` / `GRANT krona_app`, плюс колонки MFA на `tenants` и расширение `auth_login_attempts.scope` значением `'domain'`. Isolation-test дополнен реальными проверками RLS/уникальности/resolve; статические regex-тесты миграции — страховка текста SQL.

## Находки

### 1. Низкая — `down.sql` сужает `scope` CHECK без очистки строк `scope='domain'` и возвращает безымянный CHECK

**Суть:** up осознанно ищет безымянный CHECK через `pg_constraint` и ставит именованный `auth_login_attempts_scope_check` с `'account'|'source'|'domain'`. down делает `DROP CONSTRAINT IF EXISTS auth_login_attempts_scope_check`, затем `ADD CHECK (scope IN ('account', 'source'))` **без имени** и **без** `DELETE`/`UPDATE` строк с `scope='domain'`. Если к моменту rollback уже есть попытки с `scope='domain'` (контракт CHECK уже разрешает их писать), `ADD CHECK` упадёт на существующих рядах. Безымянный CHECK снова потребует динамического DROP при следующем alter — тот же класс трения, что up только что устранил (хотя форма совпадает с исходным `202609050004_password_login.up.sql`).
**Место:** `apps/api/migrations/202609160010_tenant_domains.down.sql` ~3–7; контраст up ~55–72
**Сценарий отказа:** после up приложение/будущий код пишет brute-force счётчик с `scope='domain'` → `migrate down 202609160010` → PostgreSQL отвергает новый CHECK из‑за нарушающих рядов; откат миграции незавершён, схема в промежуточном состоянии внутри транзакции (откат tx), оператор вынужден чистить вручную.
**Уверенность:** подтверждено (текст down + поведение PG при ADD CHECK; писателя `scope='domain'` в текущем `password-auth.ts` ещё нет — `RateLimitScope = 'account' | 'source'`, поэтому сейчас latent)
**Severity:** низкая (rollback-path; runtime main не задет, пока нет writer’а на `domain`)

## Проверенные области — чисто / закрыто

### Деньги / bigint

- В code diff нет денежной арифметики, `number` / `parseFloat` / `toFixed`. Только DDL доменов, resolve-функция, isolation seed и статические тесты SQL-текста.

### Изоляция / SQL / RLS / секреты / XSS

- **Закрыт prior e60ff72f #1–#2:** таблица есть; `ENABLE` + `FORCE ROW LEVEL SECURITY`; политика `USING`/`WITH CHECK` на `current_tenant_id()`; `GRANT SELECT, INSERT, UPDATE, DELETE … TO krona_app`; PK на `domain` (глобальная уникальность); partial UNIQUE `(tenant_id) WHERE kind='primary'`.
- `resolve_tenant_by_domain`: тот же SECURITY DEFINER + `SET row_security=off` + `search_path=pg_catalog, public` паттерн, что у `find_login_principals`; `REVOKE ALL … FROM PUBLIC` + `GRANT EXECUTE … TO krona_app`; точное `domain = candidate` без `lower`/`LIKE`/`ILIKE`; RETURNS только `tenant_id` / `tenant_name` / `default_locale` — без email/password/users. Pre-auth domain→tenant — намеренно.
- Isolation-test: seed через `MIGRATION_DATABASE_URL`, проверки под app pool — видимость только своего domain, count=0 без tenant context, отказ cross-tenant INSERT (RLS), отказ второго primary (23505), отказ duplicate domain, resolve чужого домена без контекста (DEFINER), пустой resolve для несуществующего; `tenant_domains` добавлен в catalog-check `relrowsecurity AND relforcerowsecurity`.
- Bootstrap-plan INSERT (`tenant_id`, `domain`, `kind`) с именованными колонками совместим со схемой (`created_at` DEFAULT; `kind='primary'` в CHECK). Порядок колонок в CREATE vs INSERT не важен.
- Format CHECK `^[a-z0-9][a-z0-9-]*[a-z0-9]$` + length 3..63 + `NOT LIKE '%--%'` согласован с `normalizeTenantDomain` (label-only, без точек); reserved-список намеренно только в core (тест это фиксирует).
- Секретов/XSS/HTML в diff нет. MFA-колонки и `scope='domain'` — schema prep по ТЗ задачи, потребителей в этом merge нет (не дефект).

### Локали / TZ хоста

- `default_locale` только прокидывается из `tenants`; TZ хоста / `Date` / `toLocale*` в diff нет. Domain comparison case-sensitive exact — согласовано с lowercase storage после core-нормализации и CHECK только на `[a-z0-9-]`.

### Вакуумные тесты / регрессии

- `skip` / `it.fails` / `.todo` / пустые `catch` в новых тестах и добавленном isolation-блоке не найдены; при «не том» коде ошибки isolation-test пробрасывает `throw error`.
- Статические тесты — regex по файлу SQL (не выполняют Postgres). Инварианты FORCE/GRANT/REVOKE/exact-equality/RETURNS-shape покрыты достаточно жёсткими шаблонами; runtime-изоляция — в `isolation-test.ts`, не вакуум одного только string-presence слоя.
- `find_login_principals` не дропается (отдельный describe + отсутствие DROP в up/down).
- Регрессий money/locale/bootstrap-plan в диапазоне нет.

## Handoff

- Единственная находка — гигиена **down** для `auth_login_attempts` (чистка `scope='domain'` + лучше сразу именованный CHECK при restore). На путь `main` up-миграции не влияет.
- Prior DDL/RLS-долг e60ff72f по `tenant_domains` в этом merge закрыт.
- Writer’а на `scope='domain'` и потребителей `mfa_required*` в коде пока нет — учитывать при следующих auth/MFA задачах.

## Сводка severity

| Severity | Count |
|----------|------:|
| критическая | 0 |
| высокая | 0 |
| средняя | 0 |
| низкая | 1 |
| info | 0 |
