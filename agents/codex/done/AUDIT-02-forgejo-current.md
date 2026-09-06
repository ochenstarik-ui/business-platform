# AUDIT-02 — аудит текущего Forgejo `main`

**Состояние:** `in_review`
**Проверенный источник:** Forgejo `origin`,
`ssh://git@git.ochenstarik.ru:2222/ochenstarik/business-platform.git`
**Коммит:** `f3cd37a30363639bc830767b8f5d23c07b0955ac`,
2026-09-06 04:42:26 +0000
**Дата проверки:** 2026-09-06
**Граница изменений:** только этот отчёт; код не менялся.

## Итог

Первый аудит по замороженному GitHub-зеркалу больше нельзя использовать для
оценки готовности. В актуальном `main` есть работающий монорепо-каркас, API,
девять прямых миграций, транзакционный request context, RLS, парольная
аутентификация, 21 модуль `@krona/core` и 57 исходных test-файлов. Устаревшие
P0 из первого аудита отозваны ниже.

Новых подтверждённых P0 не найдено. Найдены пять P1, из-за которых текущий API
нельзя публиковать как реализацию нормативного OpenAPI: документированный
префикс `/api/v1` не обслуживается, цена заказа контролируется клиентом,
идемпотентность не реализована, реальный RLS-тест пропускается в CI, а денежный
wire-format противоречит контракту. Ещё пять P2 относятся к ошибкам,
ограничениям БД, отзыву прав, login identity и governance/CI.

## Находки по убыванию опасности

### P1-1. Документированный base URL `/api/v1` не маршрутизируется

**Суть:** OpenAPI задаёт `https://{host}/api/v1`, Caddy передаёт исходный URI
без переписывания, а HTTP-сервер сопоставляет только корневые `/contacts`,
`/orders` и другие пути.

- `api/openapi.yaml:31-33` — нормативный base URL;
- `apps/api/Caddyfile:5-11` — только `reverse_proxy api:3000`, без `handle_path`
  или `uri strip_prefix`;
- `apps/api/src/server.ts:174-194`, `apps/api/src/server.ts:271-303`,
  `apps/api/src/server.ts:372-419` — сопоставление корневых путей.

**Сценарий отказа:** сгенерированный по OpenAPI клиент вызывает
`GET /api/v1/contacts` → Caddy передаёт `/api/v1/contacts` → сервер не находит
маршрут и возвращает `404`, хотя `GET /contacts` реализован.

**Уверенность:** подтверждено чтением конфигурации и кода.

**Исправление:** выбрать один контракт: либо монтировать сервер под `/api/v1`
на ingress, либо включить префикс в router; затем добавить contract-test через
реальный Caddy.

### P1-2. Клиент задаёт цену и snapshot заказа

**Суть:** `POST /orders` принимает от клиента `name_snapshot`, `sku_snapshot`,
`unit_price` и `tax_rate`, не читает вариант товара и сохраняет присланные
значения. Нормативный OpenAPI, напротив, разрешает позиции только с
`product_variant_id` и `quantity`.

- `api/openapi.yaml:1401-1417` — контракт `OrderWriteRequest`;
- `apps/api/src/orders.ts:292-307` — цена, название, SKU и налог берутся из body;
- `apps/api/src/orders.ts:580-595` — проверяются клиент и склад, но не товар;
- `apps/api/src/orders.ts:630-652` — присланный snapshot сохраняется;
- `apps/api/migrations/202609060008_orders_api.up.sql:37-69` — у
  `product_variant_id` нет FK к каталогу;
- `agents/codex/done/KRONA-DEV-52-orders-api.md:48-59` — ограничение осознанно
  зафиксировано исполнителем W-52 до появления B-01/B-02.

**Сценарий отказа:** пользователь с `orders:write` отправляет существующий или
произвольный `product_variant_id`, `unit_price.amount_minor = "1"` и ложный
SKU → сервер считает итог от одной копейки и сохраняет поддельный snapshot.
Историческая неизменность полученной строки соблюдается, но достоверность
исходной цены не обеспечена.

**Уверенность:** подтверждено. Это ожидаемая временная граница W-52, но она
должна блокировать внешнее использование endpoint до B-01/B-02.

**Исправление:** получать название, SKU, цену и валюту из tenant-scoped
`product_variants` внутри той же транзакции; принимать от клиента только ID и
количество; добавить составной FK `(tenant_id, product_variant_id)`.

### P1-3. `Idempotency-Key` объявлен, но полностью игнорируется сервером

**Суть:** OpenAPI требует идемпотентность всех команд и добавляет заголовок к
16 операциям, но `apps/api/src/**` нигде не читает этот заголовок и не хранит
результат команды.

- `api/openapi.yaml:21` — общее обязательное правило;
- `api/openapi.yaml:999-1010` — параметр и семантика повторного ключа;
- `apps/api/src/server.ts:320-324`, `apps/api/src/server.ts:389-392`,
  `apps/api/src/server.ts:436-439` — команды вызывают сервис непосредственно;
- поиск `Idempotency|idempotency` по `apps/api/src` не дал совпадений.

**Сценарий отказа:** клиент отправляет `POST /orders`, не получает ответ из-за
сетевого timeout и повторяет запрос с тем же ключом → создаётся второй заказ с
новым ULID/номером и вторая audit-запись вместо возврата первого результата.

**Уверенность:** подтверждено.

**Исправление:** общий transactional idempotency store с hash тела, сохранённым
status/body и конфликтом `IDEMPOTENCY_KEY_REUSED`; обязательный integration-test
повтора и конкурентной гонки.

### P1-4. Реальная проверка RLS пропускается в обычном CI

**Суть:** миграции включают `ENABLE + FORCE ROW LEVEL SECURITY`, но единственный
Vitest-тест реальной PostgreSQL-изоляции условно пропускает весь suite без двух
URL. Workflow не поднимает PostgreSQL, не задаёт URL и не запускает отдельный
`test:isolation`.

- `apps/api/tests/orders-isolation.test.ts:10-16` — `describe.skipIf`;
- `apps/api/package.json:35-36` — отдельный `test:isolation` существует;
- `.github/workflows/validate.yml:57-112` — нет service container, env и вызова
  `test:isolation`;
- `apps/api/src/db/isolation-test.ts:403-404` — standalone-проверка состояния
  RLS также не входит в root `npm run check`.

**Сценарий отказа:** миграция удаляет `FORCE ROW LEVEL SECURITY` или выдаёт роли
`BYPASSRLS` → mock/unit-тесты и CI остаются зелёными; реальный cross-tenant
запрос начинает возвращать чужие строки.

**Уверенность:** подтверждено фактическим запуском: `755 passed | 1 skipped`,
пропущен именно `orders-isolation.test.ts`.

**Исправление:** PostgreSQL 17 service в CI, применение всех миграций под owner,
вызов тестов под `krona_app`, обязательный fail при отсутствии env и отдельный
gate для `apps/api/src/db/isolation-test.ts`.

### P1-5. Денежный wire-format расходится во всех 14 ссылках OpenAPI

**Суть:** `MoneyAmount` объявлен как JSON `integer/int64` плюс соседний
`currency_code`, тогда как core и текущий Orders API передают объект
`{ amount_minor: string, currency_code: string }`.

- `api/openapi.yaml:1074-1080` — `MoneyAmount: integer, int64`;
- `packages/core/src/money.ts:12-20`, `packages/core/src/money.ts:74-92` — bigint
  внутри, десятичная строка в транспорте;
- `apps/api/src/orders.ts:83-114`, `apps/api/src/orders.ts:424-445` — фактический
  ответ Orders API.

Все проявления `MoneyAmount` в OpenAPI:

1. `Deal.amount` — `api/openapi.yaml:1274`;
2. `DealWriteRequest.amount` — `api/openapi.yaml:1287`;
3. `ProductVariant.price` — `api/openapi.yaml:1337`;
4. `ProductWriteRequest.variants[].price` — `api/openapi.yaml:1356`;
5. `Order.total_amount` — `api/openapi.yaml:1376`;
6. `OrderItem.unit_price`, `OrderItem.line_total` —
   `api/openapi.yaml:1397-1398`;
7. `Payment.amount` — `api/openapi.yaml:1553`;
8. `PaymentWriteRequest.amount` — `api/openapi.yaml:1564`;
9. `CashFlowReport.inflow/outflow/net` — `api/openapi.yaml:1577-1579`;
10. `CashFlowReport.lines[].inflow/outflow` — `api/openapi.yaml:1587-1588`.

**Сценарий отказа:** JS-клиент десериализует `9007199254740993` как `number` и
округляет до `9007199254740992`; одновременно документированный body заказа с
целым `unit_price` не проходит сервер, который требует объект со строкой.

**Уверенность:** подтверждено.

**Исправление:** один общий OpenAPI schema `MoneyTransport` с
`amount_minor: string` и pattern `^-?[0-9]+$`; заменить все 14 ссылок и
сгенерировать клиент заново.

### P2-1. OpenAPI и router совпадают только для 12 из 34 операций

**Суть:** кроме base URL, сами наборы операций различаются. Нормативный OpenAPI
содержит 34 `operationId`; router реализует 12 из них, 22 не реализует и имеет
14 собственных method/path без OpenAPI.

**OpenAPI без реализации (22):**

- `provisionTenant`, `listUsers`, `inviteUser`, `listAuditLog`;
- `listDeals`, `createDeal`, `transitionDeal`;
- `listTasks`, `createTask`;
- `listProducts`, `createProduct`;
- `listWarehouses`, `listStockBalances`, `listStockLedger`;
- `createGoodsReceipt`, `createShipment`, `createReturn`;
- `listAccounts`, `registerPayment`, `getCashFlowReport`;
- `createImportJob`, `getImportJob`.

Определения находятся в `api/openapi.yaml:58-167`,
`api/openapi.yaml:317-509`, `api/openapi.yaml:678-989`.

**Router без операции OpenAPI (14):**

- `GET /health`, `GET /ready`;
- `POST /sessions`, `POST /sessions/login`, `POST /sessions/refresh`,
  `DELETE /sessions/current`;
- `GET /context`, `GET /dashboard`;
- `GET /contacts/{id}/history`, `GET /companies/{id}/history`;
- `GET /companies/{id}/contacts`;
- `GET|PATCH|DELETE /companies/{id}`.

Реализация: `apps/api/src/server.ts:174-271`,
`apps/api/src/server.ts:349-369`, `apps/api/src/server.ts:442-483`.

**Сценарий отказа:** generated client вызывает `listDeals` → `404`; UI вызывает
`GET /dashboard`, но contract-test/gateway не знает эту операцию; изменение
формата dashboard не обнаруживается OpenAPI lint.

**Уверенность:** подтверждено статическим сопоставлением method/path. Значимая
часть списка — ещё не выполненные этапы A-C, поэтому это readiness gap, а не
утверждение, что все 22 операции должны были появиться в текущей волне.

**Исправление:** автоматический двусторонний router↔OpenAPI conformance-test;
для ещё не реализованных операций явная stage-метка/отдельный published spec,
не выдающий будущий target за доступный endpoint.

### P2-2. Error catalog не является машиночитаемым OpenAPI-контрактом, а runtime ему противоречит

**Суть:** каталог содержит 31 код, но OpenAPI оставляет `Error.code` свободной
строкой и приводит только один реальный пример `INSUFFICIENT_STOCK`. Core
реализует четыре кода; router часть ошибок отдаёт вообще как `{status: ...}`.

- `docs/pilot1/PILOT-1-ERROR-CATALOG.md:27-85` — 31 нормативный код;
- `api/openapi.yaml:1117-1136` — `code: string` без enum/`oneOf`;
- `api/openapi.yaml:626-640` — единственный явный пример кода;
- `packages/core/src/errors.ts:7-11` — только `VALIDATION_ERROR`, `NOT_FOUND`,
  `CONFLICT`, `FORBIDDEN`;
- `apps/api/src/server.ts:109-127` — 404/500 не используют `ErrorResponse`, а
  любой `ValidationError` получает 422, хотя каталог задаёт 400 для
  `VALIDATION_ERROR` (`PILOT-1-ERROR-CATALOG.md:31`).

**Сценарий отказа:** невалидный JSON или body больше 16 KiB бросает обычный
`Error` (`apps/api/src/server.ts:77-88`) → authenticated handler возвращает
`500 {status:"internal_error"}` вместо контрактного 400/413; SDK, ожидающий
`errors[].code`, не может классифицировать ответ.

**Уверенность:** подтверждено.

**Исправление:** сгенерированный enum/`oneOf` из одного каталога; единый error
mapper с `meta.request_id`, 400 для синтаксиса/валидации формата, 413 для лимита
body и 422 только для бизнес-правил.

### P2-3. CHECK-ограничения не доказывают полное денежное разложение

**Суть:** БД проверяет неотрицательность, `discount <= subtotal/gross` и
`total = base + tax`, но не проверяет `base = subtotal - discount` для заказа и
`base = gross - discount` для строки. Также нет DB-инварианта суммы строк к
итогу заказа.

- `apps/api/migrations/202609060008_orders_api.up.sql:23-35` — ограничения
  заказа;
- `apps/api/migrations/202609060008_orders_api.up.sql:44-68` — ограничения
  строки;
- `apps/api/migrations/202609060008_orders_api.up.sql:114-116` — app role имеет
  UPDATE на `orders`/`order_lines`.

**Сценарий отказа:** строка `gross=100, discount=10, base=1, tax=0, total=1`
проходит все текущие CHECK, хотя скидка и база не сходятся; регрессия в write
path или прямой SQL приложения сохраняет финансово противоречивую запись.

**Уверенность:** подтверждено логическим разбором ограничений. Текущий
`priceOrder` вычисляет согласованные значения, поэтому дефект — в обещанной
защите на уровне БД, а не в текущем happy path.

**Исправление:** добавить оба равенства CHECK; агрегат order↔lines защищать
закрытой write-процедурой/отложенным constraint trigger и reconciliation-test.

### P2-4. Отозванные права живут в session snapshot до 30 дней

**Суть:** роли и permissions копируются в `sessions` при входе и при каждом
запросе/refresh читаются из этой строки; связи `user_roles` повторно не
проверяются. Refresh продлевает тот же snapshot.

- `apps/api/migrations/202609050002_sessions.up.sql:3-16` — роли/права хранятся
  в session;
- `apps/api/src/session.ts:177-194` — authenticate строит context из snapshot;
- `apps/api/src/session.ts:225-250` — refresh переиспользует snapshot;
- `apps/api/src/session.ts:18-19` — refresh lifetime 30 дней.

**Сценарий отказа:** администратор снимает у пользователя `orders:write`, но не
отзывает все его sessions → существующий access token и последующие refresh
сохраняют старое разрешение до истечения/явного revoke.

**Уверенность:** подтверждено для модели sessions; API изменения ролей пока не
реализован, поэтому проявится при добавлении user/RBAC management.

**Исправление:** permission/version stamp с проверкой на каждом authenticate,
либо массовый revoke/update sessions в той же транзакции изменения ролей;
обязательный тест «право снято → старый token отказан».

### P2-5. Login ограничивает одинаковый email первыми 16 tenants

**Суть:** email уникален только внутри tenant, но SECURITY DEFINER-функция
возвращает максимум 16 principals по одному email; сервис проверяет пароль
только у них и отвергает вход также при нескольких совпадениях.

- `apps/api/migrations/202609050001_foundation.up.sql:25-35` — один email
  разрешён в разных tenants;
- `apps/api/migrations/202609050004_password_login.up.sql:63-68` — сортировка и
  `LIMIT 16`;
- `apps/api/src/password-auth.ts:358-379` — проверяются только возвращённые
  principals, успех допустим ровно при одном совпадении.

**Сценарий отказа:** один адрес состоит в 17 организациях, его нужный tenant
сортируется семнадцатым → верный пароль никогда не проверяется. Если одинаковый
пароль установлен в двух tenants, оба входа отклоняются как неоднозначные.

**Уверенность:** подтверждено. Требуемая продуктовая семантика multi-tenant
identity не зафиксирована, поэтому выбор UX (tenant slug/chooser/global user)
нужен владельцу.

**Исправление:** явный tenant selector либо глобальная identity + memberships;
не использовать молчаливый `LIMIT` как разрешение неоднозначности.

### P2-6. CI недетерминирован и не содержит security gates

**Суть:** обе jobs используют `npm install --no-audit`, хотя lockfile есть.
CI фиксирует только major Node 22, локальная среда не закреплена; actions заданы
плавающими tag `@v4`. Secret scanning, dependency audit и SAST отсутствуют.

- `.github/workflows/validate.yml:14-21`,
  `.github/workflows/validate.yml:61-83` — setup/install;
- `.github/workflows/validate.yml:1-112` — полный workflow без security jobs;
- `package.json:47-51` — `node >=20`, `packageManager: npm@10.9.2`, но нет
  `.nvmrc`/`.node-version`;
- фактическая audit-среда: Node `v26.7.0`, npm `11.19.0`, тогда как CI — Node 22.

**Сценарий отказа:** новая transitive-версия в допустимом диапазоне или новая
patch-версия runtime меняет install/build без изменения PR; утёкший секрет или
уязвимая зависимость проходит тот же зелёный workflow.

**Уверенность:** подтверждено. При этом локальные `npm audit --omit=dev` для
root и `apps/api/runtime` на проверенном lockfile сейчас сообщили
`found 0 vulnerabilities`; это не заменяет постоянный gate.

**Исправление:** `npm ci`, точный Node runtime для CI/dev/container, SHA-pinning
actions; отдельные blocking jobs для dependency audit, secret scan и SAST.

## Governance: защита `main` не подтверждена

Выполнить требование «подтвердить по API веток» из этой среды не удалось:
анонимный запрос к Forgejo
`/api/v1/repos/ochenstarik/business-platform/branch_protections/main` вернул
HTTP 404, а web UI перенаправил на login. `tea` и credential helper отсутствуют.
Токены/cookies не извлекались.

Поэтому утверждение задания «direct push запрещён, required CI и review не
обязательны» здесь имеет уверенность **подозрение**, а не «подтверждено».
Более того, текущий `PROJECT-STATUS.md:18` всё ещё говорит `protected: false`,
то есть внутренняя документация конфликтует с вводной задания.

**Риск при истинности вводной:** агент или maintainer может влить PR без
успешных status checks и независимого review; запрет прямого push сам по себе
не гарантирует качество merge.

**Нужная проверка владельцем/ревьюером:** авторизованно получить branch
protection и зафиксировать `enable_push`, whitelist, approvals и required
status checks; после этого обновить `PROJECT-STATUS.md`. Рекомендуемый baseline:
никакого прямого push, минимум одно независимое approval и обе CI jobs как
required.

## Изоляция, SQL, ввод, деньги и секреты — что проверено чисто

### RLS

Все созданные таблицы с `tenant_id` имеют `ENABLE` и `FORCE RLS` с
`USING/WITH CHECK` по `current_tenant_id()`: `users`, `roles`, `user_roles`,
`sessions`, `audit_log`, `consumed_refresh_tokens`, `contacts`, `companies`,
`warehouses`, `orders`, `order_lines`, `order_state_transitions`.
`tenants` изолируется по `id`. Основание —
`apps/api/migrations/202609050001_foundation.up.sql:58-80` и соответствующие
секции всех последующих миграций. Таблиц с `tenant_id` без policy не найдено.

Запросы сервисов часто намеренно не содержат application-level `tenant_id` и
полагаются на RLS. `ApplicationTransaction` валидирует ULID и устанавливает
локальные `app.tenant_id/user_id/request_id` до use case
(`apps/api/src/transaction.ts:21-42`). Это соответствует требованию
независимости от прикладного фильтра; проблема — отсутствие обязательного
живого теста в CI, P1-4.

### SQL injection и валидация

Пользовательские значения передаются параметрами. Найденная динамика SQL
строится из закрытых множеств: имя customer table выбирается только после
проверки `contact|company` (`apps/api/src/orders.ts:352-356`,
`apps/api/src/orders.ts:580-584`), filter clauses и sort-поля собираются из
allowlist. Доказуемой SQL injection не найдено.

Path/body/query ULID проходят `assertUlid`/`requiredUlid`; cursor подписан HMAC.
Отражения непроверенного ввода в HTML нет: API отдаёт JSON. `custom_fields`
возвращает сохранённые данные как JSON, поэтому HTML-клиент всё равно обязан
рендерить их как текст.

### Деньги и количества

В реализованном денежном пути нет `parseFloat`/`toFixed`; суммы идут через
`bigint`, `Money`, `priceOrder` и PostgreSQL `BIGINT`. Количество преобразуется
в `number` только после проверки `Number.MAX_SAFE_INTEGER`
(`apps/api/src/orders.ts:236-253`). Неотрицательность и часть равенств защищены
CHECK; недостающие равенства вынесены в P2-3.

### Секреты и история

Regex-проверка текущих tracked-файлов и 366 commits не обнаружила
высокоуверенных production-секретов. Два совпадения классифицированы как
синтетические данные: URI/пароль в `apps/api/tests/psql.test.ts:5-17` и удалённый
production `.env.example`, где все чувствительные значения содержали явные
placeholder-маркеры. Единственный текущий `.env`-подобный tracked-файл —
`apps/api/.env.example`.

Это не равно полноценному secret scan: `gitleaks`/`trufflehog` в среде нет, а
CI их не запускает (P2-6).

### Вакуумные тесты

`it.fails` и пустых `catch {}` в исходном коде/тестах не найдено. Найден один
обоснованный по локальному UX, но опасный для CI `describe.skipIf` — реальный
PostgreSQL/RLS suite из P1-4. Сгенерированные `dist/**` и vendored
`runtime/node_modules/**` не учитывались как исходные test-файлы.

## Отозванные выводы первого аудита

1. **«Backend <5%, заглушка» — отозвано.** `apps/api/src/server.ts:169-492`
   обслуживает 26 method/path вариантов; есть отдельные сервисы contacts,
   companies, dashboard, orders, history, sessions и login.
2. **«БД декларативна» — отозвано.** В `apps/api/migrations/` девять `*.up.sql`,
   есть pool (`apps/api/src/database-pool.ts`), мигратор, транзакция и request
   context. Это ещё не весь Pilot schema, но уже исполняемый слой.
3. **«Core почти пуст» — отозвано.** В `packages/core/src/` 21 TypeScript-модуль:
   money/rounding/pricing, inventory, audit history, events/outbox, ULID,
   Result, validation, state machines, import/export и time scheduling.
4. **«RLS только в архитектуре» — отозвано.** В миграциях есть `ENABLE + FORCE`
   и политики на всех tenant-таблицах; `krona_app` создаётся без `BYPASSRLS`.
   Остаётся P1-4: живой regression-test не обязателен в CI.
5. **«Нет auth» — отозвано.** Реализованы scrypt login,
   `find_login_principals`, sessions, подписанные access tokens, encrypted
   rotating refresh handles, revoke и permission checks
   (`apps/api/src/password-auth.ts`, `session.ts`, `authorization.ts`).
6. **«Тестов практически нет» — отозвано.** 57 исходных test-файлов; фактический
   запуск дал `755 passed | 1 skipped`.
7. **«F-01 in_review, PR #2 открыт» — отозвано.** На текущей доске W-01/F-01
   принят (`agents/assignments.yaml:35-43`), а `origin/main` содержит результат.

## Проверки и ограничения аудита

- `git fetch origin --prune`, `git switch main`, `git pull --ff-only` — успешно;
  проверен свежий Forgejo `main` от 6 сентября.
- `npm run check` — **не прошёл**: остановился на уже существующем
  `VALIDATION-REPORT.md: метаданные комплекта устарели — выполните npm run
  check:docs -- --write-stats`. По границе задания generated report не менялся.
- Отдельно `npm run lint`, `npm run typecheck`, `npm run build` — успешно;
  build: 15/15 packages.
- `npm test` — 56 test-файлов прошли, один пропущен; 755 тестов прошли, один
  пропущен.
- `npm audit --omit=dev` для root и `apps/api/runtime` — 0 известных
  уязвимостей на момент проверки.
- Forgejo branch-protection API не проверен из-за отсутствия авторизованной
  сессии; это явно не подменялось данными GitHub-зеркала.
- Падающий test-файл не добавлялся: граница задания разрешает изменить только
  этот отчёт. Для каждой находки выше приведён воспроизводимый сценарий.

## Приоритет действий

1. Перед любым внешним API-тестом закрыть P1-1, P1-2, P1-3 и P1-5 одним
   согласованным contract/API hardening набором.
2. Сделать PostgreSQL/RLS suite обязательным CI gate (P1-4).
3. Затем унифицировать ошибки и денежные DB-инварианты, обеспечить отзыв прав.
4. Авторизованно проверить и усилить protection `main`; починить
   воспроизводимость/security gates CI.
