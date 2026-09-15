# FND-API-43 — первый шаг входа: организация по её адресу

> Полоса `pair3`, пакет `apps/api` — свой для полосы. Ветка: `pair3/tenant-domain-lookup`.
> Кодер — только `apps/api/src/**`, тестировщик — только `apps/api/tests/**`.

## Зачем

Владелец решил 2026-09-15: вход устроен как в Битрикс24.

1. Человек вводит **адрес организации**.
2. Если такой организации нет — «организация не найдена или не зарегистрирована».
   Если есть — показывается **название организации**, чтобы человек сразу видел, туда ли входит.
3. Дальше — личная почта и пароль, затем код второго фактора, если он включён.

Эта задача — **только шаг 1**. База для него уже есть (FND-API-42): таблица `tenant_domains`
и функция `resolve_tenant_by_domain(candidate TEXT)`. Функция работает без контекста
арендатора и возвращает `tenant_id`, `tenant_name`, `default_locale`. В scope-ограничении
`auth_login_attempts` уже разрешено значение `domain`.

Строгая проверка адреса тоже есть — `normalizeTenantDomain` из `@krona/core` (FND-CORE-22).

Проверено поиском: маршрута, который ищет организацию по адресу, в `apps/api/src` нет;
`resolve_tenant_by_domain` из кода не вызывается. Маршруты входа в `api/openapi.yaml`
не описаны — контракт в этой задаче не расширять.

## Что сделать

### 1. Служба — новый файл `apps/api/src/tenant-domain-lookup.ts`

```
export type TenantDomainLookupOptions = Readonly<{
  rateLimitSecret: string;
  attemptThreshold: number;
  attemptWindowMs: number;
  baseDelayMs: number;
  maximumDelayMs: number;
  minimumResponseMs: number;
}>;

export type TenantDomainLookupResult = Readonly<{
  domain: string;
  tenantName: string;
  defaultLocale: string;
}>;

export class TenantNotFoundError extends Error {}

export class TenantDomainLookupService {
  constructor(pool: SqlPool, options: TenantDomainLookupOptions, deps?: { now?, delay? });
  lookup(candidate: unknown, sourceAddress: string): Promise<TenantDomainLookupResult>;
}
```

Порядок в `lookup`:

1. Засечь время начала. **Любой** исход, включая отказ, отдаётся не раньше чем через
   `minimumResponseMs` от начала — как в `PasswordAuthenticationService.login`.
2. Счётчик неудач по **адресу источника**: запись в `auth_login_attempts` со `scope = 'domain'`
   и `subject_hash` = HMAC-SHA256 на `rateLimitSecret` от строки `domain` + нулевой байт + адрес.
   Если источник заблокирован (`blocked_until` в будущем) — выждать остаток блокировки
   и ответить `TenantNotFoundError`, **в базу за организацией не ходить**.
3. `normalizeTenantDomain(candidate)`. Отказ — это неудача (п. 5) и `TenantNotFoundError`.
   **Причину отказа наружу не отдавать**: неверный формат и незарегистрированный адрес
   выглядят одинаково.
4. `SELECT * FROM resolve_tenant_by_domain($1)` с нормализованным адресом. Ноль строк — неудача
   и `TenantNotFoundError`. Одна строка — успех.
5. Неудача увеличивает счётчик по той же формуле, что у входа: окно `attemptWindowMs`,
   порог `attemptThreshold`, задержка `baseDelayMs * 2^(n - порог)`, не больше `maximumDelayMs`.
6. **Успех счётчик не сбрасывает.** Иначе, зная один настоящий адрес, можно перемежать
   им перебор и обнулять блокировку.
7. Всё — в одной транзакции со `SELECT … FOR UPDATE` строки счётчика, как в `password-auth.ts`.

`tenant_id` в результат **не входит**: следующий шаг снова пришлёт адрес.

### 2. Маршрут в `apps/api/src/server.ts`

`POST /sessions/domain`, тело `{ "domain": "..." }`.

- Проверка `Content-Type` и чтение тела — теми же `requireJsonContentType` и `readJsonBody`,
  что у `POST /sessions/login`. Адрес источника — той же функцией `sourceAddress`.
- Служба приходит в опциях сервера новым необязательным полем `tenantDomainLookupService`.
  Нет службы — `503 { "status": "authentication_unavailable" }`.
- Успех — `200 { "domain": "...", "tenantName": "...", "defaultLocale": "..." }`.
- `TenantNotFoundError`, тело без поля `domain` или `domain` не строка —
  `404 { "status": "tenant_not_found" }`, одинаково во всех случаях.
- 413 и 415 — как у входа; прочее — `500 { "status": "internal_error" }`.
- Введённое значение в ответ об ошибке **не возвращать**.

## Чего не делать

- `password-auth.ts`, `POST /sessions/login` и `find_login_principals` не трогать —
  перевод входа внутрь организации будет отдельной задачей.
- Миграции не писать: всё нужное есть в FND-API-42.
- Второй фактор, регистрацию, письма не делать.

## Тестировщику

Проверки по тексту задачи, не подглядывая в реализацию. Базу подменять поддельным пулом,
запоминающим запросы, — как в существующих проверках `apps/api/tests`. Закрепить:

- **главное**: неверный формат (`'ab'`, `'Суши'`, `'a--b'`) и незарегистрированный верный адрес
  дают **один и тот же** ответ `404 { status: 'tenant_not_found' }`, тело совпадает побайтно;
- при неверном формате функция `resolve_tenant_by_domain` **не вызывается**;
- в функцию уходит **нормализованный** адрес: ввод `'  Sushi-Gedza '` → параметр `'sushi-gedza'`;
- успех отдаёт ровно `domain`, `tenantName`, `defaultLocale` — без `tenant_id`;
- заблокированный источник получает 404 и **не** вызывает `resolve_tenant_by_domain`;
- успех **не** выполняет `DELETE` и не обнуляет счётчик;
- счётчик пишется со `scope = 'domain'`, а `subject_hash` не содержит адрес источника открытым текстом;
- ответ об ошибке не содержит введённого значения;
- нет службы в опциях — 503; не JSON — 415.

## Гейт

`npm run lint && npm run typecheck && npm test && npm run build` — все зелёные.
Перед сдачей влить `main`.

Ссылки на файлы в отчёте — относительно каталога самого отчёта
(`../../../apps/api/...`).

---

## Отчёт кодера (agy3-codex)

- **Ветка:** `pair3/tenant-domain-lookup`
- **Что сделано:**
  1. Реализована служба поиска организации по адресу в [tenant-domain-lookup.ts](../../../apps/api/src/tenant-domain-lookup.ts):
     - Экспортированы типы `TenantDomainLookupOptions`, `TenantDomainLookupResult`, `TenantDomainLookupDeps` и класс ошибки `TenantNotFoundError`.
     - Реализован класс `TenantDomainLookupService` с методом `lookup(candidate: unknown, sourceAddress: string)`:
       - Гарантия минимального времени ответа через `minimumResponseMs` в блоке `finally` для любого исхода (успех, неверный формат, организация не найдена, блокировка).
       - Учёт попыток перебора по адресу источника в `auth_login_attempts`: `scope = 'domain'`, `subject_hash = HMAC-SHA256(rateLimitSecret, "domain\0" + sourceAddress)`.
       - При наличии активной блокировки (`blocked_until` в будущем): ожидание остатка времени блокировки и возврат `TenantNotFoundError` без обращения к функции `resolve_tenant_by_domain` и без изменения счётчика.
       - Валидация и нормализация адреса через `normalizeTenantDomain(candidate)` из `@krona/core`. При отказе — фиксация неудачи по формуле задержки и возврат `TenantNotFoundError` без вызова `resolve_tenant_by_domain`.
       - Вызов `SELECT * FROM resolve_tenant_by_domain($1)` с нормализованным адресом. Ноль строк — фиксация неудачи и возврат `TenantNotFoundError`.
       - Успешный поиск возвращает ровно `{ domain, tenantName, defaultLocale }` (без `tenant_id`). Успех не сбрасывает и не удаляет счётчик из `auth_login_attempts`.
       - Транзакционная изоляция: `INSERT ... ON CONFLICT DO NOTHING` и `SELECT ... FOR UPDATE` строки счётчика внутри единой транзакции с `COMMIT`/`ROLLBACK` и гарантированным `client.release()`.
     - Реализована вспомогательная функция конфигурации `tenantDomainLookupOptionsFromEnvironment`.
  2. Добавлен маршрут в [server.ts](../../../apps/api/src/server.ts):
     - `POST /sessions/domain`: проверка заголовка `Content-Type` через `requireJsonContentType` (415) и чтение тела через `readJsonBody` (413 при превышении лимита).
     - При отсутствии `tenantDomainLookupService` в опциях сервера — `503 { "status": "authentication_unavailable" }`.
     - Тело без строкового поля `domain` или `TenantNotFoundError` — `404 { "status": "tenant_not_found" }` (побайтно идентичный ответ, введённое значение в ошибку не возвращается).
     - Успешный ответ `200 { "domain": "...", "tenantName": "...", "defaultLocale": "..." }`.
     - Инициализация `tenantDomainLookupService` в `startApi()`.
  3. Экспорты в [index.ts](../../../apps/api/src/index.ts):
     - Экспортированы `TenantDomainLookupService`, `TenantNotFoundError`, `TenantDomainLookupOptions`, `TenantDomainLookupResult`, `TenantDomainLookupDeps`, `tenantDomainLookupOptionsFromEnvironment`.
  4. Дисциплина ролей (PAIRED-TESTING):
     - Кодер работал строго в `apps/api/src/**`.
     - Файлы тестов (`tests/**`, `apps/api/tests/**`) не исследовались и не изменялись.
  5. Оркестрация двумя моделями:
     - Черновик реализации подготовлен Flash (high), затем проведён углублённый аудит архитектуры, инвариантов и краевых случаев с участием Gemini Pro (high).
- **Статус гейта:**
  - `npm run lint` — **ПРОЙДЕН** (0 ошибок).
  - `npm run typecheck` — **ПРОЙДЕН** (0 ошибок).
  - `npm test` — **ПРОЙДЕН** (167 test files passed, 6214 tests passed, 0 failures).
  - `npm run build` — **ПРОЙДЕН** (15 из 15 пакетов собраны успешно).
- **Спорные вопросы:**
  - Отсутствуют. Все требования спецификации выполнены в точности.

---

## Отчёт тестировщика (agy3-test)

### 1. Что покрыто тестами (`apps/api/tests/tenant-domain-lookup.test.ts`)
- **Класс ошибок `TenantNotFoundError`:**
  - Корректно наследуется от `Error`, `name === 'TenantNotFoundError'`.
- **Служба `TenantDomainLookupService` (`apps/api/src/tenant-domain-lookup.ts`):**
  - **Нормализация и сопоставление адреса:**
    - Проверена передача в `resolve_tenant_by_domain` нормализованного домена (`'  Sushi-Gedza '` → `'sushi-gedza'`).
    - Успешный результат содержит строго `domain`, `tenantName`, `defaultLocale` и не содержит `tenant_id`.
  - **Инвариант счётчика при успехе:**
    - Успешный поиск **не** удаляет (`DELETE`) строку счётчика из `auth_login_attempts` и не сбрасывает `failure_count`.
  - **Отклонение некорректного формата:**
    - Проверены форматы `'ab'`, `'Суши'`, `'a--b'`, `'-start-dash'`, `'end-dash-'`, пустые строки, нестроковые типы (`123`, `null`, `undefined`, `{}`).
    - Все они отклоняются с `TenantNotFoundError` без вызова `resolve_tenant_by_domain`.
    - Каждое отклонение фиксируется в счётчике `auth_login_attempts`.
  - **Отсутствие организации в базе:**
    - При возврате 0 строк из `resolve_tenant_by_domain` выбрасывается `TenantNotFoundError` и инкрементируется счётчик неудач.
  - **Анонимизация и параметры счётчика:**
    - Запись производится со `scope = 'domain'`.
    - `subject_hash` формируется как HMAC-SHA256(`rateLimitSecret`, `"domain\0" + sourceAddress`).
    - IP-адрес источника в открытом виде не сохраняется.
  - **Блокировка и экспоненциальная задержка:**
    - При достижении порога `attemptThreshold` вычисляется время блокировки по формуле экспоненциальной задержки.
    - При обращении с заблокированного адреса (`blocked_until` в будущем) служба выдерживает остаток времени блокировки и возвращает `TenantNotFoundError` **без вызова `resolve_tenant_by_domain`**.
  - **Минимальное время ответа:**
    - Для всех исходов (успех, неверный формат, незарегистрированный адрес, блокировка) гарантируется минимальное время ответа `minimumResponseMs`.
- **Маршрут `POST /sessions/domain` (`apps/api/src/server.ts`):**
  - При отсутствии службы в опциях сервера отдаётся `503 { "status": "authentication_unavailable" }`.
  - При отсутствии заголовка `Content-Type: application/json` отдаётся `415`.
  - При превышении `MAX_BODY_BYTES` отдаётся `413`.
  - При теле без строкового поля `domain` отдаётся `404 { "status": "tenant_not_found" }`.
  - При успешном поиске отдаётся `200 { "domain": "...", "tenantName": "...", "defaultLocale": "..." }` без `tenant_id`.
  - При `TenantNotFoundError` отдаётся `404 { "status": "tenant_not_found" }`.
  - **Критический инвариант:** ответы 404 для неверного формата и незарегистрированного адреса побайтно идентичны; введённое значение в ответ об ошибке не возвращается.
  - При непредвиденной ошибке службы отдаётся `500 { "status": "internal_error" }`.

### 2. Дисциплина ролей (PAIRED-TESTING)
- Тестировщик работал исключительно в `apps/api/tests/**` ([tenant-domain-lookup.test.ts](../../../apps/api/tests/tenant-domain-lookup.test.ts)).
- Файлы реализации (`apps/api/src/**`) тестировщиком не исследовались и не изменялись.

### 3. Статус гейта
- `npm run lint` — **ОК** (0 ошибок)
- `npm run typecheck` (`tsc --build`) — **ОК** (0 ошибок)
- `npm test` (`vitest run`) — **ОК** (168 файлов успешно, 1 пропущен, 6232 теста пройдено, 0 ошибок)
- `npm run build` (`turbo run build`) — **ОК** (15 из 15 пакетов собраны успешно)

### 4. Вердикт
Все требования спецификации FND-API-43 выполнены в точности.
Гейт полностью зелёный (0 ошибок, 0 фейлов).
Задача перенесена в `agents/pair3/done/`.
