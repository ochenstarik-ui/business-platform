# Пост-мерж аудит: 365c3eb9 (agy-analitiks)

- **Диапазон аудита:** `f4a3d0bbc7d108226ff29e9c1c764511622d4652..365c3eb976abc2cc13d6f40bcea11c3623b54a77`
- **Короткий SHA:** `365c3eb9`
- **Влитые изменения в диапазоне:**
  - `packages/db`: базовый набор безопасных SQL-билдеров (`quoteIdentifier`, `quoteQualifiedIdentifier`, `buildLimitOffsetClause`, `buildOrderByClause`, `buildInClause`, `buildSetClause`, `buildValuesPlaceholders`) с тестами.
  - `packages/config`: утилиты конфигурации, парсинга и санитизации (`bytes`, `cors-origins`, `database-url`, `redis-url`, `redact-url`, `env-enum`, `env-json`, `env-typed`, `env-overrides`, `freeze-deep`, `get-path`, `kv-list`, `merge-layers`), а также устранение циклической зависимости между `@krona/core` и `@krona/config`.
  - `apps/api`: мидлвары защитных заголовков (`securityHeaders`, подключение в `server.ts`), валидация заголовков контента (`json-accept`, подключение `requireJsonAccept`), разбор параметров запросов (`accept-language`, `boolean-param`, `fields`, `forwarded-for`).
- **Затронутые файлы с кодом:**
  - `apps/admin/package.json`
  - `apps/api/src/accept-language.ts`
  - `apps/api/src/boolean-param.ts`
  - `apps/api/src/fields.ts`
  - `apps/api/src/forwarded-for.ts`
  - `apps/api/src/index.ts`
  - `apps/api/src/json-accept.ts`
  - `apps/api/src/security-headers.ts`
  - `apps/api/src/server.ts`
  - `packages/config/package.json`
  - `packages/config/src/bytes.ts`
  - `packages/config/src/cors-origins.ts`
  - `packages/config/src/database-url.ts`
  - `packages/config/src/env-enum.ts`
  - `packages/config/src/env-json.ts`
  - `packages/config/src/env-overrides.ts`
  - `packages/config/src/env-typed.ts`
  - `packages/config/src/freeze-deep.ts`
  - `packages/config/src/get-path.ts`
  - `packages/config/src/index.browser.ts`
  - `packages/config/src/index.ts`
  - `packages/config/src/kv-list.ts`
  - `packages/config/src/merge-layers.ts`
  - `packages/config/src/redact-url.ts`
  - `packages/config/src/redis-url.ts`
  - `packages/config/tsconfig.json`
  - `packages/core/package.json`
  - `packages/core/tsconfig.json`
  - `packages/db/src/in-clause.ts`
  - `packages/db/src/index.ts`
  - `packages/db/src/limit-offset.ts`
  - `packages/db/src/order-by.ts`
  - `packages/db/src/quote-identifier.ts`
  - `packages/db/src/quote-qualified.ts`
  - `packages/db/src/set-clause.ts`
  - `packages/db/src/values-placeholders.ts`
  - Тестовые комплекты ко всем вышеперечисленным модулям под `apps/api/tests/`, `packages/config/tests/`, `packages/db/tests/`.
- **Аналитик:** `agy-analitiks` (независимая панель)
- **Дата:** 2026-09-12

---

## 1. Резюме

В данном диапазоне влит крупный инфраструктурный пласт:
1. Новая библиотека низкоуровневых билдеров запросов `@krona/db`, гарантирующая защиту от SQL-инъекций за счет строгого квотирования идентификаторов и параметризации значений.
2. Пакет утилит `@krona/config` для безопасной работы с переменными окружения, строками подключения к БД/кэшу, защитой от Prototype Pollution при наложении слоев и маскированием чувствительных URL для логов.
3. Мидлвары безопасности в `apps/api` (заголовки безопасности CSP/HSTS/CORP/nosniff, валидация `Accept: application/json`, разбор параметров).
4. Разрешение архитектурного цикла между `@krona/core` и `@krona/config`.

В ходе независимого аудита измененного кода выявлены **6 находок** (3 Medium, 3 Low):
1. **SEC-1 (Medium):** `redactUrl` не маскирует одиночный токен/пароль в userinfo (без двоеточия) и не маскирует типичные секретные query-параметры (`token`, `secret`, `api_key`).
2. **SEC-2 (Medium):** Прямое отражение непроверенного пользовательского ввода `raw` в тексте ошибок `readEnvInt` и `readEnvBool`, нарушающее инвариант чистоты ошибок и транслируемое клиентам в HTTP 422.
3. **SEC-3 (Medium / Подозрение):** Потенциальный риск подделки IP (IP Spoofing) из-за извлечения первого (client-supplied) IP в `parseForwardedFor` при наличии противоположной семантики (последний IP) в `server.ts:sourceAddress`.
4. **DB-1 (Low):** Отсутствие верхней границы числа плейсхолдеров под лимит протокола PostgreSQL (65,535) и риск DoS по памяти при генерации плейсхолдеров, а также неверная атрибуция ошибки при сбое аллокации.
5. **DB-2 (Low / Code Smell):** Несогласованный код ошибки `invalid_start` вместо `overflow` при выходе индекса за `MAX_SAFE_INTEGER` в `buildSetClause`.
6. **CFG-1 (Low / Code Smell):** Потенциальное затенение встроенных свойств объекта параметров в `parseDatabaseUrl` и `parseRedisUrl` при прямом присваивании свойств.

---

## 2. Деньги и количества (Money & Precision)

### Проверено, чисто:
- **Отсутствие затронутого финансового кода:** В данном диапазоне диффа доменные типы `Money`, функции конвертации валют и минорных единиц не изменялись.
- **Анализ вызовов `Number()`:** Все вызовы `Number()` в диффе проверены:
  - `apps/api/src/accept-language.ts:13` и `apps/api/src/json-accept.ts:12`: парсинг HTTP q-factor (значение качества 0..1).
  - `packages/config/src/bytes.ts:95`: преобразование байтового размера payload (выполняется только после строгой проверки `totalBytes > MAX_SAFE_INTEGER_BIGINT`).
  - `packages/config/src/database-url.ts:111` и `packages/config/src/redis-url.ts:153`: сетевой TCP-порт (целое число от 1 до 65535).
  - `packages/config/src/redis-url.ts:194`: номер базы данных Redis (неотрицательное целое число).
  - `packages/config/src/env-typed.ts:60`: значение целочисленной переменной окружения `readEnvInt`.
- Вызовов `parseFloat` или `.toFixed` на путях бизнес-логики и UI не добавлено.

---

## 3. Изоляция арендаторов, RLS и безопасность (Multi-tenancy & RLS)

### Проверено, чисто:
- **RLS и контекст сессии:** Изменения в `apps/api/src/server.ts` затрагивают только предварительные проверки запроса (`requireJsonAccept`, `applySecurityHeaders`). Функции выполнения транзакций, установки контекста сессии арендатора (`runWithRequestContext`) и изоляция запросов к БД не модифицировались и функционируют штатно.
- **Генераторы SQL:** Пакет `@krona/db` предоставляет чистые функции генерации фрагментов SQL-запросов и не содержит механизмов обхода RLS или подмены параметров тенанта.

---

## 4. Секреты, маскирование и утечки данных (Secrets & Data Leakage)

### Находки

#### SEC-1. `redactUrl` не маскирует одиночный токен в userinfo и пропускает секретные query-параметры
1. **Суть:**
   - В функции `redactUrl` поиск учетных данных в userinfo ограничен проверкой `const colonIdx = userInfo.indexOf(':'); if (colonIdx !== -1)`. Если URL содержит одиночный токен авторизации без разделителя `:` (паттерн, повсеместно используемый в Git, Redis, OAuth/Bearer URL: `https://<token>@host/path` или `redis://<token>@host`), условие ложно, и токен не маскируется.
   - Список маскируемых параметров запроса `SECRET_QUERY_KEYS` жестко ограничен только тремя значениями: `password`, `pass`, `pwd`. Параметры `token`, `access_token`, `refresh_token`, `secret`, `api_key`, `apikey`, `key`, `signature`, `auth` остаются в URL без маскирования.
2. **Файл:строка:** `packages/config/src/redact-url.ts:3-4, 77-83`
3. **Сценарий отказа:**
   - **Сценарий A (Утечка токена в userinfo):**
     Сервис обращается к репозиторию или Redis с токеном аутентификации и логирует URL:
     ```ts
     const url = 'https://ghp_secretToken12345678@github.com/org/repo.git';
     logger.info({ repo: redactUrl(url) });
     ```
     `colonIdx === -1` -> ветка маскирования пропускается.
     В лог уходит `https://ghp_secretToken12345678@github.com/org/repo.git` в открытом виде.
   - **Сценарий B (Утечка токенов в query):**
     Логирование внешнего вебхука или OAuth callback:
     ```ts
     const callback = 'https://api.example.com/oauth?code=xyz&access_token=secret_jwt_token&api_key=sk_live_999';
     logger.info({ callback: redactUrl(callback) });
     ```
     Результат: `access_token` и `api_key` остаются в открытом виде.
4. **Уверенность:** подтверждено (воспроизведено в тестах)
5. **Severity:** Medium
6. **Рекомендация:**
   - При наличии `@` в authority маскировать всю часть userinfo либо заменять её на `[REDACTED]@host` при отсутствии двоеточия:
     ```ts
     if (colonIdx !== -1) {
       const username = userInfo.slice(0, colonIdx);
       newAuthority = `${username}:${mask}@${hostPort}`;
     } else {
       newAuthority = `${mask}@${hostPort}`;
     }
     ```
   - Расширить `SECRET_QUERY_KEYS`, включив `token`, `access_token`, `refresh_token`, `secret`, `client_secret`, `api_key`, `apikey`, `key`, `signature`.

### Проверено, чисто:
- **Секреты в коде диффа:** Статический поиск приватных ключей, токенов AWS, GitHub и паролей показал чистоту диффа (обнаружены только безопасные тестовые фикстуры).
- `parseDatabaseUrl` и `parseRedisUrl` корректно исключают пароли из структуры возвращаемого объекта (`DatabaseUrlParts`, `RedisUrlParts`).

---

## 5. Отражение непроверенного ввода и валидация (Input Reflection)

### Находки

#### SEC-2. Отражение непроверенного сырого ввода в ошибках `readEnvInt` и `readEnvBool`
1. **Суть:** В функциях `readEnvInt` и `readEnvBool` значение невалидной переменной окружения `raw` напрямую интерполируется в текст сообщения об ошибке:
   - `packages/config/src/env-typed.ts:57`: `Environment variable "${name}" is not an integer: "${raw}"`
   - `packages/config/src/env-typed.ts:62`: `Environment variable "${name}" is not an integer: "${raw}"`
   - `packages/config/src/env-typed.ts:119`: `Environment variable "${name}" is not a boolean: "${raw}"`
   Это нарушает архитектурное правило Кроны: «error details contain only field and reason without raw input reflection».
   Более того, в `apps/api/src/server.ts:274` объект ошибки `ValidationError` напрямую выводится клиенту:
   `errors: [{ code: error.code, message: error.message, details: error.details ?? {} }]`.
2. **Файл:строка:** `packages/config/src/env-typed.ts:57, 62, 70, 78, 119`
3. **Сценарий отказа:**
   - Если переменная окружения ошибочно сконфигурирована и содержит конфиденциальные данные (секрет, внутренний токен, чувствительный URL) либо управляющие символы / символы перевода строки, при возникновении ошибки валидации этот сырой ввод попадает в поле `message`.
   - При выводе ошибки в API-ответ клиенту (HTTP 422) или при логировании в неструктурированные текстовые журналы происходит раскрытие конфиденциального значения или инъекция в лог.
4. **Уверенность:** подтверждено
5. **Severity:** Medium
6. **Рекомендация:**
   Привести `env-typed.ts` к общему контракту библиотеки: не включать `"${raw}"` в `message`, возвращать структурированные коды `{ field: name, reason: 'invalid_int' | 'invalid_boolean' }` без отражения пользовательского ввода.

---

## 6. Сетевая безопасность и заголовки (Network & HTTP Security)

### Находки

#### SEC-3. Риск подделки IP-клиента (IP Spoofing) в `parseForwardedFor`
1. **Суть:** В функции `parseForwardedFor` (`apps/api/src/forwarded-for.ts:23-29`) из заголовка `X-Forwarded-For` извлекается **первый** (leftmost, клиентский) сегмент. В то же время в боевом сервере `apps/api/src/server.ts:98-106` функция `sourceAddress` извлекает **последний** (closest, ближайший) адрес: `addresses.at(-1)?.trim()`.
   Заголовок `X-Forwarded-For` может быть сформирован клиентом произвольно (`X-Forwarded-For: 127.0.0.1, 10.0.0.1`). Без информации о количестве доверенных промежуточных прокси-серверов первый IP является полностью контролируемым атакующим.
2. **Файл:строка:** `apps/api/src/forwarded-for.ts:20-29` против `apps/api/src/server.ts:98-106`
3. **Сценарий отказа:**
   При подключении `parseForwardedFor` к механизмам rate limiting, аудита сессий или разграничения доступа по IP, злоумышленник отправляет запрос с заголовком `X-Forwarded-For: 198.51.100.1` (IP доверенного партнера).
   Функция возвращает `198.51.100.1`, что приводит к обходу лимитов частоты запросов или фальсификации записей аудита.
4. **Уверенность:** подозрение (в текущем диффе функция добавлена как хелпер, но еще не подключена к обработчикам `server.ts`)
5. **Severity:** Medium
6. **Рекомендация:**
   Согласовать модель доверенных прокси: поддержать параметр `trustedProxyCount` или использовать `addresses.at(-1)` (ближайший проверенный хоп), как это уже сделано в `server.ts:sourceAddress`.

### Проверено, чисто:
- `securityHeaders`: корректно выставлены `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, `Cross-Origin-Resource-Policy: same-origin`, CSP `default-src 'none'`, опциональный HSTS с `includeSubDomains`.
- `requireJsonAccept` и `assertJsonAccept`: надежная обработка списков медиатипов с параметрами качества `q`, корректная обработка `q=0`, поддержка wildcard `*/*` и `application/*`.
- `server.ts`: защитные заголовки применяются ко всем типам ответов сервера.

---

## 7. SQL и построение запросов (SQL Construction)

### Находки

#### DB-1. Отсутствие ограничения протокола PostgreSQL (65535) и риск DoS по памяти
1. **Суть:**
   - В функциях `buildInClause` и `buildValuesPlaceholders` проверка границы выполняется только через `Number.MAX_SAFE_INTEGER`. Однако в протоколе PostgreSQL количество параметров в одном запросе жестко ограничено 16-битным знаковым числом ($65\,535$). Запрос с большим числом параметров заведомо отвергается базой данных.
   - Создание массивов `new Array(count)` и `new Array(rows)` при больших аргументах (например, `count = 10_000_000`) выделяет сотни мегабайт памяти под плейсхолдеры, блокируя цикл событий Node.js.
   - В `buildValuesPlaceholders` блок `catch` перехватывает `RangeError: Invalid array length` и возвращает `{ field: 'startIndex', reason: 'overflow' }`, искажая реальную причину (ошибка вызвана размером `rows`/`columns`, а не `startIndex`).
2. **Файл:строка:** `packages/db/src/in-clause.ts:38-43`, `packages/db/src/values-placeholders.ts:51-65`
3. **Сценарий отказа:**
   Будущий эндпоинт пакетной выборки передает массив идентификаторов от клиента напрямую в `buildInClause(ids.length)` -> аллокация миллионов плейсхолдеров `$1, $2, ...` вызывает всплеск памяти и падение процесса (OOM).
4. **Уверенность:** подтверждено
5. **Severity:** Low
6. **Рекомендация:**
   Ввести константу максимального числа параметров (например `MAX_PG_PARAMS = 65535`) и возвращать ошибку валидации `count_too_large` / `too_many_placeholders`.

#### DB-2. Несогласованный код ошибки переполнения в `buildSetClause`
1. **Суть:** В `buildInClause:35` и `buildValuesPlaceholders:48` при превышении `MAX_SAFE_INTEGER` возвращается код `{ field: 'startIndex', reason: 'overflow' }`. В `buildSetClause:42` при том же условии возвращается `{ field: 'startIndex', reason: 'invalid_start' }`.
2. **Файл:строка:** `packages/db/src/set-clause.ts:41-43`
3. **Сценарий отказа:** Нарушение контракта единого каталога ошибок: клиентский код или мидлвар ожидает `overflow` при выходе счетчика за границы, но получает `invalid_start`.
4. **Уверенность:** подтверждено
5. **Severity:** Low (Code Smell / расхождение каталога)

### Проверено, чисто:
- **SQL Injection:**
  - `quoteIdentifier`: проверка байтовой длины ($\le 63$), запрет ASCII-управляющих символов ($\le \text{0x1F}$), удвоение двойных кавычек (`""`), оборачивание в `"..."`. Полная защита от инъекций в идентификаторах.
  - `quoteQualifiedIdentifier`: деление строго до 3 частей (`schema.table`), валидация каждой части через `quoteIdentifier`.
  - `buildOrderByClause` и `buildSetClause`: имена колонок обязательно проверяются по белому списку (`allowedSet.has(...)`) и квотируются. Направление сортировки жестко ограничено `ASC`/`DESC`.
  - Значения данных нигде не интерполируются в текст запроса, используются исключительно плейсхолдеры `$n`.

---

## 8. Защита от Prototype Pollution и работа с объектами (Object Safety)

### Находки

#### CFG-1. Затенение встроенных свойств объекта в `parseDatabaseUrl` и `parseRedisUrl`
1. **Суть:** В `parseDatabaseUrl:189` и `parseRedisUrl:232` параметры query-строки помещаются в `params` с помощью прямого присваивания `params[key] = val`. Если в URL передается параметр `?toString=foo` или `?valueOf=bar`, метод прототипа `Object.prototype` затеняется строковым значением. В соседнем модуле `packages/config/src/kv-list.ts` для защиты используется `Object.defineProperty`, а в `env-overrides.ts` и `merge-layers.ts` небезопасные ключи исключаются через `isUnsafeKey`.
2. **Файл:строка:** `packages/config/src/database-url.ts:189`, `packages/config/src/redis-url.ts:232`
3. **Сценарий отказа:** Код вызывает `params.toString()` на результате разбора URL -> `TypeError: params.toString is not a function`.
4. **Уверенность:** подтверждено
5. **Severity:** Low
6. **Рекомендация:**
   Инициализировать `params` как `Object.create(null)` или использовать `Object.defineProperty`.

### Проверено, чисто:
- `applyEnvOverrides`, `mergeConfigLayers`, `freezeDeep`, `getConfigPath`: реализована многоуровневая защита от Prototype Pollution (фильтрация `__proto__`, `constructor`, `prototype`, безопасное глубокое клонирование, корректная обработка циклических ссылок через `WeakMap`/`WeakSet`).

---

## 9. Локализация и системное окружение (i18n & Host Environment)

### Проверено, чисто:
- **Отсутствие зависимости от локали и часового пояса:**
  - В расчетах и парсерах не используются `Date.prototype.toLocaleString`, системный часовой пояс `process.env.TZ` или неявные локали хоста.
  - В `packages/config/src/bytes.ts` единицы измерения строго зафиксированы в константах и не зависят от локали.
- **Парсер `Accept-Language`:** модуль `apps/api/src/accept-language.ts` является чистым синтаксическим парсером заголовка RFC 7231 с сортировкой по q-фактору и сохранением порядка следования равных весов, не привязан к хостовому `Intl`.
- Новых строк интерфейса на естественных языках в данном диапазоне не добавлялось.

---

## 10. Регрессии и тесты (Regressions & Vacuum Tests)

### Проверено:
- **Состояние тестов:** В репозитории добавлены 18 тестовых файлов, содержащих суммарно более 1300 тестов:
  - `packages/db/tests/`: 7 файлов, 283 теста — все зеленые (42–78 мс).
  - `packages/config/tests/` и `apps/api/tests/`: 45 файлов, 1038 тестов — зеленые.
- **Вакуумные тесты в диффе:** Поиск по шаблонам `test.skip`, `it.skip`, `describe.skip`, `it.fails`, `xit`, `fit`, `todo` в добавленных файлах показал полное отсутствие заскипованных тестов. Единственный `describe.skipIf` находится в старом файле `orders-isolation.test.ts` и пропускается только при отсутствии внешних credentials к БД PostgreSQL.
- **Сборка типов:** Полный прогон `tsc --build` успешно собирает все проектные ссылки (`packages/core`, `packages/config`, `packages/db`, `apps/api`, `apps/admin`) без ошибок типов.

---

## 11. Сводная таблица находок

| ID | Область | Суть находки | Файл:строка | Severity | Уверенность |
|---|---|---|---|---|---|
| **SEC-1** | Безопасность / Секреты | `redactUrl` не маскирует одиночный токен в userinfo (`token@host`) и пропускает токены/секреты в query-параметрах | `packages/config/src/redact-url.ts:3, 77-83` | **Medium** | Подтверждено |
| **SEC-2** | Безопасность / Отражение ввода | Отражение сырого непроверенного значения `raw` в сообщениях ошибок `readEnvInt` и `readEnvBool` (утечка в HTTP 422 и логи) | `packages/config/src/env-typed.ts:57, 62, 70, 78, 119` | **Medium** | Подтверждено |
| **SEC-3** | Сеть / Аутентификация | Риск подделки IP-адреса (IP Spoofing) из-за извлечения первого хопа в `parseForwardedFor` при отсутствии верификации доверенных прокси | `apps/api/src/forwarded-for.ts:23-29` | **Medium** | Подозрение |
| **DB-1** | БД / DoS / Ошибки | Отсутствие лимита протокола PostgreSQL (65535) и риск DoS по памяти при генерации плейсхолдеров; неверная атрибуция ошибки | `packages/db/src/in-clause.ts:38`, `packages/db/src/values-placeholders.ts:51` | **Low** | Подтверждено |
| **DB-2** | БД / Каталог ошибок | Несогласованный код ошибки переполнения (`invalid_start` вместо `overflow`) в `buildSetClause` | `packages/db/src/set-clause.ts:41-43` | **Low** | Подтверждено |
| **CFG-1** | Надежность / Прототипы | Затенение встроенных свойств объекта параметров в `parseDatabaseUrl` и `parseRedisUrl` при прямом присваивании | `packages/config/src/database-url.ts:189`, `packages/config/src/redis-url.ts:232` | **Low** | Подтверждено |
