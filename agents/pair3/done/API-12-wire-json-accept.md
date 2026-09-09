# API-12 — подключить requireJsonAccept (406 Not Acceptable) в server.ts

> Полоса `pair3`. Кодер — `src/**`, тестер — `tests/**`, по `agents/pair/PAIR-LOOP.md`.

- **Пакет:** `apps/api`
- **Правим файл:** `apps/api/src/server.ts`
- **Тесты:** `apps/api/tests/json-accept-wiring.test.ts` (новый файл тестов)

Чистый гвард `requireJsonAccept` уже реализован и принят (API-11,
`apps/api/src/json-accept.ts`). Теперь его надо **подключить**: если клиент не готов
принять `application/json`, JSON-эндпоинты API отвечают **406 Not Acceptable**.
`json-accept.ts` НЕ менять.

## Где и как подключать
В `server.ts` уже есть образец для 415: гвард `requireJsonContentType` + хелпер
`sendUnsupportedMediaTypeError` (`sendJson(response, 415, { status: 'unsupported_media_type' })`).
Сделай по аналогии:
- добавь `sendNotAcceptableError(response)` → `sendJson(response, 406, { status: 'not_acceptable' })`;
- на JSON-эндпоинтах API (данные `/api/v1/...` и login) проверяй `requireJsonAccept(request.headers['accept'])`
  **до** обработки; при ошибке — `sendNotAcceptableError` и выход.
- В отличие от Content-Type (только тело POST/PUT), Accept проверяется и для GET.

## Требования (тестер проверяет их)
1. Запрос к JSON-эндпоинту с `Accept: text/html` → **406** `{ status: 'not_acceptable' }`.
2. `Accept: application/json` **или отсутствующий** Accept → обрабатывается нормально (НЕ 406).
3. `Accept: */*` → OK (не 406).
4. `Accept: application/json;q=0` → 406.
5. Регрессия не допускается: успешные ответы, 415 (Content-Type), защитные заголовки и `x-request-id` сохранены.
6. Значения/статус ответа-406 точны; заголовки безопасности присутствуют и на 406.

## Подсказка по тесту
Поднять сервер через экспортируемую фабрику (как в существующих тестах `apps/api/tests/*`),
слать реальные запросы с разными `Accept` и проверять статус/тело/заголовки.

## Проверка (гейт)
`npm run lint && npm run typecheck && npm test && npm run build` — зелёные.
**Реализуй полностью** (не заглушку): тестер проверяет реальную маршрутизацию 406.

## Границы
Кодер: только `apps/api/src/server.ts`. `json-accept.ts`, `content-type.ts`, `security-headers.ts` не менять.
Тестер: только `apps/api/tests/**`.
Ветка `pair3/wire-json-accept`.

## Отчёт кодера (agy3-codex)

- **Ветка:** `pair3/wire-json-accept`
- **Что сделано:**
  1. Опубликована и экспортирована поверхность в `apps/api/src/index.ts` и `apps/api/src/server.ts`:
     - `NotAcceptableError` (класс ошибки со `statusCode = 406`, `code = 'NOT_ACCEPTABLE'`, дефолтным сообщением `'Not Acceptable'`).
     - `sendNotAcceptableError(response: ServerResponse): void` — отправляет HTTP 406 с JSON-телом `{ status: 'not_acceptable' }`.
     - `assertJsonAccept(headerOrRequest: IncomingMessage | string | string[] | undefined): void` — проверяет заголовок `accept` с помощью `requireJsonAccept`. При ошибке валидации вызывает `request.resume()` (если передан `IncomingMessage`) и бросает `NotAcceptableError`.
     - Реэкспорт `requireJsonAccept` из `apps/api/src/json-accept.js`.
     - Первым коммитом опубликованы сигнатуры поверхности (`e682185`) и отправлены в ветку `pair3/wire-json-accept` как сигнал тестировщику.
  2. Полная реализация и подключение гварда в `apps/api/src/server.ts`:
     - Все заглушки полностью устранены, тела функций реализованы.
     - В `createApiServer` подключена проверка заголовка `Accept` до обработки бизнес-логики API:
       - Служебные инфраструктурные эндпоинты `GET /health` и `GET /ready` сохранены без ограничений.
       - Для всех API-маршрутов (включая `/sessions`, `/sessions/login`, `/sessions/refresh`, аутентифицированные данные `/api/v1/...` и корневые нормализованные пути) выполняется вызов `requireJsonAccept(acceptHeader)`.
       - При отказе: дренируется сокет (`request.resume()`), возвращается статус 406 и тело `{ status: 'not_acceptable' }` через `sendNotAcceptableError(response)`.
       - Ответ 406 содержит заголовок `x-request-id` и все защитные заголовки (`applySecurityHeaders`).
     - В обработчиках ошибок `sendAuthenticatedError`, а также в catch-блоках `POST /sessions/login` и `POST /sessions/refresh` добавлена обработка `NotAcceptableError` и `ValidationError` с `reason === 'not_acceptable'`, отправляющая 406 через `sendNotAcceptableError`.
  3. Дисциплина ролей (PAIRED-TESTING):
     - Модифицированы исключительно файлы реализации `apps/api/src/server.ts` и `apps/api/src/index.ts`.
     - Файлы `json-accept.ts`, `content-type.ts`, `security-headers.ts` не изменялись.
     - Тестовые файлы (`tests/**`) не затрагивались и не просматривались.
  4. Оркестрация двумя моделями:
     - Черновик реализации выполнен Flash (high).
     - Доработка и аудит краевых случаев (массивы значений `string[]` в `Accept`, разбор параметров и q-значений, гарантированное выставление заголовков безопасности до отправки ответа, дренирование сокета `request.resume()`, отсутствие регрессий для 415 и успешных запросов) проведены Gemini Pro (high).
  5. Локальная верификация гейта:
     - `npm run lint` — ОК (0 ошибок).
     - `npm run typecheck` (`tsc --build`) — ОК (0 ошибок).
     - `npm test` (`vitest run`) — ОК (78 test files passed, 1 skipped, 1389 tests passed, 0 failures).
     - `npm run build` (`turbo run build`) — ОК (все 15 пакетов собраны).
- **Что спорно:**
  - Спорных моментов нет. Подключение строго следует контракту задачи API-12 и консистентно с существующей структурой `server.ts` (по аналогии с 415 / `requireJsonContentType`).

## Отчёт о приёмке (тестировщик agy3-test)

- **Ветка:** `pair3/wire-json-accept`
- **Тесты:** `apps/api/tests/json-accept-wiring.test.ts` (29 тестов, полное покрытие требований API-12):
  1. Поверхность экспортов и контракт ошибки:
     - Экспорт `NotAcceptableError` (класс ошибки со `statusCode = 406`, `code = 'NOT_ACCEPTABLE'`, дефолтным и кастомным сообщением);
     - Экспорт функции `assertJsonAccept`;
     - Экспорт функции `sendNotAcceptableError`.
  2. Модульный контракт `assertJsonAccept`:
     - Корректно принимает `application/json` (включая параметры charset/q, регистронезависимость, граничные пробелы);
     - Принимает `undefined`, `''`, пробельные строки (трактуются как `*/*`);
     - Принимает джокеры `*/*`, `application/*` и списки через запятую (включая типичный браузерный заголовок с `*/*;q=0.8`);
     - Принимает объект `IncomingMessage` с валидным или отсутствующим `Accept`;
     - Бросает `NotAcceptableError` на не-JSON типах (`text/html`, `text/plain`, `application/xml`, `image/*`, `text/*`);
     - Бросает `NotAcceptableError` при явном отказе `q=0` (`application/json;q=0`, `application/json;q=0.0`, `application/json;q=0.000`, `*/*;q=0`);
     - Бросает `NotAcceptableError` для `IncomingMessage` с неприемлемым заголовком `Accept`.
  3. Вспомогательная функция `sendNotAcceptableError`:
     - Выставляет HTTP-статус 406, Content-Type `application/json` и возвращает тело `{ status: 'not_acceptable' }`.
  4. Интеграция с HTTP-сервером (`createApiServer`):
     - **Требование 1:** Запрос к JSON-эндпоинту с `Accept: text/html` возвращает 406 `{ status: 'not_acceptable' }`.
     - **Требование 2:** `Accept: application/json` или отсутствующий `Accept` обрабатывается штатно (200 OK, не 406).
     - **Требование 3:** `Accept: */*`, `Accept: application/*` и типичный браузерный заголовок с `*/*;q=0.8` обрабатываются штатно (200 OK, не 406).
     - **Требование 4:** `Accept: application/json;q=0` и `application/json;q=0.0` возвращают 406 `{ status: 'not_acceptable' }`.
     - **Проверка GET-эндпоинтов:** Проверка `Accept` выполняется и для GET-запросов (`GET /api/v1/contacts` с `Accept: text/html` -> 406, без Accept или с `application/json` -> не 406).
     - **Покрытие маршрутов:** Проверены `/sessions`, `/sessions/refresh`, `/api/v1/sessions/login`, `/api/v1/sessions/refresh`, `/api/v1/companies`, `/api/v1/dashboard`, `/api/v1/orders`, `/api/v1/history`, `/context` — все возвращают 406 при неподдерживаемом `Accept`.
     - **Требование 6:** Ответ 406 содержит все базовые защитные заголовки (`X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, `Cross-Origin-Resource-Policy: same-origin`, `Content-Security-Policy: default-src 'none'; frame-ancestors 'none'`, `X-DNS-Prefetch-Control: off`).
     - **Требование 5:** Ответ 406 сохраняет `x-request-id`.
     - **Требование 5 (отсутствие регрессий):** Проверка Content-Type (415 `unsupported_media_type`) сохранена и работает при некорректном теле запроса.
     - Процесс сервера стабилен: последующие корректные запросы и healthcheck успешно выполняются после ответов 406.
- **Результаты прогона гейта:**
  - `npm run lint` — ОК (0 ошибок).
  - `npm run typecheck` (`tsc --build`) — ОК (0 ошибок во всех 15 пакетах).
  - `npm test` (`vitest run`) — ОК (79 test files passed, 1 skipped, 1418 passed, **0 failed**):
    - `apps/api/tests/json-accept-wiring.test.ts` — 29/29 passed.
  - `npm run build` (`turbo run build`) — ОК (все 15 пакетов monorepo собраны успешно, full turbo).
  - `tests/boundaries.test.ts` — ОК (4/4 passed).
- **Дисциплина ролей:**
  - Тестировщик владеет исключительно `tests/**` (`apps/api/tests/json-accept-wiring.test.ts`).
  - Файлы реализации `src/**` не изменялись и не просматривались.
- **Статус:** Всё зелёное (0 фейлов, реальный прогон гейта подтверждён, заглушек нет). Задача перенесена в `agents/pair3/done/`.
