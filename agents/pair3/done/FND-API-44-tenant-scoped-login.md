# FND-API-44 — второй шаг входа: почта и пароль внутри найденной организации

> Полоса `pair3`, пакет `apps/api` — свой для полосы. Ветка: `pair3/tenant-scoped-login`.
> Кодер — только `apps/api/src/**` и `apps/api/migrations/**`, тестировщик — только `apps/api/tests/**`.

## Зачем

Вход устроен как в Битрикс24 (решение владельца 2026-09-15): адрес организации →
почта и пароль → код второго фактора, если он включён. Шаг 1 сделан в FND-API-43:
`POST /sessions/domain` показывает название организации.

Сегодня пароль проверяется функцией `find_login_principals(candidate_email)`. Она ищет
пользователя с этой почтой **во всех организациях сразу**. Ревью замысла входа (Fable)
и аудит Codex (AUD-001) указали на два следствия:

- счётчик неудач по учётной записи считается по почте без организации — чужая
  организация с тем же адресом почты делит с вами блокировку;
- при успешном входе сбрасывается и счётчик **источника**, так что, зная один
  свой пароль, можно перемежать им перебор чужих и обнулять блокировку.

Эта задача — **только шаг 2** внутри организации. Второй фактор — позже.

Попутно закрывается пропуск постановки FND-API-43: служба поиска организации
не проверяет длину секрета счётчика, а вход проверяет.

Проверено поиском: входа с адресом организации в `apps/api/src` нет;
`normalizeLoginEmail` вызывается только в `db/bootstrap-plan.ts`. Админка
(`apps/admin`) шлёт `POST /sessions/login` с почтой и паролем — **этот путь не ломать**.

## Что сделать

### 1. Миграция `202609160020_tenant_login_principal` (только добавление)

`up`: новая функция

```
find_tenant_login_principal(candidate_domain TEXT, candidate_email TEXT)
```

- Возвращает **те же колонки**, что `find_login_principals`: `user_id`, `tenant_id`, `email`,
  `password_hash`, `locale`, `roles`, `permissions` — и так же их собирает.
- Организация — через `tenant_domains.domain = candidate_domain` (точное равенство).
- Пользователь — `users.tenant_id` этой организации, `lower(users.email) = candidate_email`,
  `users.deleted_at IS NULL`. Уникальный индекс `users_tenant_email_active_idx` гарантирует
  не больше одной строки.
- `LANGUAGE sql STABLE SECURITY DEFINER`, `SET search_path = pg_catalog, public`,
  `SET row_security = off` — как у `find_login_principals`.
- `REVOKE ALL … FROM PUBLIC`, `GRANT EXECUTE … TO krona_app`.
- `find_login_principals` **не удалять и не менять**.

`down`: удалить новую функцию и строку версии. Обе части — в `BEGIN;` … `COMMIT;`.

Кодер вправе дополнить `apps/api/src/db/isolation-test.ts`:
- адрес организации A с почтой пользователя A даёт одну строку;
- адрес организации B с почтой пользователя A — ноль строк;
- несуществующий адрес — ноль строк.

Ревьюер применит миграцию на свежей базе домашнего сервера.

### 2. Служба входа — `apps/api/src/password-auth.ts`

Новый метод рядом со старым `login` (его **не менять**):

```
loginToTenant(domain: string, email: string, password: string,
              sourceAddress: string, requestId: string): Promise<LoginResult>
```

1. Как в `login`: засечь время, **любой** исход — не раньше `minimumResponseMs`.
2. `normalizeTenantDomain(domain)` и `normalizeLoginEmail(email)` из `@krona/core`.
   Любой отказ, пустой пароль — `InvalidCredentialsError`. Перед ответом выполнить
   `verifyPassword(password, null, …)`, как при несуществующей почте, чтобы по времени
   нельзя было отличить неверный формат.
3. Счётчики:
   - учётная запись — `scope = 'account'`, HMAC от `account` + нулевой байт + адрес
     организации + нулевой байт + почта. **Организация входит в ключ**;
   - источник — `scope = 'source'`, как сейчас.
4. Заблокирован любой из двух — выждать остаток и `InvalidCredentialsError`,
   за пользователем в базу не ходить.
5. `SELECT * FROM find_tenant_login_principal($1, $2)` с нормализованными адресом и почтой.
   Нет строки или пароль не подошёл — неудача для обоих счётчиков по той же формуле,
   что в `login`, и `InvalidCredentialsError`.
6. **Успех удаляет только строку счётчика учётной записи.** Строка источника остаётся.
7. Всё — в одной транзакции со `SELECT … FOR UPDATE`, как в `login`.
8. Выпуск сессии и форма `LoginResult` — как в `login`.

### 3. Маршрут — `apps/api/src/server.ts`

`POST /sessions/login`:
- если в теле есть поле `domain` — это вход внутри организации: нужна новая необязательная
  опция сервера `tenantLoginService?: Pick<PasswordAuthenticationService, 'loginToTenant'>`;
  нет её — `503 { "status": "authentication_unavailable" }`;
- `domain`, `email` или `password` не строка — `401 { "status": "invalid_credentials" }`;
- без поля `domain` — **прежний путь без изменений**.

Неверный адрес организации, неверная почта и неверный пароль дают **один и тот же**
`401 { "status": "invalid_credentials" }`. Введённые значения в ответ не возвращать.
`startApi` передаёт в новую опцию тот же экземпляр `PasswordAuthenticationService`.

Тип опции `loginService` не менять: на нём держатся существующие проверки.

### 4. Секрет службы поиска — `apps/api/src/tenant-domain-lookup.ts`

И в `tenantDomainLookupOptionsFromEnvironment`, и в конструкторе
`TenantDomainLookupService`: секрет короче 32 байт в UTF-8 — ошибка
`AUTH_RATE_LIMIT_SECRET must be at least 32 bytes`, как в `password-auth.ts`.

## Чего не делать

- `find_login_principals`, метод `login` и путь без `domain` не удалять и не менять —
  админка на них держится; отключение старого пути — отдельное решение.
- Второй фактор, восстановление пароля, регистрацию не делать.
- `api/openapi.yaml` не расширять: маршруты входа там не описаны.

## Тестировщику

Проверки по тексту задачи, не подглядывая в реализацию. Базу подменять поддельным пулом,
запоминающим запросы. Закрепить:

- **главное**: успешный вход удаляет строку счётчика `account` и **не** трогает `source`;
- ключ учётной записи зависит от организации: одна почта в двух разных адресах даёт
  разные `subject_hash`, посчитанные в проверке независимо через `node:crypto`;
- в функцию уходят нормализованные значения: `'  Sushi-Gedza '` и `' User@Example.COM '` →
  `'sushi-gedza'` и `'user@example.com'`;
- неверный формат адреса или почты: `find_tenant_login_principal` **не** вызывается, ответ —
  `InvalidCredentialsError`;
- заблокированный счётчик (любой из двух): `find_tenant_login_principal` не вызывается;
- маршрут: тело с `domain` уходит в `loginToTenant`, без `domain` — в прежний `login`;
  с `domain`, но без опции `tenantLoginService` — 503; неверный адрес, почта и пароль
  дают побайтно одинаковый 401 без введённых значений;
- служба поиска организации и её функция чтения окружения отвергают секрет длиной 31 байт
  и принимают 32;
- текстовые проверки миграции: `SECURITY DEFINER`, `row_security = off`, `search_path`,
  `REVOKE … FROM PUBLIC`, `deleted_at IS NULL`, `lower(users.email)`, соединение через
  `tenant_domains`, и `find_login_principals` не удаляется ни в `up`, ни в `down`.

## Гейт

`npm run lint && npm run typecheck && npm test && npm run build` — все зелёные.
Перед сдачей влить `main`.

Ссылки на файлы в отчёте — относительно каталога самого отчёта
(`../../../apps/api/...`).

## Отчёт кодера (agy3-codex)

- **Ветка:** `pair3/tenant-scoped-login`
- **Что сделано:**
  1. Миграция базы данных `202609160020_tenant_login_principal`:
     - Создана функция `find_tenant_login_principal(candidate_domain TEXT, candidate_email TEXT)` в [202609160020_tenant_login_principal.up.sql](../../../apps/api/migrations/202609160020_tenant_login_principal.up.sql):
       - Возвращает те же колонки, что и `find_login_principals`: `user_id`, `tenant_id`, `email`, `password_hash`, `locale`, `roles`, `permissions`.
       - Выполняет точное соединение по адресу организации через `tenant_domains.domain = candidate_domain`.
       - Фильтрует пользователя по `users.tenant_id = tenant_domains.tenant_id`, `lower(users.email) = candidate_email`, `users.deleted_at IS NULL`.
       - `LANGUAGE sql STABLE SECURITY DEFINER`, `SET search_path = pg_catalog, public`, `SET row_security = off`.
       - `REVOKE ALL … FROM PUBLIC`, `GRANT EXECUTE … TO krona_app`.
       - `find_login_principals` не удалялась и не менялась.
     - Создан откат миграции в [202609160020_tenant_login_principal.down.sql](../../../apps/api/migrations/202609160020_tenant_login_principal.down.sql).
  2. Служба аутентификации [password-auth.ts](../../../apps/api/src/password-auth.ts):
     - Добавлен метод `loginToTenant(domain, email, password, sourceAddress, requestId)`:
       - Измерение времени выполнения и гарантированная выдержка `minimumResponseMs` в блоке `finally` для всех исходов.
       - Нормализация входных данных через `normalizeTenantDomain(domain)` и `normalizeLoginEmail(email)` из `@krona/core`. При любом отказе валидации или пустом пароле выполняется константная задержка `verifyPassword(password, null, ...)` и выбрасывается `InvalidCredentialsError` без обращения к базе данных и без фиксации неудач в счётчике.
       - Счётчики попыток: для `scope = 'account'` ключ формируется как `HMAC-SHA256(rateLimitSecret, "account\0" + domain + "\0" + email)` (адрес организации входит в ключ); для `scope = 'source'` — `HMAC-SHA256(rateLimitSecret, "source\0" + sourceAddress)`.
       - При наличии активной блокировки хотя бы одного из двух счётчиков выдерживается остаток блокировки и выбрасывается `InvalidCredentialsError` без вызова `find_tenant_login_principal`.
       - Вызов `find_tenant_login_principal` с нормализованными адресом организации и почтой. При отсутствии пользователя или несовпадении пароля фиксируется неудача для обоих счётчиков (`account` и `source`) и выбрасывается `InvalidCredentialsError`.
       - **Главный инвариант при успехе:** удаляется только запись счётчика учётной записи (`DELETE FROM auth_login_attempts WHERE scope = 'account' AND subject_hash = $2`); запись источника остаётся нетронутой.
       - Транзакционная изоляция со `SELECT ... FOR UPDATE` внутри `BEGIN ... COMMIT` с `ROLLBACK` при ошибках.
       - Выпуск токенов сессии через `sessions.issue` и возврат `LoginResult`.
       - Метод `login`, функция `find_login_principals` и их логика сохранены без изменений.
  3. Маршрут в [server.ts](../../../apps/api/src/server.ts):
     - В `ApiServerOptions` добавлена опция `tenantLoginService?: Pick<PasswordAuthenticationService, 'loginToTenant'>;`.
     - В обработчике `POST /sessions/login` (и `POST /sessions`): при наличии поля `domain` в теле запроса выполняется вход внутри организации через `tenantLoginService`.
     - При отсутствии `tenantLoginService` возвращается `503 { "status": "authentication_unavailable" }`.
     - При нестроковом типе любого из полей `domain`, `email`, `password` выбрасывается `InvalidCredentialsError` -> `401 { "status": "invalid_credentials" }`.
     - Неверный адрес организации, неверная почта и неверный пароль дают побайтно одинаковый `401 { "status": "invalid_credentials" }` без утечки введённых данных в ответ.
     - При отсутствии поля `domain` запрос передаётся в прежний `loginService` без каких-либо изменений.
     - Функция `startApi()` передаёт `loginService` также в опцию `tenantLoginService`.
  4. Валидация секрета rate limit в [tenant-domain-lookup.ts](../../../apps/api/src/tenant-domain-lookup.ts):
     - В `tenantDomainLookupOptionsFromEnvironment` и в конструкторе `TenantDomainLookupService` добавлена проверка длины секрета в кодировке UTF-8: при длине менее 32 байт выбрасывается ошибка `AUTH_RATE_LIMIT_SECRET must be at least 32 bytes`.
  5. Проверки изоляции БД в [isolation-test.ts](../../../apps/api/src/db/isolation-test.ts):
     - Добавлены проверки `find_tenant_login_principal`: адрес организации A с почтой пользователя A возвращает ровно 1 строку, адрес организации B с почтой пользователя A — 0 строк, несуществующий адрес организации — 0 строк.
  6. Дисциплина ролей (PAIRED-TESTING):
     - Кодер работал исключительно в `apps/api/src/**` и `apps/api/migrations/**`.
     - Файлы тестов (`tests/**`, `apps/api/tests/**`) не исследовались и не изменялись.
  7. Оркестрация двумя моделями:
     - Первый коммит поверхности (сигнатуры с throw 'не реализовано') опубликован и запушен в ветку `pair3/tenant-scoped-login`.
     - Черновик полной реализации подготовлен Flash (high), затем проведён аудит краевых случаев, инвариантов и чистоты кода с моделью Gemini Pro (high).
- **Статус гейта:**
  - `npm run lint` — **ПРОЙДЕН** (0 ошибок)
  - `npm run typecheck` (`tsc --build`) — **ПРОЙДЕН** (0 ошибок)
  - `npm test` (`vitest run`) — **ПРОЙДЕН** (169 test files passed, 1 skipped, 6254 passed, 0 errors, 0 failures)
  - `npm run build` (`turbo run build`) — **ПРОЙДЕН** (15 из 15 пакетов собраны успешно)
- **Спорные вопросы:**
  - Отсутствуют. Все требования спецификации выполнены в точности.

---

## Отчёт тестировщика (agy3-test)

### 1. Что покрыто тестами (`apps/api/tests/tenant-scoped-login.test.ts`)
- **Текстовые проверки миграции `202609160020_tenant_login_principal`:**
  - Наличие миграций `up.sql` и `down.sql`, корректные транзакционные блоки `BEGIN;` ... `COMMIT;`.
  - Сигнатура функции: `find_tenant_login_principal(candidate_domain TEXT, candidate_email TEXT)`.
  - Параметры безопасности: `SECURITY DEFINER`, `row_security = off`, `search_path = pg_catalog, public`.
  - Привилегии: `REVOKE ALL ... FROM PUBLIC`, `GRANT EXECUTE ... TO krona_app`.
  - Соединение и фильтрация: `users.deleted_at IS NULL`, `lower(users.email) = candidate_email`, строгое соединение через `tenant_domains.domain = candidate_domain`.
  - Неприкосновенность существующей функции: `find_login_principals` не удаляется и не изменяется ни в `up.sql`, ни в `down.sql`.
- **Валидация длины секрета rate limit (Требование 4):**
  - Конструктор `TenantDomainLookupService` отклоняет секрет < 32 байт и успешно принимает 32 байта.
  - `tenantDomainLookupOptionsFromEnvironment` отклоняет секрет < 32 байт и успешно принимает 32 байта.
- **Изоляция ключей rate limit и HMAC:**
  - Независимый расчёт HMAC-SHA256 через `node:crypto`.
  - Формула ключа `account`: `account\0` + `domain` + `\0` + `email`.
  - Подтверждена строгая изоляция блокировок: один и тот же адрес почты в разных организациях даёт разные `subject_hash`.
  - Ключ источника формируется независимо как `source\0` + `sourceAddress`.
- **Поведение службы `PasswordAuthenticationService.loginToTenant`:**
  - Успешный вход возвращает пользователя и сессионные токены (`tokens.issue`).
  - В `find_tenant_login_principal` передаются очищенные и нормализованные значения домена и email (`normalizeTenantDomain` и `normalizeLoginEmail`).
  - **Критический инвариант при успехе:** успешная аутентификация удаляет (`DELETE`) ТОЛЬКО запись счётчика `account` (`scope = 'account' AND subject_hash = $2`), запись счётчика источника (`source`) остаётся нетронутой.
  - Некорректный формат адреса организации, некорректный формат email или пустой пароль выбрасывают `InvalidCredentialsError` без запросов к базе данных (`find_tenant_login_principal` не вызывается).
  - Заблокированный счётчик `account` не делает запрос к базе данных и сразу выбрасывает `InvalidCredentialsError`.
  - Заблокированный счётчик `source` не делает запрос к базе данных и сразу выбрасывает `InvalidCredentialsError`.
  - Неверный пароль или отсутствие пользователя фиксируют неудачи для обоих счётчиков (`account` и `source`) и выбрасывают `InvalidCredentialsError`.
  - Минимальное время ответа `minimumResponseMs` гарантируется для всех исходов (успех, неверный ввод, блокировки, неверные учётные данные).
- **Интеграция маршрута `POST /sessions/login` (и `POST /sessions`):**
  - Запросы с полем `domain` направляются в `tenantLoginService.loginToTenant`.
  - Запросы без поля `domain` направляются в прежний `loginService.login`.
  - Запрос с полем `domain` при отсутствии опции `tenantLoginService` возвращает `503 { "status": "authentication_unavailable" }`.
  - Проверка `Content-Type: application/json` возвращает `415`.
  - Нестроковый тип любого из полей `domain`, `email`, `password` возвращает `401 { "status": "invalid_credentials" }`.
  - **Критический инвариант:** Несуществующий домен, неверная почта и неверный пароль возвращают побайтно идентичный `401 { "status": "invalid_credentials" }` без утечки введённых данных в тело ответа.

### 2. Дисциплина ролей (PAIRED-TESTING)
- Тестировщик работал исключительно в `apps/api/tests/**` ([tenant-scoped-login.test.ts](../../../apps/api/tests/tenant-scoped-login.test.ts)).
- Файлы реализации (`apps/api/src/**`) и миграций (`apps/api/migrations/**`) тестировщиком не исследовались и не изменялись.

### 3. Статус гейта
- `npm run lint` — **ОК** (0 ошибок)
- `npm run typecheck` (`tsc --build`) — **ОК** (0 ошибок)
- `npm test` (`vitest run`) — **ОК** (169 test files passed, 1 skipped, 6254 passed, 0 failures; в т.ч. 22/22 в `tenant-scoped-login.test.ts`)
- `npm run build` (`turbo run build`) — **ОК** (15 из 15 пакетов собраны успешно)

### 4. Вердикт
Все требования спецификации FND-API-44 выполнены в точности.
Гейт полностью зелёный (0 ошибок, 0 фейлов).
Задача перенесена в `agents/pair3/done/`.

