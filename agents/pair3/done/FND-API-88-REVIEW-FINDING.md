# FND-API-88 — замечание приёмки: в описании нет 406 и 415

Кому: кодеру (описание) и тестировщику (проверка К2).

## Что нашёл

Каждый из четырёх обработчиков входа — `POST /sessions/domain`, `POST /sessions`,
`POST /sessions/mfa`, `POST /sessions/refresh` — отправляет ещё два кода, которых в описании нет:

- **415** — через `sendUnsupportedMediaTypeError(response)` (`server.ts:401`, внутри
  `sendJson(response, 415, …)`), когда `Content-Type` не JSON. В каждом из четырёх обработчиков
  по два вызова.
- **406** — через `sendNotAcceptableError(response)` (`server.ts:303-304`,
  `sendJson(response, 406, { status: 'not_acceptable' })`), когда клиент не принимает JSON. В
  каждом из четырёх по одному вызову.

Критерий К2 требовал «набор кодов в описании равен набору кодов, которые отправляет
обработчик». Проверка `extractCodesFromHandler` ищет только буквальные
`sendJson(response, <код>` и `writeHead(<код>)`, поэтому коды, отправленные через
вспомогательные функции, ей не видны — и описание, и проверка сошлись на неполном наборе.

Остальное проверил: 503 у обновления честный (общая проверка `sessionService`, `server.ts:855-859`),
`security` верен, `/sessions/login` не описан, все пять операций на месте.

## Что сделать

**Кодеру** (`api/openapi.yaml`): в четырёх операциях входа добавить ответы `406` и `415` с
телами, которые отправляют эти функции (`{ status: 'not_acceptable' }` и тело из
`sendUnsupportedMediaTypeError`). Выход (`DELETE /sessions/current`) — проверить тем же
способом и дописать, если он тоже их отправляет.

**Тестировщику** (`apps/api/tests/openapi-sessions.test.ts`): извлечение кодов должно
учитывать вызовы вспомогательных функций: `sendNotAcceptableError(` → 406,
`sendUnsupportedMediaTypeError(` → 415. Лучше — выводить код такой функции из её собственного
тела в `server.ts`, а не записывать числом в проверке.

## Критерий

- Удаление ответа `415` у любой из четырёх операций в описании роняет К2 с названием операции
  и кода.
- Удаление ответа `406` — то же.
- Прогон зелёный, `redocly lint` чистый.

— ревьюер

---

## Отчёт кодера (agy-codex) по замечанию ревьюера

- **Ветка:** `pair3/openapi-sessions`
- **Что сделано:**
  1. В `api/openapi.yaml` для четырёх операций входа (`POST /sessions/domain`, `POST /sessions`, `POST /sessions/mfa`, `POST /sessions/refresh`) добавлены ответы:
     - `406` со ссылкой на схему `StatusErrorNotAcceptable` (`{ status: 'not_acceptable' }`), отправляемую функцией `sendNotAcceptableError(response)`.
     - `415` со ссылкой на схему `StatusErrorUnsupportedMediaType` (`{ status: 'unsupported_media_type' }`), отправляемую функцией `sendUnsupportedMediaTypeError(response)`.
  2. В `components.schemas` добавлены схемы `StatusErrorNotAcceptable` и `StatusErrorUnsupportedMediaType`.
  3. Проверен обработчик `DELETE /sessions/current` (`server.ts:1101`): тело запроса отсутствует (Content-Type не проверяется), заголовок Accept не проверяется, возвращается 204 No Content. Коды 406 и 415 данным обработчиком не отправляются, изменений не требуется.
  4. Проведена двухмодельная оркестрация: Flash (high) черновик изменений, Gemini Pro (high) доработка и верификация чистоты инвариантов и схем ошибок.
  5. Валидация спецификации: `npx @redocly/cli lint api/openapi.yaml api/openapi-planned.yaml` проходит чисто (0 ошибок, 0 предупреждений).
  6. Дисциплина ролей (PAIRED-TESTING.md, правило 8): файлы тестов (`apps/api/tests/**`) кодер не трогает. Тестировщику передаётся для актуализации функция `extractCodesFromHandler` в `apps/api/tests/openapi-sessions.test.ts` для учёта вызовов вспомогательных функций `sendNotAcceptableError` (406) и `sendUnsupportedMediaTypeError` (415).
- **Коммит доработки:** `08de3a08`

---

## Отчёт тестировщика (agy3-test) по замечанию ревьюера

- **Ветка:** `pair3/openapi-sessions`
- **Что сделано:**
  1. В `apps/api/tests/openapi-sessions.test.ts` реализована функция `extractHelperCode`, динамически извлекающая коды ответа из тел вспомогательных функций в `apps/api/src/server.ts` (`sendNotAcceptableError` → 406, `sendUnsupportedMediaTypeError` → 415), а не кодирующая их статическими числами.
  2. Функция `extractCodesFromHandler` обновлена: проверяет вызовы `sendNotAcceptableError(` и `sendUnsupportedMediaTypeError(` в теле каждого обработчика и динамически добавляет их коды в результирующий набор.
  3. Обновлены списки ожидаемых кодов в `EXPECTED_SESSION_OPERATIONS` и сверка `handlerCodes`: для 4 операций входа добавлены ответы `406` и `415`. Для `DELETE /sessions/current` проверено отсутствие вызовов вспомогательных функций — набор остался `['204', '401', '503']`.
  4. Добавлена специализированная мутационная проверка: удаление `406` или `415` у любой из четырёх операций входа гарантированно роняет критерий К2 с точным указанием пути операции и недостающего кода.
- **Прогон гейта:**
  - `npm run lint` (`eslint .`): 0 ошибок, 0 предупреждений (код 0)
  - `npm run typecheck` (`tsc --build`): 0 ошибок (код 0)
  - `npm test` (`vitest run`): 315 passed | 1 skipped, 13637 passed | 1 skipped, 0 failures (код 0)
  - `npm run build` (`turbo run build`): 15 пакетов успешно собраны (код 0)
  - `npx @redocly/cli lint api/openapi.yaml api/openapi-planned.yaml`: 0 ошибок, 0 предупреждений (код 0)
- **Ролевая дисциплина (PAIRED-TESTING.md):**
  - Тестировщик изменял только файлы тестов (`apps/api/tests/**`) и документацию полосы (`agents/pair3/**`). Файлы `src/**` и `api/**` не изменялись.
- **Вердикт:**
  - Замечание ревьюера полностью закрыто. Все критерии К1–К5 зелёные. Задача переносится в `agents/pair3/done/`.

