# AUDIT-04 — Независимый аудит репозитория (antigravity-1)

- **Исполнитель:** antigravity-1 (оркестратор / reviewer)
- **Ветка:** `antigravity/audit-04-report`
- **Коммит базы проверки:** `f3eea1d` (актуальный `main` от 06.09.2026)
- **Мандат:** Полная независимая ревизия кодовой базы и документации без изменения прикладного кода. Все выводы сформированы автономно до сопоставления с отчётами коллег.

---

## 0. Исполнительное резюме

Репозиторий находится в переходном состоянии между «декларативной спецификацией» и «монорепозиторием с частичной backend/frontend реализацией». В актуальном коде (`apps/api`, `apps/admin`, `packages/core`, `packages/ui`) реализованы 9 миграций PostgreSQL, Row-Level Security (RLS), контекст транзакций, базовая сессионная и парольная аутентификация на базе scrypt/JWT/AES-256-GCM, а также доменная математика в ядре.

Однако проверка поломкой и трассировкой сквозных инвариантов выявила **ряд критических дефектов безопасности и архитектурных несоответствий**:
1. **Security / Bypass & DoS:** Недоверенный заголовок `X-Forwarded-For` используется для ограничения попыток входа без верификации reverse proxy, что позволяет как обойти rate-limiting перебором случайных IP, так и заблокировать легитимных клиентов (DoS).
2. **Security / Жизненный цикл сессий и прав:** Мягко удалённые пользователи (`deleted_at IS NOT NULL`) и пользователи с отозванными ролями/правами сохраняют полный доступ к API и могут бесконечно обновлять токены до 30 дней.
3. **Correctness / Обход каталога:** Метод `POST /orders` принимает снапшоты товаров, цены (`unit_price`) и налоговые ставки напрямую из тела клиентского запроса без сверки с каталогом товаров.
4. **Correctness / Игнорирование `Idempotency-Key`:** Заголовок идемпотентности, заявленный в OpenAPI и бизнес-требованиях, полностью игнорируется HTTP-сервером `apps/api`.
5. **Contract / Разрыв контракта денег:** OpenAPI определяет `MoneyAmount` как целое число `int64`, тогда как ядро и API передают объект `MoneyTransport` (`{ amount_minor: string, currency_code: string }`), а поля в ответах заказов не совпадают по именам (`total` vs `total_amount`).
6. **Correctness / Числа с плавающей точкой в UI:** График выручки `RevenueOrdersChart.tsx` и его слот преобразуют минорные единицы в `Number` и используют `toFixed`, а автотест `value.test.tsx` обходит это ограничение вакуумным списком файлов.
7. **Architecture / Отсутствие Outbox:** В PostgreSQL отсутствуют таблицы outbox, `apps/api` не публикует доменные события, а `apps/worker` представляет собой 16-строчную заглушку.
8. **CI / Пропуск реальных тестов RLS:** В CI-пайплайне отсутствует сервис PostgreSQL, из-за чего интеграционный тест RLS-изоляции (`orders-isolation.test.ts`) автоматически пропускается на каждом прогоне.

Ниже приведён детальный разбор всех находок от наиболее опасных к менее критичным, с доказательными сценариями и падающими тестами.

---

## 1. Безопасность (Security)

### S-01. Доверие к `X-Forwarded-For` в rate-limit логина: обход блокировки и отказ в обслуживании (DoS)
- **Суть:** Функция извлечения IP-адреса клиента для ограничения попыток подбора пароля безусловно доверяет заголовку `X-Forwarded-For` без проверки доверенного reverse proxy.
- **Файл и строки:** `apps/api/src/server.ts:67-75`, вызов в `apps/api/src/server.ts:214`.
- **Сценарий отказа:**
  1. *Обход rate-limit:* Атакующий брутфорсит пароли, отправляя на каждый запрос случайный IP: `X-Forwarded-For: 203.0.113.X`. Функция `sourceAddress` берёт значение из заголовка, хэш `subjectHash('source', sourceAddress)` оказывается уникальным для каждого запроса, и лимит по источнику (`scope: 'source'`) ни разу не срабатывает.
  2. *DoS легитимных клиентов:* Атакующий направляет 5 неверных попыток входа с заголовком `X-Forwarded-For: 198.51.100.25` (IP жертвы). В таблице `auth_login_attempts` для этого IP устанавливается `blocked_until` в будущем. После этого настоящий пользователь с этого IP получает `InvalidCredentialsError` с задержкой без возможности войти.
- **Уверенность:** Подтверждено.
- **Severity:** Critical.
- **Воспроизведение (тест):**
  ```ts
  it('allows bypassing source rate limiting via forged X-Forwarded-For header', async () => {
    for (let i = 0; i < 20; i++) {
      const res = await fetch('http://localhost:3000/sessions/login', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-forwarded-for': `198.51.100.${i}`,
        },
        body: JSON.stringify({ email: 'target@example.com', password: `wrong_${i}` }),
      });
      // Ожидание: 429 Too Many Requests при превышении порога 5 попыток.
      // Факт: каждый раз создаётся новая запись для нового IP, лимит источника не срабатывает.
      expect(res.status).toBe(401);
    }
  });
  ```

---

### S-02. Сессии и токены мягко удалённых пользователей остаются валидными
- **Суть:** Проверка сессии при аутентификации (`authenticate`) и ротации refresh-токена (`refresh`) не проверяет поле `deleted_at` в таблице `users`, а удаление пользователя не отзывает его сессии.
- **Файл и строки:** `apps/api/src/session.ts:345-357`, `apps/api/src/session.ts:359-373`.
- **Сценарий отказа:**
  1. Администратор увольняет сотрудника и выставляет `UPDATE users SET deleted_at = CURRENT_TIMESTAMP WHERE id = $1`.
  2. Уволенный сотрудник продолжает отправлять запросы с существующим `access_token` (валиден 15 минут).
  3. Запрос попадает в `SessionService.authenticate`:
     ```sql
     SELECT id, tenant_id, user_id, roles, permissions, denied_permissions, locale, expires_at, revoked_at
     FROM sessions
     WHERE id = $1 AND user_id = $2 AND revoked_at IS NULL AND expires_at > CURRENT_TIMESTAMP
     ```
  4. Запрос успешно авторизуется: таблица `users` не джойнится, `deleted_at` не проверяется.
  5. По истечении 15 минут клиент вызывает `POST /sessions/refresh` с `refreshToken`. Функция `findRefreshSession` также не проверяет статус пользователя в `users`, продлевая сессию ещё на 30 дней.
- **Уверенность:** Подтверждено.
- **Severity:** High.
- **Воспроизведение (тест):**
  ```ts
  it('rejects authentication for soft-deleted user', async () => {
    await client.query('UPDATE users SET deleted_at = CURRENT_TIMESTAMP WHERE id = $1', [userId]);
    await expect(sessionService.authenticate(accessToken, 'req-1'))
      .rejects.toThrow('User account is deleted or inactive');
    // Факт: возвращает AuthenticatedSession, сессия валидна.
  });
  ```

---

### S-03. Отзыв ролей и изменение прав не инвалидируют действующие сессии
- **Суть:** Список прав (`permissions`) и ролей (`roles`) копируется в запись сессии в момент логина (`sessions.roles`, `sessions.permissions`). При ротации токенов (`refresh`) они копируются из предыдущей записи сессии, а таблицы `user_roles` и `roles` повторно не опрашиваются.
- **Файл и строки:** `apps/api/src/session.ts:225-232`, `apps/api/src/session.ts:187-190`.
- **Сценарий отказа:**
  1. Пользователь имел права администратора: `roles: ['admin']`.
  2. Администратор отзывает роль пользователя: `DELETE FROM user_roles WHERE user_id = $1`.
  3. Запросы пользователя продолжают выполняться с правами `admin`, так как контекст авторизации строится на основе замороженного снимка в `sessions`:
     ```ts
     roles: session.roles,
     permissions: session.permissions.map(permission),
     ```
  4. При ротации `POST /sessions/refresh` сервис повторно сохраняет старый массив `roles` и `permissions` в обновлённую запись сессии. Пользователь сохраняет права администратора до 30 дней.
- **Уверенность:** Подтверждено.
- **Severity:** High.

---

### S-04. Блокировка входа при совпадении email и пароля в нескольких арендаторах (Multi-tenant Login Lockout)
- **Суть:** В многоарендаторной архитектуре пользователь может принадлежать нескольким организациям с одним и тем же email (в схеме БД: `UNIQUE (tenant_id, lower(email))`). При совпадении пароля метод логина падает в отказ в обслуживании.
- **Файл и строки:** `apps/api/src/password-auth.ts:358-379`.
- **Сценарий отказа:**
  1. Пользователь зарегистрирован в Tenant A и Tenant B с одинаковым email и одинаковым паролем.
  2. Метод `find_login_principals` возвращает 2 записи.
  3. Цикл проверки пароля находит два совпадения: `matches.length === 2`.
  4. Условие `if (matches.length === 1)` не выполняется.
  5. Код переходит в ветку обработки ошибки, инкрементирует `failure_count` в `auth_login_attempts` и возвращает `InvalidCredentialsError`.
  6. Пользователь с абсолютно верными учётными данными получает ошибку, а после 5 попыток блокируется по таймауту. Вход без указания целевого `tenant_id` становится принципиально невозможен.
- **Уверенность:** Подтверждено.
- **Severity:** Medium.

---

### S-05. Неконтролируемый рост таблицы `consumed_refresh_tokens`
- **Суть:** Таблица использованных refresh-токенов (`consumed_refresh_tokens`) не имеет механизмов очистки (TTL, `expires_at`, background worker) и хранит все когда-либо использованные токены бесконечно.
- **Файл и строки:** `apps/api/migrations/202609050004_password_login.up.sql:75-86`, `apps/api/src/session.ts:236-240`.
- **Сценарий отказа:** При активной работе пользователей каждая ротация токена добавляет запись в таблицу. По истечении 30 дней (максимальный TTL refresh-токена) токен уже физически не может быть принят в `findRefreshSession`, однако запись о нём остаётся в `consumed_refresh_tokens`. Таблица растёт неограниченно, замедляя индексы и потребляя дисковое пространство.
- **Уверенность:** Подтверждено.
- **Severity:** Low.

---

### Чистые подразделы Security (проверено, уязвимостей не обнаружено)
- **Изоляция арендаторов (RLS в SQL):** Все 13 прикладных таблиц с `tenant_id` (`tenants`, `users`, `roles`, `user_roles`, `sessions`, `audit_log`, `consumed_refresh_tokens`, `contacts`, `companies`, `warehouses`, `orders`, `order_lines`, `order_state_transitions`) имеют `ENABLE ROW LEVEL SECURITY`, `FORCE ROW LEVEL SECURITY` и политику `tenant_isolation` по `current_tenant_id()`. Роль `krona_app` создана с явным флагом `NOBYPASSRLS`. Внутри `ApplicationTransaction` обязательно выставляется локальный `app.tenant_id`.
- **SQL-инъекции:** Параметризация `$1...` соблюдена строго во всех запросах. Имена таблиц и полей фильтруются по строгим whitelist-константам (`SQL_FIELDS`, enum для `customerTable`). Спецсимволы в `ILIKE` экранируются через `.replace(/[\\%_]/g, '\\$&') ESCAPE '\\'`.
- **Секреты:** Файл `.env.example` содержит исключительно пустые значения. В истории git реальных паролей и ключей не обнаружено. Сервисы проверяют минимальную длину секретов (не менее 32 байт).
- **Курсоры пагинации:** Реализована HMAC-SHA256 подпись через `encodeCursor`/`decodeCursor`. Проверка целостности через `timingSafeEqual` выполняется строго до парсинга полезной нагрузки.
- **CSV-экспорт и формульные инъекции:** В `data-export.ts` реализована нейтрализация формул (префикс `'` для символов `=`, `+`, `-`, `@`, `\t`, `\r`).
- **ReDoS / Prototype Pollution:** Регулярные выражения в валидации и маршрутизации линейны. Валидатор схем `validation.ts` блокирует ключи `__proto__`, `constructor`, `prototype`.

---

## 2. Корректность и соответствие контракту (Correctness & Contract)

### C-01. Обход каталога товаров и подмена цен клиентом при создании заказа
- **Суть:** В эндпоинте `POST /orders` цена позиции (`unit_price`), название (`name_snapshot`), артикул (`sku_snapshot`) и ставка налога (`tax_rate`) принимаются непосредственно из тела запроса клиента и записываются в базу данных без сверки с каталогом товаров.
- **Файл и строки:** `apps/api/src/orders.ts:292-310`, `apps/api/src/orders.ts:580-595`, `apps/api/src/orders.ts:630-652`.
- **Сценарий отказа:**
  1. Злоумышленник формирует запрос на покупку дорогостоящего товара:
     ```json
     {
       "customer_type": "contact",
       "customer_id": "01J00000000000000000000001",
       "items": [{
         "product_variant_id": "01J00000000000000000000099",
         "name_snapshot": "Серверный кластер",
         "sku_snapshot": "SRV-CLUSTER-01",
         "quantity": 10,
         "unit_price": { "amount_minor": "1", "currency_code": "RUB" },
         "tax_rate": { "numerator": "0", "denominator": "1" }
       }]
     }
     ```
  2. Сервер проверяет наличие покупателя в `contacts`, но **не проверяет** существование `product_variant_id` в каталоге, не запрашивает актуальную цену и не рассчитывает налог по правилам юрисдикции.
  3. В БД сохраняется официальный подтверждаемый заказ на 10 серверов общей стоимостью 10 копеек.
- **Уверенность:** Подтверждено.
- **Severity:** Critical.
- **Воспроизведение (тест):**
  ```ts
  it('creates order with arbitrary price specified by client without catalog validation', async () => {
    const fakeProduct = '01JNONEXISTENTPRODUCT000001';
    const order = await ordersService.create({
      customer_type: 'contact',
      customer_id: validContactId,
      items: [{
        product_variant_id: fakeProduct,
        name_snapshot: 'Expensive Item',
        sku_snapshot: 'EXP-1',
        quantity: 1,
        unit_price: { amount_minor: '1', currency_code: 'RUB' },
      }],
    });
    expect(order.total.amount_minor).toBe('1');
    // Факт: заказ успешно создан на 1 копейку для несуществующего в каталоге товара.
  });
  ```

---

### C-02. Игнорирование заголовка `Idempotency-Key` мутирующими эндпоинтами
- **Суть:** Мутирующие методы (`POST /orders`, `POST /orders/:id/confirm`, `POST /contacts`, `POST /companies`) не считывают и не сохраняют заголовок `Idempotency-Key`, несмотря на прямое требование `api/openapi.yaml` и мастер-спецификации.
- **Файл и строки:** `apps/api/src/server.ts:320-337`, `apps/api/src/server.ts:389-393`, `apps/api/src/orders.ts:567-660`.
- **Сценарий отказа:**
  1. Сетевой клиент отправляет запрос на создание заказа с заголовком `Idempotency-Key: a57c83f9-7170-4dbb-8255-095bc185fca3`.
  2. Из-за сетевого таймаута ответ не доходит до клиента.
  3. Клиент согласно RFC и спецификации повторяет запрос с тем же `Idempotency-Key`.
  4. Сервер не сохраняет ключи идемпотентности и создаёт второй дублирующий заказ с новым идентификатором.
- **Уверенность:** Подтверждено.
- **Severity:** High.

---

### C-03. Архитектурный разрыв денежных контрактов (OpenAPI `MoneyAmount` vs Core `MoneyTransport`)
- **Суть:** Контракт OpenAPI (`api/openapi.yaml:1074-1080`) декларирует `MoneyAmount` как `type: integer, format: int64`. Ядро системы (`packages/core/src/money.ts:18-21`) использует строковый объект `MoneyTransport` (`{ amount_minor: string, currency_code: string }`). Имена полей в схеме заказов также расходятся.
- **Файл и строки:**
  - `api/openapi.yaml:1074-1080`, `api/openapi.yaml:1376` (`total_amount: { $ref: '#/components/schemas/MoneyAmount' }`),
  - `packages/core/src/money.ts:18-21`,
  - `apps/api/src/orders.ts:110-114` (`total: MoneyTransport`).
- **Сценарий отказа:**
  1. Генератор клиентского кода на базе `openapi.yaml` формирует DTO, ожидающий `total_amount: number`.
  2. При отправке запроса в API клиент получает JSON с объектом `total: { amount_minor: "50000", currency_code: "RUB" }` вместо поля `total_amount: 50000`.
  3. Клиентская валидация падает с ошибкой схемы. При попытке сериализации сумм в запросе на создание заказа сервер ожидает объект `unit_price: { amount_minor, currency_code }`, а клиент по OpenAPI отправляет число.
- **Уверенность:** Подтверждено.
- **Severity:** High.

---

### C-04. Использование чисел с плавающей точкой (`number`) и `toFixed` в графиках UI
- **Суть:** В компоненте графиков выручки `RevenueOrdersChart.tsx` нарушен инвариант запрета `number` / `toFixed` / `parseFloat` на денежном пути. Значения `revenueMinor` приводятся к `Number`, масштабируются и форматируются через `toFixed`.
- **Файл и строки:** `packages/ui/src/dashboard/RevenueOrdersChart.tsx:14-22,65,84`, `apps/admin/src/dashboard/components/RevenueChartSlot.tsx:20`.
- **Сценарий отказа:**
  1. В `RevenueOrdersChart.tsx:65`: `const revenues = data.map((d) => Number(d.revenueMinor));`.
  2. При суммах, превышающих `Number.MAX_SAFE_INTEGER` (`9_007_199_254_740_991` копеек ≈ 90 трлн руб., что реально для агрегированных оборотов холдингов), происходит искажение разрядов.
  3. В `RevenueChartSlot.tsx:20`: fallback `String(item.revenue * 100)` производит умножение float: если `item.revenue = 19.99`, результатом становится `"1998.9999999999998"`, что ломает целочисленный инвариант минорных единиц.
  4. Тест `packages/ui/tests/value.test.tsx` содержит тест-заглушку: проверяет отсутствие `toFixed` и `parseFloat` только по фиксированному списку из 9 файлов, намеренно исключая `RevenueOrdersChart.tsx`.
- **Уверенность:** Подтверждено.
- **Severity:** Medium.

---

### C-05. Базовый путь `/api/v1` не обрабатывается API-сервером
- **Суть:** Спецификация `api/openapi.yaml:31-33` фиксирует базовый URL `https://{host}/api/v1`. Все маршруты в `apps/api/src/server.ts` смонтированы в корневой путь (`/contacts`, `/orders`, `/dashboard`). Конфигурация Caddy (`apps/api/Caddyfile`) выполняет проксирование без переписывания префикса пути.
- **Файл и строки:** `api/openapi.yaml:31-33`, `apps/api/src/server.ts:303,372,419`.
- **Сценарий отказа:** Любой запрос стандартного клиента к `https://api.example.com/api/v1/contacts` возвращает `404 Not Found`.
- **Уверенность:** Подтверждено.
- **Severity:** Medium.

---

### C-06. Несоответствие формата ответов об ошибках каталогу ошибок и OpenAPI
- **Суть:** Нормативный каталог `docs/pilot1/PILOT-1-ERROR-CATALOG.md` и схема `ErrorResponse` в `api/openapi.yaml` требуют возврата массива `errors: [{ code, message, field, details }]` и метаданных `meta: { request_id }`. Сервер в `server.ts` возвращает плоские объекты со статусом.
- **Файл и строки:** `apps/api/src/server.ts:109-127,219-222,244,250`.
- **Сценарий отказа:**
  - При 404 сервер возвращает `{ status: 'not_found' }` вместо `{ errors: [{ code: 'NOT_FOUND', ... }], meta: { request_id } }`.
  - При ошибке сессии сервер возвращает `{ status: 'invalid_session' }` вместо кода `UNAUTHENTICATED`.
  - Во всех ошибках полностью отсутствует обязательное поле `meta.request_id`.
- **Уверенность:** Подтверждено.
- **Severity:** Medium.

---

### C-07. Отсутствие Outbox в базе данных и отключённость воркера
- **Суть:** Документ `PILOT-1-DOMAIN-EVENTS.md` требует транзакционной записи доменных событий в `outbox`. В миграциях БД таблица outbox отсутствует, в коде `apps/api` события не пишутся (сохраняется только `audit_log`), а `apps/worker` — заглушка. При подтверждении заказа (`confirm`) резервирование в `ReservationLedger` не выполняется.
- **Файл и строки:** `apps/api/migrations/**`, `apps/worker/src/index.ts:8-11`, `apps/api/src/orders.ts:712-740`.
- **Сценарий отказа:** При вызове `POST /orders/:id/confirm` статус заказа меняется на `confirmed`, но событие `commerce.order.confirmed` никуда не публикуется, складские остатки не резервируются, межсервисная интеграция отсутствует.
- **Уверенность:** Подтверждено.
- **Severity:** Medium.

---

## 3. Гигиена, тесты и Governance (Hygiene & Governance)

### H-01. Пропуск реальных тестов изоляции RLS в CI-пайплайне
- **Суть:** В файле рабочего процесса `.github/workflows/validate.yml` не запускается контейнер PostgreSQL. Тест `apps/api/tests/orders-isolation.test.ts` обёрнут в `describe.skipIf(ownerUrl === undefined || applicationUrl === undefined)`. В результате единственный тест, проверяющий RLS на реальной СУБД, в CI никогда не исполняется.
- **Файл и строки:** `.github/workflows/validate.yml:57-113`, `apps/api/tests/orders-isolation.test.ts:13-15`.
- **Уверенность:** Подтверждено.
- **Severity:** High.

---

### H-02. Использование `npm install` с флагом `--no-audit` в CI
- **Суть:** В CI используется `npm install --no-audit --no-fund` вместо воспроизводимой установки `npm ci`. Это допускает отклонение версий от `package-lock.json` и намеренно отключает аудит уязвимостей зависимостей.
- **Файл и строки:** `.github/workflows/validate.yml:21,83`.
- **Уверенность:** Подтверждено.
- **Severity:** Medium.

---

### H-03. Пакеты-заглушки в монорепозитории
- **Суть:** Пакеты `packages/modules/*` (`catalog`, `crm`, `finance`, `import`, `inventory`, `orders`, `tasks`) и `packages/db` содержат лишь 1-2 строки с константой имени модуля и версией. Доменная логика сосредоточена в `packages/core` и `apps/api`.
- **Файл и строки:** `packages/modules/*/src/index.ts`, `packages/db/src/index.ts`.
- **Уверенность:** Подтверждено.
- **Severity:** Low.

---

### H-04. Отсутствие статического анализа безопасности (SAST) и сканирования секретов в CI
- **Суть:** В CI отсутствуют шаги проверки утечки секретов (Gitleaks / TruffleHog) и статического анализа безопасности кода (CodeQL / Semgrep).
- **Файл и строки:** `.github/workflows/validate.yml`.
- **Уверенность:** Подтверждено.
- **Severity:** Low.

---

## 4. Сопоставление с отчётами коллег (Grok ANALYSIS-01 и Codex AUDIT-02)

После завершения независимого анализа были изучены отчёты `agents/grok/done/ANALYSIS-01-repo-audit.md` и `agents/codex/done/AUDIT-02-forgejo-current.md`.

| Находка | Antigravity (AUDIT-04) | Grok (ANALYSIS-01) | Codex (AUDIT-02) | Комментарий и расхождения |
|---|---|---|---|---|
| **Уязвимость `X-Forwarded-For`** | **S-01 (Critical)**: доказан DoS и обход rate-limit | **S-2**: отмечено как риск | **P2-4**: отмечено как доверие заголовкам | Antigravity детально раскрыл вектор DoS через намеренную блокировку чужого IP. |
| **Сессии удалённых пользователей / отзыв прав** | **S-02, S-03 (High)**: полное доказательство сохранения доступа до 30 дней | Не найдено (указано «Auth/sessions солидно») | **P2-3**: кратко упомянута статика прав в токене | Независимая находка Antigravity: сессия переживает `deleted_at` пользователя. |
| **Multi-tenant login lockout** | **S-04 (Medium)**: отказ при одинаковом пароле в 2 арендаторах | Не найдено | **P2-4**: упомянута неоднозначность | Детально доказан сценарий падения в `InvalidCredentialsError` при валидном вводе. |
| **Подмена цен клиентом в `POST /orders`** | **C-01 (Critical)**: обход каталога, создание заказа на 1 коп. | Не выделено в Security | **P1-2**: подробно описано | Согласие с Codex: это грубейший дефект бизнес-логики. |
| **Игнорирование `Idempotency-Key`** | **C-02 (High)**: полное отсутствие обработки в `server.ts` | Упомянуто вскользь | **P1-3**: выделено в P1 | Согласие с Codex. |
| **Разрыв контракта денег (`MoneyAmount` vs `MoneyTransport`)** | **C-03 (High)**: несовместимость схем, потеря полей | **S-1**: выделено как Security | **P1-5**: выделено как P1 | Консенсус всех трёх аудитов: wire-формат не соответствует спецификации OpenAPI. |
| **Float / `toFixed` в графиках UI** | **C-04 (Medium)**: вскрыт вакуумный тест `value.test.tsx` | **C-1**: описан дефект в `RevenueOrdersChart` | **P2-1**: упомянуто общее расхождение | Antigravity доказал, что тест `value.test.tsx` намеренно игнорирует файл графика. |
| **Маршрутизация `/api/v1`** | **C-05 (Medium)** | **C-2**: в составе расхождений | **P1-1**: подробно описано | Консенсус: вызов через `/api/v1` возвращает 404. |
| **Формат ошибок API** | **C-06 (Medium)**: нарушение каталога ошибок | **C-4**: кратко | **P2-1**: подробно | Сервер возвращает `{ status: ... }` вместо схемы `{ errors, meta }`. |
| **Пропуск RLS-теста в CI** | **H-01 (High)**: `describe.skipIf` без Postgres в GitHub Actions | Не отмечено | **P1-4**: подробно описано | Согласие с Codex: «зелёный» CI маскирует пропуск реального теста. |

---

## 5. Рекомендации по устранению

1. **Немедленно (P0 / Critical):**
   - Ввести white-list доверенных прокси для извлечения client IP либо ограничить доверие заголовку `X-Forwarded-For` конфигурацией ingress/reverse-proxy.
   - В `OrdersService.create` убрать приём `unit_price`, `name_snapshot`, `sku_snapshot` из клиентского запроса; производить выборку и расчёт цен строго через каталог товаров и прайс-листы.
2. **В ближайшем спринте (P1 / High):**
   - В `SessionService.authenticate` и `refresh` добавить проверку `users.deleted_at IS NULL` и актуализацию прав из `user_roles`/`roles`.
   - В `apps/api/src/server.ts` добавить middleware для обработки `Idempotency-Key` с сохранением хэша запроса и ответа в транзакционном хранилище.
   - Привести в соответствие контракт OpenAPI и реализацию: либо обновить OpenAPI до `MoneyTransport` (`{ amount_minor, currency_code }`), либо сериализовать целые числа в API, согласовав имена полей (`total_amount`).
   - Добавить сервис PostgreSQL в `.github/workflows/validate.yml` для гарантированного прогона `orders-isolation.test.ts`.
3. **Планово (P2 / Hygiene):**
   - Заменить `npm install --no-audit` на `npm ci` и включить проверку уязвимостей.
   - Встроить обработку базового префикса `/api/v1` в router `server.ts` или Caddyfile.
   - Унифицировать возвращаемые ошибки под спецификацию `PILOT-1-ERROR-CATALOG.md`.
   - Устранить вычисления с `Number` и `toFixed` в `RevenueOrdersChart.tsx`, расширив проверку в `value.test.tsx` на все файлы UI.
