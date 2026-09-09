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
