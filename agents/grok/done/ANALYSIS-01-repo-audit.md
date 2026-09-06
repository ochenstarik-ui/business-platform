# ANALYSIS-01 — независимый аудит репозитория business-platform

**Дата:** 2026-09-06 (Asia/Novosibirsk)  
**Область:** `/workspace/business-platform` — `apps/api`, `apps/admin`, `apps/worker`, `packages/core`, `packages/db`, `packages/ui`, `packages/modules/*`, `api/openapi.yaml`, миграции `apps/api/migrations/**`  
**Метод:** только чтение — rg/Read по исходникам и миграциям на свежем `main` (`08e5cf4`), выборочный git log по путям секретов (без выгрузки значений), сверка OpenAPI ↔ реализация, трассировка auth/money/RLS/cursor/export. Исходники, миграции и тесты не изменялись; создан только этот отчёт.

Критерий: зелёный CI и принятые задачи не считаются доказательством корректности.

---

## 1. Security

### Находки (по убыванию опасности)

#### S-1. OpenAPI описывает деньги как integer int64, API отдаёт/принимает объект { amount_minor: string, currency_code }
1. **Дефект:** контракт `MoneyAmount` в OpenAPI несовместим с фактическим wire-форматом `MoneyTransport`; клиенты по спецификации сериализуют суммы как JS/int64 и теряют точность / ломают разбор.
2. **Где:** `api/openapi.yaml:1074-1080` (`MoneyAmount`: type integer, format int64); реализация — `packages/core/src/money.ts:18-21,81-92`, `apps/api/src/orders.ts:89-114,398-402,437-441`.
3. **Сценарий отказа:** клиент по OpenAPI шлёт `unit_price: 1000` (integer) или читает `total_amount: 9007199254740993` как number. API `fromTransport` требует `amount_minor: string` → 422; либо JS-клиент округляет сумму > `Number.MAX_SAFE_INTEGER`. В ответе заказ имеет `total: { amount_minor, currency_code }`, а не `total_amount: int64` (`orders.ts:437-441` vs `openapi.yaml:1369-1376`).
4. **Уверенность:** подтверждено
5. **Тест:** косвенно `packages/core/tests/core.test.ts`; прямого контрактного теста OpenAPI↔API нет.

#### S-2. IP rate-limit логина опирается на клиентский X-Forwarded-For без allowlist доверенных прокси
1. **Дефект:** `sourceAddress` берёт последний адрес из `X-Forwarded-For` без проверки, что запрос пришёл от доверенного reverse-proxy; можно вращать поддельные IP и ослабить `scope=source` лимита.
2. **Где:** `apps/api/src/server.ts:67-75`, логин `server.ts:214` → `password-auth.ts:305-306`.
3. **Сценарий отказа:** API доступен напрямую. Атакующий шлёт `X-Forwarded-For: 1.1.1.1`, затем `2.2.2.2` — каждый раз новый `subject_hash` для scope source. Лимит по account (email) остаётся, source throttling обходится.
4. **Уверенность:** подтверждено (код); риск высокий без жёсткого proxy.
5. **Тест:** отдельного теста на trust-proxy нет.

#### S-3. find_login_principals — SECURITY DEFINER + row_security = off
1. **Дефект:** единственный намеренный bypass RLS при логине; функция читает users/roles/tenants без tenant context. При ошибочном расширении SQL возможна массовая утечка учёток.
2. **Где:** `apps/api/migrations/202609050004_password_login.up.sql:16-72`; вызов `password-auth.ts:359`.
3. **Сценарий отказа:** сейчас `WHERE lower(email)=… LIMIT 16`, `REVOKE ALL FROM PUBLIC`, `GRANT EXECUTE TO krona_app`, `search_path` зафиксирован — утечки из коробки нет. Риск — регрессия тела функции.
4. **Уверенность:** подтверждено как привилегированный путь; активной дыры в текущем SQL не видно.
5. **Тест:** snapshot «DEFINER must stay minimal» отсутствует.

### Чистые подразделы Security

- **Tenant isolation / RLS:** сквозных дыр не нашёл. Все таблицы с `tenant_id` (и `tenants`) имеют `ENABLE` + `FORCE` RLS и политику `tenant_isolation` на `current_tenant_id()`: tenants, users, roles, user_roles, sessions, audit_log, consumed_refresh_tokens, contacts, companies, warehouses, orders, order_lines, order_state_transitions. Роль `krona_app`: `NOBYPASSRLS` (`202609050001_foundation.up.sql:9`). Контекст: `transaction.ts:30-32`. `auth_login_attempts` без `tenant_id`/RLS — осознанный глобальный rate-limit store. `schema_migrations` — служебная.
- **SQL injection:** параметризованные `$1…` в `apps/api/src/**`. Динамика — whitelist колонок / константы (`ORDER_SELECT`, `customerTable` только `'contacts'|'companies'`); ILIKE escape `%_\\` (`contacts.ts`, `companies.ts`). Склейки user input в SQL не нашёл.
- **Secrets:** `apps/api/.env.example` — пустые плейсхолдеры. В git history по `*.env` реальных ключей не найдено (CHANGEME-шаблоны). Значения секретов в отчёт не выносились.
- **Auth/sessions:** scrypt с проверкой параметров; `timingSafeEqual`; dummy-hash; account+source lockout; `minimumResponseMs`; JWT HS256+HMAC; refresh AES-256-GCM + reuse revoke; TTL 15m/30d. Солидно.
- **Cursors:** HMAC-SHA256, verify до parse (`paging.ts:60-94`); secret ≥ 32 bytes в сервисах. Подделка без секрета → `forged_cursor`. Cursor без `tenant_id`, но RLS не отдаст чужие строки.
- **XSS / reflection:** `dangerouslySetInnerHTML` не найден. ULID валидируются на границах.
- **CSV formula injection:** `data-export.ts` нейтрализует `=+-@`/TAB/CR. Ок.
- **ReDoS / prototype pollution:** `FORBIDDEN_KEYS` `__proto__`/`constructor`/`prototype` (`validation.ts:30`). Опасных user RegExp на write-path не нашёл.

---

## 2. Correctness

### Находки (по убыванию опасности)

#### C-1. Dashboard chart масштабирует выручку через Number(revenueMinor) / toFixed
1. **Дефект:** путь отображения денег в графике использует IEEE-754 number, ломая масштаб для `amount_minor` > `Number.MAX_SAFE_INTEGER`, хотя MoneyValue/formatters это запрещают.
2. **Где:** `packages/ui/src/dashboard/RevenueOrdersChart.tsx:14-21,65,84,100,106`; float fallback `apps/admin/src/dashboard/components/RevenueChartSlot.tsx:20` (`item.revenue * 100`).
3. **Сценарий отказа:** `revenueMinor` `"9007199254740993"` → `Number` даёт `9007199254740992`; оси/линия искажаются. Без `revenueMoney`: `revenue 184520.7 * 100` → float-копейки.
4. **Уверенность:** подтверждено
5. **Тест (vacuum):** `value.test.tsx` запрещает `Number`/`toFixed`/`parseFloat` только в whitelist value-файлов и не включает `RevenueOrdersChart`. `dashboard.test.tsx` — малые суммы.

#### C-2. OpenAPI Order / ListMeta расходятся с реализацией
1. **Дефект:** спецификация — `page`/`total_amount`/`line_total`/`MoneyAmount`; код — cursor-page и объектные money + breakdown (`subtotal`/`discount`/`base`/`tax`/`total`).
2. **Где:** `api/openapi.yaml:1012-1016,1088-1096,1364-1417` vs `apps/api/src/orders.ts:99-118,437-441`, ответы list с `next_cursor`/`has_more` в `server.ts`.
3. **Сценарий отказа:** SDK по OpenAPI ждёт `total_amount: number` и `meta.page`; получает `total.amount_minor: string` и `next_cursor`.
4. **Уверенность:** подтверждено
5. **Тест:** `orders.test.ts` фиксирует фактическую форму; drift-теста OpenAPI нет.

#### C-3. Outbox/worker не подключены к БД
1. **Дефект:** `packages/core/src/outbox.ts` есть, миграций outbox/events нет; `apps/worker` — stub. Audit в той же TX (`audit.ts`) ок; async publish отсутствует.
2. **Где:** `packages/core/src/outbox.ts`; `apps/worker/src/index.ts:1-14`; нет `CREATE TABLE outbox` в migrations.
3. **Сценарий отказа:** потребитель, ждущий outbox после `orders.create`, не получит событие ни при commit, ни при rollback.
4. **Уверенность:** подтверждено
5. **Тест:** unit pure outbox; e2e publish нет.

#### C-4. Нет DB CHECK base ↔ subtotal−discount с учётом tax_mode
1. **Дефект:** есть `total=base+tax` и `discount≤subtotal` (`202609060008_orders_api.up.sql:28-33,60-65`); нет mode-aware exclusive (`base+discount=subtotal`). Держится на app pricing.
2. **Где:** миграция; `packages/core/src/pricing.ts` (инварианты exclusive/inclusive в коде).
3. **Сценарий отказа:** прямой `UPDATE` может записать inconsistent exclusive breakdown — CHECK пропустит.
4. **Уверенность:** подозрение
5. **Тест:** `pricing.test.ts` in memory, не DB CHECK.

### Чистые подразделы Correctness

- **Money/qty write-path:** bigint minor units; `fromTransport` отвергает non-integer; DB `BIGINT` + constraints на orders/order_lines.
- **Inventory (core):** рационали, запрет negative stock; таблиц склада в миграциях ещё нет (только OpenAPI/заглушка модуля).
- **Locale/TZ:** `toISOString` / явный timeZone в scheduling; host TZ в money path не влияет.
- **Transactions + audit:** mutate + `INSERT audit_log` в одном `transaction.execute`; rollback откатывает оба.
- **Vacuum (кроме C-1):** массовых пустых `catch` / `it.fails` / скрывающих `skip` не нашёл; `describe.skipIf` для DB isolation обоснован.

---

## 3. Hygiene

### Находки (по убыванию опасности)

#### H-1. Пакеты-заглушки при живых docs/архитектуре
1. **Дефект:** `@krona/db` и `packages/modules/*` экспортируют только константы; реальные миграции в `apps/api/migrations`, домен в `apps/api/src`.
2. **Где:** `packages/db/src/index.ts:1-5`; `packages/modules/*/src/index.ts`; worker stub `apps/worker/src/index.ts`.
3. **Сценарий отказа:** `import` из `@krona/db` даёт только `KRONA_DB_VERSION`.
4. **Уверенность:** подтверждено

#### H-2. OpenAPI StockBalance как integer vs core rational inventory
1. **Дефект:** `api/openapi.yaml:1427-1442` — целые `on_hand`/`reserved`/`available`; `packages/core/src/inventory.ts:22-32` — рационали с unit.
2. **Сценарий отказа:** клиент по OpenAPI ждёт целые штуки; доменная модель — `Quantity`/`Rational`, дробные единицы измерения не представимы в контракте.
3. **Уверенность:** подтверждено

#### H-3. camelCase в login user vs snake_case elsewhere
1. **Дефект:** `serializeLogin` отдаёт `user.tenantId` + snake_case токены (`password-auth.ts:276-284`, `server.ts:91-106`); contacts/orders — snake_case.
2. **Сценарий отказа:** клиент с единым snake_case mapping ломается на login (`tenantId` вместо `tenant_id`).
3. **Уверенность:** подтверждено

### Чистые подразделы Hygiene

- Дублирования money/auth между пакетами не нашёл.
- Устаревшая документация: `VALIDATION-REPORT.md` не отражает OpenAPI drift по деньгам/пагинации.
- Главный сигнал мёртвого кода: stubs `modules` / `db` / `worker`.

---

## Сводка по severity

| Severity | Count | IDs |
|----------|------:|-----|
| critical | 0 | — |
| high     | 2 | S-1, S-2 |
| medium   | 4 | S-3, C-1, C-2, C-3 |
| low      | 2 | C-4, H-3 |
| info     | 2 | H-1, H-2 |

(S-3 — medium как привилегированный путь без активной утечки; H-1/H-2 — info.)

**Итого:** 10 находок (0 critical / 2 high / 4 medium / 2 low / 2 info). При перепроверке на `main@08e5cf4` состав и severity не изменились.

---

## Рекомендуемый порядок handoff ревьюеру

1. **S-1 + C-2** — выровнять OpenAPI `MoneyTransport` / Order / cursor с `apps/api`; контрактный тест.
2. **S-2** — trust-proxy / игнор клиентского XFF без verified hop.
3. **C-1** — убрать `Number`/`toFixed` с chart money path; расширить vacuum-test.
4. **C-3 / H-1** — outbox table+worker или явно not-shipped.
5. **S-3** — snapshot `find_login_principals`; не расширять без review.
6. **C-4 / H-2 / H-3** — остаток спринта.

**Blockers:** критических RLS/auth дыр нет; блокером интеграций считать S-1/C-2 (контракт денег и пагинации).
