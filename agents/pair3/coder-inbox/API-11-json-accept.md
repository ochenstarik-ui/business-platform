# API-11 — requireJsonAccept: гвард заголовка Accept (406)

> Полоса `pair3`. Кодер — `src/**`, тестер — `tests/**`, по `agents/pair/PAIR-LOOP.md`.

- **Пакет:** `apps/api`
- **Новый файл:** `apps/api/src/json-accept.ts`
- **Тесты:** `apps/api/tests/json-accept.test.ts`

Чистая функция-гвард: убедиться, что клиент готов принять `application/json`, иначе
сигнал для ответа **406 Not Acceptable**. Зеркало уже принятого `requireJsonContentType`
(`content-type.ts`), но по заголовку **Accept** ответа, а не Content-Type тела.
Подключение в `server.ts` — отдельная задача; здесь только чистый гвард + тесты. `server.ts` не трогать.

## Сигнатура (кодер публикует первым коммитом)
```ts
import { type Result, ValidationError } from '@krona/core';

export function requireJsonAccept(header: string | undefined): Result<void, ValidationError>;
```

## Требования (тестер проверяет их)
1. Заголовок отсутствует, пустой или только пробелы → **OK** (по HTTP отсутствие Accept = `*/*`).
2. `application/json` (в любом регистре, с параметрами `;charset=utf-8`) → OK.
3. Диапазоны-джокеры `*/*` и `application/*` → OK.
4. Список из нескольких типов, где есть приемлемый json/джокер (`text/html, application/json`) → OK.
5. Явный отказ через q=0: `application/json;q=0` → **ошибка** `ValidationError { field:'accept', reason:'not_acceptable' }`.
   Аналогично `*/*;q=0` (или `application/*;q=0`) при отсутствии другого приемлемого диапазона → ошибка.
6. Только неподходящие типы без json/джокера (`text/html`, `text/plain`) → ошибка `not_acceptable`.
7. Регистронезависимость типов, обрезка пробелов, корректный разбор списка через запятую и параметров `;`.
8. Без `throw` — только `Result`. Ошибка содержит только коды `{ field, reason }`, без отражения самого заголовка.

## Проверка (гейт)
`npm run lint && npm run typecheck && npm test && npm run build` — зелёные.
**Реализуй тело полностью** (не заглушку): тестер проверяет реальную логику q-значений и джокеров.

## Границы
Только `apps/api/src/json-accept.ts` + тесты. `server.ts`, `content-type.ts` и прочее не трогать.
Ветка `pair3/json-accept`.
