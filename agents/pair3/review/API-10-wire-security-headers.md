# API-10 — подключить securityHeaders ко всем ответам сервера

> Полоса `pair3`. Кодер — `src/**`, тестер — `tests/**`, по `agents/pair/PAIR-LOOP.md`.

- **Пакет:** `apps/api`
- **Правим файл:** `apps/api/src/server.ts`
- **Тесты:** `apps/api/tests/security-headers-wiring.test.ts` (новый файл тестов)

Чистая функция `securityHeaders()` уже реализована и принята (API-9,
`apps/api/src/security-headers.ts`). Теперь её надо **подключить**: каждый HTTP-ответ
сервера должен нести этот набор защитных заголовков. `security-headers.ts` НЕ менять.

## Где подключать
В `apps/api/src/server.ts` есть единый обработчик запроса (там же ставится
`x-request-id` через `response.setHeader(...)`) и хелпер `sendJson`. Примени
`securityHeaders()` один раз на запрос — рядом с установкой `x-request-id`
(`response.setHeader` для каждого ключа), чтобы заголовки попали во **все** ответы
(health, readiness, login, ошибки 4xx/5xx, успешные 2xx). Не дублируй в каждом `sendJson`.

## Требования (тестер проверяет их)
1. Ответ `GET` health (`200 ok`) несёт все 6 заголовков из `securityHeaders()`:
   `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`,
   `Cross-Origin-Resource-Policy: same-origin`,
   `Content-Security-Policy: default-src 'none'; frame-ancestors 'none'`, `X-DNS-Prefetch-Control: off`.
2. Те же заголовки присутствуют на ответе-ошибке (например `404 not_found` и/или `415`).
3. `x-request-id` по-прежнему присутствует (регрессия не допускается).
4. По умолчанию `Strict-Transport-Security` отсутствует (HSTS подключим отдельной задачей вместе с конфигом).
5. Значения заголовков точны (строгая сверка), без дублирования ключей.

## Подсказка по тесту
Поднять сервер через экспортируемую фабрику (как в существующих тестах `apps/api/tests/*`),
сделать реальный запрос и проверить заголовки ответа.

## Проверка (гейт)
`npm run lint && npm run typecheck && npm test && npm run build` — зелёные.
**Реализуй полностью** (не заглушку): тестер проверяет реальные заголовки на ответах.

## Границы
Кодер: только `apps/api/src/server.ts`. `security-headers.ts`, `content-type.ts` и прочие модули не менять.
Тестер: только `apps/api/tests/**`.
Ветка `pair3/wire-security-headers`.

## Отчёт кодера (2026-09-09)
- **Ветка:** `pair3/wire-security-headers`
- **Что сделано:**
  1. Опубликована и экспортирована поверхность в первом коммите (сигнал тестеру):
     - Сигнатура функции `applySecurityHeaders(response: ServerResponse, options?: SecurityHeaderOptions): void` в `apps/api/src/server.ts`.
     - Запушена ветка `pair3/wire-security-headers` в `origin`.
  2. Полностью реализована функция `applySecurityHeaders`:
     - Вызывает чистую функцию `securityHeaders(options)` из `apps/api/src/security-headers.ts`.
     - Проставляет каждый заголовок через `response.setHeader(name, value)`.
     - Обеспечивает строго точные значения заголовков без дублирования ключей.
  3. Функция `applySecurityHeaders` подключена в общем обработчике запросов `createApiServer` в `apps/api/src/server.ts`:
     - Вызывается один раз на запрос рядом с установкой `x-request-id`.
     - Благодаря механизму `response.setHeader` в Node.js HTTP заголовки гарантированно попадают во **все** ответы сервера:
       - `GET /health` (`200 ok`) — несёт все 6 базовых заголовков (`X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, `Cross-Origin-Resource-Policy: same-origin`, `Content-Security-Policy: default-src 'none'; frame-ancestors 'none'`, `X-DNS-Prefetch-Control: off`).
       - `GET /ready` (`200 ok` / `503 not_ready`).
       - `POST /sessions` и `POST /sessions/login`, `POST /sessions/refresh`.
       - Все аутентифицированные эндпоинты (успешные 2xx, 204 No Content).
       - Ошибки (404 not_found, 415 unsupported_media_type, 413 payload_too_large, 401, 409, 422, 500).
     - `x-request-id` по-прежнему присутствует (регрессия не допущена).
     - По умолчанию `Strict-Transport-Security` отсутствует (`options?.hsts` по умолчанию `undefined`/`false`).
  4. В `ApiServerOptions` добавлен опциональный параметр `securityHeaderOptions?: SecurityHeaderOptions` для возможности гибкой настройки.
  5. Все заглушки «не реализовано» устранены, рабочий код полностью написан и готов к работе.
  6. Дисциплина ролей (PAIRED-TESTING): изменён строго только файл `apps/api/src/server.ts`. Тестовые файлы (`tests/**`) не модифицировались и не просматривались. Другие модули `src/**` не изменялись.
  7. Оркестрация: черновик реализации выполнен Flash (high), доработка и аудит краевых случаев, инвариантов и чистоты проведены Gemini Pro (high).
  8. Локальные проверки (гейт):
     - `npm run lint` — ОК (0 ошибок).
     - `npm run typecheck` (`tsc --build`) — ОК (0 ошибок во всех пакетах).
     - `npm test` (`vitest run`) — ОК (75 test files passed, 1 skipped, 1302 passed, 0 failed).
     - `npm run build` (`turbo run build`) — ОК (все 15 пакетов monorepo собраны успешно).
- **Что спорно:**
  - Спорных моментов нет. Поведение строго соответствует требованиям спецификации API-10.
