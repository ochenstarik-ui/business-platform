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
