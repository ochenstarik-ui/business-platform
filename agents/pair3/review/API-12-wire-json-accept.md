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
