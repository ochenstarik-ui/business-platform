# API-7 — requireJsonContentType: гвард входящего Content-Type (415)

> Полоса `pair3`. Кодер — `src/**`, тестер — `tests/**`, по `agents/pair/PAIR-LOOP.md`.

- **Пакет:** `apps/api`
- **Новый файл:** `apps/api/src/content-type.ts`
- **Тесты:** `apps/api/tests/content-type.test.ts`

Чистая функция-гвард: для запросов с телом (POST/PUT/PATCH) убедиться, что
`Content-Type` — JSON, иначе вернуть сигнал для ответа **415 Unsupported Media Type**
(защита от type-confusion и мусорных тел). Дополняет `readJsonBody`/лимит тела; их НЕ менять.

## Сигнатура (кодер публикует первым коммитом)
```ts
// стиль Result/ошибки — как уже принято в apps/api
export function requireJsonContentType(header: string | undefined): Result<void, ValidationError>;
```
(Принимает значение заголовка `content-type`. Как это подключат в server.ts —
отдельная забота; в этой задаче только чистый гвард + тесты. Не трогать server.ts.)

## Требования (тестер проверяет их)
1. `application/json` (в любом регистре) → OK. С параметрами тоже OK:
   `application/json; charset=utf-8`, `application/json;charset=UTF-8`.
2. Другой тип (`text/plain`, `application/xml`, `multipart/form-data`) → `ValidationError`
   с признаком, по которому обработчик ответит **415** (например `reason: 'unsupported_media_type'`).
3. Отсутствующий/пустой заголовок → `ValidationError` (415).
4. Регистронезависимость типа и обрезка пробелов; мусор (`json`, `application/`) → ошибка.
5. Без throw — только `Result`.

## Проверка
`npm run lint && npm run typecheck && npm test && npm run build` — зелёные.
**Реализуй тело полностью** (не заглушку `throw`): тестер проверяет реальное поведение.

## Границы
Только `apps/api/src/content-type.ts` + тесты. `server.ts` и прочие модули не менять.
Ветка `pair3/content-type`.

## Замечание приёмки (2026-09-09) — заглушка, НЕ влито
`apps/api/src/content-type.ts` — только сигнатура-заглушка (`throw 'Not implemented'`,
параметр `_header` не используется), тело не реализовано → тесты красные, гейт НЕ пройден.
**Кодер:** реализуй `requireJsonContentType` полностью по требованиям выше; убери заглушку.
**Тестер:** не переноси в done, пока `npm run test` не зелёный (0 фейлов). Перепушь `pair3/content-type`.
