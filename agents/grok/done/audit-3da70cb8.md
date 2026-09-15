# Post-merge audit — grok — 3da70cb8

- **Аналитик:** grok
- **Диапазон:** `68afc6c52d6d8f590ed8701c49ae279b0e896771..3da70cb80975385fac9b37a085059e922756583e`
- **Короткий SHA:** `3da70cb8`
- **Merge tip:** 3da70cb — Merge PR #435 `feat(config): … tenant-base-domain (FND-CFG-11)`; в диапазоне также #434 FND-CORE-26 one-time-secret, #433 FND-API-43 tenant-domain-lookup, #432 FND-DB-20 scoped-error-vocabulary, #431 FND-CORE-25 tenant-domain-generator
- **Объём diff (code):** `apps/api/src/{index,server,tenant-domain-lookup}.ts` + tests; `packages/config/src/tenant-base-domain.ts` + tests; `packages/core/src/{one-time-secret,tenant-domain-generator,index}.ts` + tests; `packages/db/src/scoped-write.ts` + tests. Agents/*/done|inbox — задание/отчёты pair, не runtime.
- **Дата:** 2026-09-15 (UTC) / 2026-09-16 (UTC+7)
- **Инструменты:** ручной разбор `git diff $FROM..$TO` в worktree `/home/box/krona/wt-grok-analyst`; сверка с `password-auth.ts` (rate-limit secret ≥32); чтение тестов на skip/fails/todo и явный кейс «no DELETE on success».

До собственных выводов отчёты других аналитиков (`agents/agy-analitiks/done`, `agents/codex*/done`) по этому SHA не читались.

## Кратко о merge

Пять foundation-фич на main:

1. **FND-CFG-11** — `parseTenantBaseDomain` / `readTenantBaseDomain` / `buildTenantHost` / `parseTenantHost` (host → label, port strip, `no_tenant` / `foreign_host`).
2. **FND-API-43** — `TenantDomainLookupService` + `POST /sessions/domain` с rate-limit по HMAC(IP), min response floor, единый 404.
3. **FND-DB-20** — словарь ошибок scoped-write (`mapScopedError` / `safeExtract`), без смены SQL-семантики tenant scope.
4. **FND-CORE-26** — `issueOneTimeSecret` / `hashOneTimeSecret` / `verifyOneTimeSecret` (SHA-256 hex, `timingSafeEqual`, consume — на вызывающем в той же txn).
5. **FND-CORE-25** — `generateTenantDomain` (`<adj>-<noun>-<4digits>`, injectable `randomInt`, без DB uniqueness).

## Находки

### 1. Средняя — domain-lookup принимает пустой/короткий `AUTH_RATE_LIMIT_SECRET` (нет правила ≥32 байт)

**Суть:** `tenantDomainLookupOptionsFromEnvironment` подставляет `AUTH_RATE_LIMIT_SECRET ?? ''` и возвращает options без проверки длины; конструктор `TenantDomainLookupService` тоже не валидирует секрет. При этом `passwordAuthenticationOptionsFromEnvironment` и конструктор `PasswordAuthenticationService` уже требуют `Buffer.byteLength(rateLimitSecret, 'utf8') >= 32`. HMAC subject-hash для scope `domain` при пустом/слабом ключе предсказуем/подделываем относительно известного IP.
**Место:** `apps/api/src/tenant-domain-lookup.ts:84` (`?? ''`); конструктор `:116-128` без assert; контраст `apps/api/src/password-auth.ts:137-138` и `:247-248`.
**Сценарий отказа:** кастомный/тестовый boot или путь, который поднимает только lookup-сервис (или передаёт options вручную) с пустым секретом → subject_hash = HMAC('', `domain\0${ip}`) воспроизводим атакующим; rate-limit bucket можно целиться/смешивать. `startApi` сначала вызывает `passwordAuthenticationOptionsFromEnvironment()` (там throw при коротком секрете), поэтому полный prod-boot через `startApi` частично прикрыт — но factory/lookup сами по себе остаются footgun; docker-compose наличие env не компенсирует отсутствие assert в коде lookup.
**Уверенность:** подтверждено
**Severity:** средняя

### 2. Низкая / к средней — non-string `domain` на `POST /sessions/domain` обходит `minimumResponseMs`

**Суть:** В хендлере до вызова `lookupService.lookup` при `typeof domain !== 'string'` сразу бросается `TenantNotFoundError`. Ответ 404 тот же, но floor задержки сервиса (`minimumResponseMs` в `finally` lookup) не применяется — тело с `domain: 123` / `null` / отсутствующим полем отвечает быстрее, чем строковый not-found/invalid, прошедший через сервис.
**Место:** `apps/api/src/server.ts:492-495` (throw до `lookup`); контраст floor в `apps/api/src/tenant-domain-lookup.ts:145-149`.
**Сценарий отказа:** клиент/сканер отличает «поле не строка» от «строка, но арендатор не найден / invalid» по RTT без ожидания AUTH_MIN_RESPONSE_MS; enumeration по типу JSON слабее, чем по существованию домена, но ломает заявленный uniform timing контракт маршрута.
**Уверенность:** подтверждено
**Severity:** низкая (к средней при жёстком anti-timing SLA на `/sessions/domain`)

### 3. Низкая — успешный lookup не сбрасывает `failure_count` / `blocked_until`

**Суть:** Ветка success в `verifyInsideTransaction` возвращает результат без `DELETE`/`UPDATE`, очищающего счётчик. Password-login при успехе удаляет строки `auth_login_attempts`; domain-lookup — нет. Тест `does not execute DELETE on auth_login_attempts or reset counter on successful lookup` это фиксирует как ожидаемое поведение задачи, но для shared egress (NAT/офис) после серии проб счётчик липкий: успешные lookup чужих/своих доменов не «амнистируют» IP.
**Место:** `apps/api/src/tenant-domain-lookup.ts:224-233` (success return без clear); контраст `apps/api/src/password-auth.ts:372-377` (`DELETE FROM auth_login_attempts` on match).
**Сценарий отказа:** зондирование несуществующих доменов с одного корпоративного IP → рост `failure_count` / `blocked_until`; легитимные пользователи за тем же egress получают blocked→единый `TenantNotFoundError` даже когда домен валиден (после истечения block следующая ошибка снова эскалирует без reset от промежуточных success).
**Уверенность:** подтверждено (код + явный тест)
**Severity:** низкая (доступность / sticky rate-limit; не обход RLS)

## Проверенные области — чисто / закрыто

### Деньги / bigint

- В code diff нет денежной арифметики, `parseFloat` / `toFixed` / `number` на money/qty путях. N/A.

### RLS / tenant isolation / SQL injection

- Lookup: параметризованные `$1`/`$2` для `auth_login_attempts` и `resolve_tenant_by_domain($1)` — injection не видно.
- Scoped-write: tenant column immutable / required in conflict / not duplicated — семантика сохранена; меняется vocabulary ошибок (`mapScopedError`, `column_not_allowed`), `safeExtract` ловит throwing getters → `invalid_type`, не глотает SQL runtime.
- Генератор доменов / base-domain — чистые функции без SQL.

### Секреты в diff

- Секретов/ключей в diff нет. `AUTH_RATE_LIMIT_SECRET` читается из env (см. находку #1). One-time secret plaintext только в возвращаемом `IssuedOneTimeSecret.secret` (by design, caller не должен писать plaintext в DB).

### XSS / reflection

- `POST /sessions/domain` отдаёт `domain` после `normalizeTenantDomain` (`[a-z0-9-]`), `tenantName`/`defaultLocale` из DB через JSON — HTML-экранирование на UI. Unchecked host reflection в этом маршруте нет.

### Локали / TZ хоста

- `parseTenantBaseDomain` / `parseTenantHost` / `normalizeTenantDomain`: `toLowerCase()` без locale. Даты rate-limit через `Date`/`getTime()` — не host TZ для бизнес-логики. Пары ru/en UI-строк в code diff нет (ошибки — reason-коды / status literals).

### Auth / one-time-secret (FND-CORE-26)

- 32 байта CSPRNG (injectable), base64url ровно 43, SHA-256 hex, `timingSafeEqual` по hex-строкам, порядок invalid → already_used → expired; consume документирован как обязанность caller в той же транзакции. Math.random явно отвергнут в комментарии. Регрессий session/password вне нового маршрута не внесено (кроме wiring lookup в `startApi`).

### Tenant domain generation / lookup (остальное)

- `generateTenantDomain`: проверка границ `randomInt`, freeze словарей, формат не пересекается с reserved single-label list (adj-noun-digits). Uniqueness — на caller/DB (задокументировано).
- `parseTenantHost`: `endsWith('.' + base)` (не bare suffix), один label, port strip (в т.ч. IPv6 `[...] :port`), base через тот же parser.
- Lookup: invalid/reserved/not-found → единый `TenantNotFoundError` после delay; SQL parameterized. (Минусы — находки #1–#3.)

### Вакуумные тесты

- В новых тестах (`tenant-domain-lookup`, `tenant-base-domain`, `one-time-secret`, `tenant-domain-generator`, доп. `scoped-write`) **не** найдены `skip` / `it.fails` / `.todo` / `xit` / `.only`.
- Empty `catch` в `scoped-write.ts` — только в `resolveIdentifierField` / `safeExtract` для атрибуции field при throwing accessors, не для сокрытия assert-провалов.
- Тест «no DELETE on success» осознанно закрепляет находку #3, а не маскирует баг assert’ом «всегда 0».

## Handoff

| Поле | Значение |
|------|----------|
| Ветка отчёта | `grok/audit-3da70cb8` (только этот md; **без PR**) |
| Путь отчёта | `agents/grok/done/audit-3da70cb8.md` |
| Код приложения | **не менялся** этим аудитом |
| Рекомендуемые follow-up | (1) assert `AUTH_RATE_LIMIT_SECRET` ≥32 в factory+constructor lookup как в password-auth; (2) non-string domain гнать через `lookup()` или тот же delay floor; (3) рассмотреть reset/DELETE attempts on domain lookup success по аналогии с login (осознанно расходится со спекой теста FND-API-43) |

## Сводка severity

| Severity | Count |
|----------|------:|
| критическая | 0 |
| высокая | 0 |
| средняя | 1 |
| низкая | 2 |
| info | 0 |

Код приложения не менялся. PR не открывался.
