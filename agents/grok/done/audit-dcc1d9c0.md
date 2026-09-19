# Post-merge audit — grok — dcc1d9c0

- **Аналитик:** grok
- **Диапазон:** `d4d8b9977df7da019d093f24cea1e2e39b395cf7..dcc1d9c008d12dfcabb958f976201e82ce8edd4b`
- **Короткий SHA:** `dcc1d9c0`
- **Merge tip:** dcc1d9c0 — Merge pull request 'FND-WRK-11 — работник поднимается на живой установке' (#715) from acc-wrk11 into main
- **Объём diff:** `apps/worker/src/{main,start-worker,worker-pass,tenant-list,tenant-connection,database-pool,module-address,inbox-queue,entry,index}.ts`, `apps/worker/Dockerfile`, `apps/worker/tsconfig.docker.json`, `apps/worker/tests/worker-runs.test.ts` (+ правки inbox/outbox aliases), `apps/api/migrations/202609190030_worker_tenant_ids.{up,down}.sql`, `apps/api/docker-compose.yml` (служба worker); вторично docs/отчёт pair6 / VALIDATION-REPORT
- **Дата:** 2026-09-19 (UTC+7)
- **Инструменты:** ручной разбор `git diff $FROM..$TO` в worktree `/home/box/krona/wt-grok-analyst`; сверка `worker_tenant_ids` с peer SECURITY DEFINER (`resolve_tenant_by_domain` и др.); чтение `withTenantConnection` / `createWorkerPass` / `consumeInboxEvent` / `dispatchOutboxPass` / compose. Сканеры в этом тике не гонялись.

До собственных выводов отчёты других аналитиков (`agents/agy-analitiks/done`, `agents/codex*/done`, `agents/pair6/done`) не читались.

## Находки

### 1. Высокая — `worker_tenant_ids()` без `SET row_security = off` при FORCE RLS на `tenants`

**Суть:** Перевод `202609190030` заводит SECURITY DEFINER-средство списка арендаторов и в комментарии обещает «exactly like `resolve_tenant_by_domain`», но **не** ставит `SET row_security = off`. У `tenants` включён `FORCE ROW LEVEL SECURITY`, политика — `id = current_tenant_id()`. Worker зовёт функцию **без** `app.tenant_id` (`createTenantLister`). Все соседние SECURITY DEFINER в проекте (`resolve_tenant_by_domain`, `find_login_principals`, `find_tenant_login_principal`, …) явно отключают RLS на время выполнения именно поэтому. Без `row_security = off` поведение зависит от владельца функции: у роли без `BYPASSRLS` / не-superuser SELECT по `tenants` при пустом `current_tenant_id()` даёт **пустой** перечень → работник «поднимается», но **никого не обслуживает** (тихий отказ ровно того класса, от которого уходили, убирая env-список). Дополнительно `search_path = public, pg_temp` расходится с peer (`pg_catalog, public`).
**Место:** `apps/api/migrations/202609190030_worker_tenant_ids.up.sql` ~11–21 (нет `SET row_security = off`; `search_path`); контраст: `apps/api/migrations/202609160010_tenant_domains.up.sql` ~35–37; вызов: `apps/worker/src/tenant-list.ts` ~22–26; вакуум-покрытие: `apps/worker/tests/worker-runs.test.ts` ~879–892 (проверяет SECURITY DEFINER / GRANT / REVOKE, **не** `row_security`).
**Сценарий отказа:** migrate от владельца схемы без BYPASSRLS → `worker_tenant_ids()` под FORCE RLS видит 0 строк → каждый проход `listTenantIds()` = `[]` → outbox не разбирается ни для одной организации, хотя цикл жив и логирует `worker_started`. Даже если сейчас migrate = superuser и «случайно работает», паттерн проекта нарушен и хрупок при смене роли миграций.
**Уверенность:** подтверждено (в SQL нет `row_security = off`; у `tenants` FORCE RLS; peer-функции и их тесты требуют этот SET; тест FND-WRK-11 его не проверяет)
**Severity:** высокая

### 2. Средняя — весь outbox-проход арендатора в одной сделке с HTTP внутри

**Суть:** `createWorkerPass` оборачивает весь `dispatchOutboxPass` в `withTenantConnection` (BEGIN → `set_config` → работа → COMMIT). Внутри прохода: claim (`FOR UPDATE SKIP LOCKED`) → UPDATE `sending` → **HTTP** (дефолтный таймаут 10s) → UPDATE delivered/failed — всё до COMMIT. При `concurrency` до 4 (compose `KRONA_WORKER_CONCURRENCY:-4`) несколько доставок держат одну открытую транзакцию и блокировки строк. Отказ/throw в конце пачки откатывает и уже успешно ушедшие по HTTP события → повторная доставка (окно at-least-once шире, чем при commit-per-event). Долгая «idle in transaction» нагружает пул (`max: 10`) и риск обрыва по серверному idle_in_transaction_timeout.
**Место:** `apps/worker/src/worker-pass.ts` ~137–158; `apps/worker/src/tenant-connection.ts` ~24–28; HTTP timeout: `apps/worker/src/http-delivery.ts` ~205–208; compose concurrency: `apps/api/docker-compose.yml` служба `worker`.
**Сценарий отказа:** пачка из N событий; N−1 модуль принял (HTTP 200), на N-м падает UPDATE/claim → ROLLBACK всей сделки → первые N−1 снова `pending` при живых побочных эффектах у модулей; либо медленный модуль держит транзакцию десятки секунд.
**Уверенность:** подтверждено (обёртка и HTTP внутри одной сделки видны в коде; семантика отката — следствие)
**Severity:** средняя

### 3. Низкая — служба worker зависит от redis, хотя код работника redis не использует

**Суть:** В compose у `worker` есть `depends_on: redis: service_healthy`, но в `apps/worker/src/**` и Dockerfile нет обращения к Redis / `REDIS_*`. Старт работника откладывается до готовности кэша без нужды; при падении redis работник не поднимется, хотя ему нужна только БД (и migrate).
**Место:** `apps/api/docker-compose.yml` блок `worker` (~depends_on redis); отсутствие `REDIS` в diff `apps/worker/**`.
**Сценарий отказа:** redis unhealthy → worker не стартует, outbox не двигается, хотя postgres/migrate в порядке.
**Уверенность:** подтверждено (depends_on есть; использования redis в worker нет)
**Severity:** низкая

## Проверенные области — чисто / закрыто

### Деньги / bigint

- В code diff нет денежной арифметики, `parseFloat`/`toFixed`/`number` на money-путях. Worker оперирует очередями/доставкой, не суммами.

### Изоляция арендаторов / RLS / SQL / секреты (кроме находки 1)

- Outbox: `withTenantConnection` валидирует ULID, `set_config('app.tenant_id', $1, true)` локально для сделки, при провале ROLLBACK destroy-on-rollback-fail — корректно.
- Inbox в проходе: `consumeInboxEvent` сам делает BEGIN/`set_config`/COMMIT|ROLLBACK; при throw соединение уничтожается (`release(true)`).
- `createInstalledModuleResolver` — параметризованный `buildInstalledModuleSelect` с `tenant_id` в values; без конкатенации.
- `TENANT_LIST_FUNCTION` — константа, не пользовательский ввод (SQL injection в имени функции нет).
- Compose worker: `DATABASE_URL: ${DATABASE_URL:?…}` без литеральных паролей в файле; тестовый URL с `secret` только в fixture тестов.
- Отказ одного арендатора не останавливает остальных; `WorkerPassError` + журнал.

### XSS / отражение

- UI нет; логи — JSON/структурированные записи. Строк интерфейса в diff нет.

### Локали / хост TZ

- Коммит `7db79272` убрал хрупкие wait-по-часам у проверок перечня арендаторов (проход зовут руками); оставшиеся loop-тесты с `Date.now`/`waitFor` — только на живой цикл, с щедрым `LOOP_WAIT_MS`/`LOOP_TEST_MS`.
- `8f6e821d`: разделитель пути через `sep` ОС — не хардкод `\\`.
- Боевой код не смотрит `NODE_ENV` (проверка в тестах). Зависимости runtime от locale/TZ хоста в новом коде не видно.

### Вакуумные тесты (кроме пробела в находке 1)

- Нет `skip`/`it.fails`/`only` на дефекте.
- Проверки compose/Dockerfile/алиасов — структурные, с реальными assert’ами.
- Изоляция/отказ арендатора, destroy соединения, batch inbox, пустая установка — не no-op.
- Пробел: тест миграции не требует `SET row_security = off` (см. находку 1) — это вакуум относительно критичного свойства peer-функций.

### Регрессии startup / multi-tenant pass

- Точка входа: `isEntryModule` + `runWorker` вместо хрупкого `NODE_ENV !== 'test'`.
- Пул закрывается при ошибке старта и после `done`.
- Алиасы `processInboxEvent` / `runOutboxPass` и т.п. сняты с поверхности — согласовано с тестами «одно имя».
- Inbox в live — in-memory очередь процесса + log-handler (потребителей БД-inbox ещё нет); для заявленного FND-WRK-11 (подъём + outbox) это ожидаемый каркас, не скрытый дефект изоляции outbox.

## Сводка severity

| Severity | Count |
|----------|------:|
| критическая | 0 |
| высокая | 1 |
| средняя | 1 |
| низкая | 1 |

**Итого:** high=1 (`worker_tenant_ids` без `row_security=off`), medium=1 (HTTP внутри одной outbox-сделки арендатора), low=1 (depends_on redis без использования).
