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

## Отчёт кодера (2026-09-10)
- **Ветка:** `pair3/json-accept`
- **Что сделано:**
  1. Опубликована и экспортирована поверхность в первом коммите (сигнал тестеру):
     - Сигнатура функции `requireJsonAccept(header: string | undefined): Result<void, ValidationError>` в `apps/api/src/json-accept.ts`.
     - Запушена ветка `pair3/json-accept` в `origin` (коммит `13be9b1`).
  2. Полностью реализована функция `requireJsonAccept`:
     - Обработка отсутствующего заголовка, пустой строки или строки только из пробелов -> `ok(undefined)` (согласно RFC 9110, отсутствие Accept трактуется как `*/*`).
     - Разбор списка media ranges через запятую с сохранением целостности строк в кавычках (`splitRespectingQuotes`).
     - Разбор параметров каждого media range через точку с запятой (включая регистронезависимый ключ `q` и произвольные параметры типа `charset=utf-8`).
     - Поддержка значений веса `q`:
       - Строгое распознавание явного отказа `q=0`, `q=0.0`, `q=0.00`, `q=0.000` (`<= 0`).
       - Распознавание положительных весов от 0 до 1.
       - Корректный fallback в 1.0 при отсутствии параметра `q` или при пустом/нечисловом значении согласно RFC 9110.
     - Корректная иерархия специфичности согласно RFC 9110 (Content Negotiation):
       - Уровень 3 (`application/json`): высший приоритет. При явном `q=0` возвращает ошибку `ValidationError { field: 'accept', reason: 'not_acceptable' }`, даже если в заголовке присутствует общий джокер `*/*` (или `*/*;q=1`).
       - Уровень 2 (`application/*`): второй приоритет. При явном `q=0` возвращает ошибку, если нет более специфичного `application/json` с `q > 0`.
       - Уровень 1 (`*/*`): третий приоритет (джокер). При явном `q=0` возвращает ошибку, если нет более специфичного приемлемого диапазона с `q > 0`.
       - Неподходящие типы (например, `text/html, text/plain`) без json/джокера возвращают ошибку `ValidationError { field: 'accept', reason: 'not_acceptable' }`.
     - Функция чистая и детерминированная, не выбрасывает исключений (только `Result`). Объект ошибки содержит строго `{ field: 'accept', reason: 'not_acceptable' }` без отражения самого заголовка.
     - Отсутствуют зависимости от внешних пакетов, локали хоста и таймзон.
     - Все throw-заглушки устранены, тело функции реализовано полностью.
  3. Дисциплина ролей (PAIRED-TESTING): модифицирован строго только файл `apps/api/src/json-accept.ts`. Тестовые файлы (`tests/**`) не трогались и не просматривались. Другие файлы исходного кода не затрагивались.
  4. Оркестрация: черновик реализации выполнен моделью Flash (high), аудит краевых случаев, инвариантов и чистоты проведён Gemini Pro (high).
  5. Локальные проверки (гейт):
     - `npm run lint` — ОК (0 ошибок).
     - `npm run typecheck` (`tsc --build`) — ОК (0 ошибок).
     - `npm test` (`vitest run`) — ОК (77 test files passed, 1 skipped, 1353 tests passed, 0 failures).
     - `npm run build` (`turbo run build`) — ОК (все 15 пакетов собраны успешно).
- **Что спорно:**
  - Спорных моментов нет. Реализация строго удовлетворяет всем 8 требованиям спецификации и RFC 9110.

## Отчёт о приёмке (тестировщик agy3-test)

- **Ветка:** `pair3/json-accept`
- **Тесты:** `apps/api/tests/json-accept.test.ts` (36 тестов, полное покрытие требований API-11):
  1. Поверхность и контракт Result:
     - Экспорт функции `requireJsonAccept(header: string | undefined): Result<void, ValidationError>`;
     - Возврат Ok Result (`value: undefined`) при подходящих типах;
     - Возврат Err Result (`error: ValidationError`, `code: 'VALIDATION_ERROR'`) при неподходящих типах.
  2. Требование 1 (отсутствующий, пустой или заголовок из пробелов):
     - `undefined` -> OK;
     - пустая строка `''` -> OK;
     - пробельные строки (`' '`, `'   '`, `'\t'`, `'\n'`, `'\r\n'`, `'  \t  \n  '`) -> OK.
  3. Требование 2 (`application/json`, регистронезависимость, параметры):
     - точное совпадение `application/json` -> OK;
     - любые регистры (`APPLICATION/JSON`, `Application/Json`, `aPpLiCaTiOn/JsOn`) -> OK;
     - параметры (`charset=utf-8`, `charset=UTF-8`, `charset="utf-8"`, `boundary`, `profile`, `q=1.0`, `q=0.9`, `q=0.5`) -> OK;
     - пробелы до/после и вокруг параметров -> OK.
  4. Требование 3 (джокеры `*/*` и `application/*`):
     - `*/*` -> OK;
     - `application/*` -> OK;
     - с пробелами, в верхнем/смешанном регистре -> OK;
     - с параметрами и `q > 0` (`*/*; q=0.8`, `application/*; q=0.9`) -> OK.
  5. Требование 4 (список через запятую):
     - `text/html, application/json` -> OK;
     - `application/json` в разных позициях списка -> OK;
     - списки с джокерами (`text/html, */*`, `text/plain, application/*`) -> OK;
     - типичные браузерные Accept-заголовки -> OK;
     - произвольные пробелы вокруг запятых и точек с запятой -> OK.
  6. Требование 5 (явный отказ через `q=0`):
     - `application/json;q=0` -> Err (`ValidationError`, `{ field: 'accept', reason: 'not_acceptable' }`);
     - различные форматы `q=0` (`q=0`, `q=0.0`, `q=0.00`, `q=0.000`, верхний регистр `Q=0`) -> Err;
     - `*/*;q=0` при отсутствии других подходящих типов -> Err;
     - `application/*;q=0` при отсутствии других подходящих типов -> Err;
     - `application/json;q=0` даже при наличии других типов с `q > 0` (`text/html, application/json;q=0`) -> Err;
     - явный отказ `application/json;q=0` переопределяет джокеры (`*/*;q=0.8, application/json;q=0`, `application/*;q=0.9, application/json;q=0`) -> Err;
     - джокер `*/*;q=0`, но явный `application/json` с `q > 0` (`*/*;q=0, application/json`) -> OK.
  7. Требование 6 (неподходящие типы):
     - одиночные неподходящие типы (`text/html`, `text/plain`, `application/xml`, `application/octet-stream`, `image/png`, и др.) -> Err;
     - несовпадающие джокеры (`text/*`, `image/*`, `audio/*`, `video/*`) -> Err;
     - списки неподходящих типов -> Err.
  8. Требование 7 (робастность парсинга):
     - пробелы вокруг знака равенства (`application/json; q = 0.8`, `application/json; q = 0`) -> корректная обработка;
     - параметры в различном порядке -> OK;
     - некорректные MIME-типы (`not-a-valid-mime`, `application/`, `/json`, `???`, `;;;`) -> Err без падений.
  9. Требование 8 (Result-контракт, безопасность исключений, отсутствие отражения заголовка):
     - отсутствие исключений на враждебных входах (длинные строки, null-байты, инъекции XSS/LDAP);
     - отсутствие отражения заголовка в тексте или деталях ошибки (`details` строго `{ field: 'accept', reason: 'not_acceptable' }`);
     - чистота и идемпотентность функции.
- **Результаты прогона гейта:**
  - `npm run lint` — ОК (0 ошибок).
  - `npm run typecheck` (`tsc --build`) — ОК (0 ошибок во всех пакетах).
  - `npm test` (`vitest run`) — ОК (78 test files passed, 1 skipped, 1389 passed, **0 failed**):
    - `apps/api/tests/json-accept.test.ts` — 36/36 passed.
  - `npm run build` (`turbo run build`) — ОК (все 15 пакетов monorepo собраны успешно).
- **Дисциплина ролей:**
  - Тестировщик владеет исключительно `tests/**` (`apps/api/tests/json-accept.test.ts`).
  - Файлы реализации `src/**` не просматривались и не изменялись.
- **Статус:** Всё зелёное (0 фейлов, реальный запуск гейта, заглушек нет). Перенесено в `agents/pair3/done/`.
