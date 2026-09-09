# API-13 — parseFields: разбор sparse fieldset (?fields=) с allowlist

> Полоса `pair3` (пакет `apps/api`). Кодер — `src/**`, тестер — `tests/**`, по `agents/pair/PAIR-LOOP.md`.

- **Пакет:** `apps/api`
- **Новый файл:** `apps/api/src/fields.ts`
- **Тесты:** `apps/api/tests/fields.test.ts`

Чистая функция: разобрать query-параметр `fields` (разреженный набор полей, напр.
`?fields=id,name,email`) и провалидировать по allowlist сущности. Дополняет `pagination.ts`
и `date-range.ts`. Подключение в эндпоинты — отдельная задача; здесь только чистая функция + тесты.
`server.ts`, `contacts.ts`, `companies.ts` НЕ трогать.

## Сигнатура (кодер публикует первым коммитом)
```ts
import { type Result, ValidationError } from '@krona/core';

export function parseFields(
  raw: string | undefined,
  allowed: readonly string[],
): Result<string[], ValidationError>;
```

## Требования (тестер проверяет их)
1. `raw` отсутствует/пустая строка/только пробелы → `ok([])` (пустой набор = «все поля», решает вызывающий).
2. `'id,name,email'` со всеми полями из `allowed` → `ok(['id','name','email'])` с сохранением порядка.
3. Любое поле не из `allowed` → `err(ValidationError { field:'fields', reason:'field_not_allowed' })`
   (единый код с существующим разбором `sort`; сам недопустимый ввод в ошибку не отражать).
4. Обрезка пробелов вокруг имён, игнорирование пустых сегментов (`'id,,name'` → `['id','name']`).
5. Дубли схлопываются с сохранением первого вхождения (`'id,id,name'` → `['id','name']`).
6. Пустой `allowed` (длина 0) → `err(... reason:'empty_allowed')`.
7. Регистр имён полей НЕ менять (совпадение с `allowed` точное, case-sensitive).
8. Без `throw` — только `Result`.

## Проверка (гейт)
`npm run lint && npm run typecheck && npm test && npm run build` — зелёные.
Если `eslint-plugin-boundaries` заблокирует импорт `@krona/core` — построчный disable как принято.
**Реализуй полностью** (не заглушку): тестер проверяет allowlist, дедуп и порядок.

## Границы
Только `apps/api/src/fields.ts` + тесты. `server.ts`, `contacts.ts`, `companies.ts`, `pagination.ts` не трогать.
Ветка `pair3/parse-fields`.

## Отчёт кодера (2026-09-10)
- **Ветка:** `pair3/parse-fields`
- **Что сделано:**
  1. Опубликована поверхность в первом коммите (сигнал тестеру):
     - Сигнатура функции `parseFields(raw: string | undefined, allowed: readonly string[]): Result<string[], ValidationError>` в `apps/api/src/fields.ts`.
     - Запушена ветка `pair3/parse-fields` в `origin` (коммит `c56b387`).
  2. Полностью реализована функция `parseFields` (коммит `300d03f`):
     - Защита от пустого или непереданного `allowed` (длина 0) -> `err(new ValidationError({ field: 'fields', reason: 'empty_allowed' }))`.
     - Обработка `raw`: отсутствие (`undefined`), `null` или пустая строка/строка из пробелов -> `ok([])` (пустой набор = «все поля», решает вызывающий).
     - Разбор списка полей через запятую с обрезкой пробелов вокруг каждого поля (`trim()`).
     - Игнорирование пустых сегментов (`'id,,name'` -> `['id', 'name']`, строки только из запятых/пробелов дают `ok([])`).
     - Проверка каждого поля на вхождение в `allowed` за O(1) через `Set(allowed)`. Любое недопустимое поле возвращает `err(new ValidationError({ field: 'fields', reason: 'field_not_allowed' }))` без отражения самого поля в ошибке.
     - Дедупликация повторяющихся полей с сохранением первого вхождения и сохранением исходного порядка (`Set(seen)` + массив `fields`).
     - Сохранение точного регистра имён полей (case-sensitive соответствие с `allowed`).
     - Функция чистая, без побочных эффектов, без `throw` (строго `Result<string[], ValidationError>`).
     - Без зависимостей от часового пояса или локали хоста; без использования number на денежном пути.
     - Все заглушки «не реализовано» полностью устранены, рабочий код написан строго по заданию.
  3. Дисциплина ролей (PAIRED-TESTING): создан и изменён исключительно файл `apps/api/src/fields.ts`. Файлы тестов (`tests/**`) не создавались, не изменялись и не просматривались. Другие файлы исходного кода (`server.ts`, `contacts.ts`, `companies.ts`, `pagination.ts`) не модифицировались.
  4. Оркестрация двумя моделями: черновик реализации выполнен моделью Flash (high), доработка и аудит краевых случаев и инвариантов проведены Gemini Pro (high).
  5. Локальные проверки (гейт):
     - `npm run lint` — ОК (0 ошибок).
     - `npm run typecheck` (`tsc --build`) — ОК (0 ошибок).
     - `npm test` (`vitest run`) — ОК (80 test files passed, 1 skipped, 1444 passed, 0 failures).
     - `npm run build` (`turbo run build`) — ОК (все 15 пакетов собраны успешно).
- **Что спорно:**
  - Спорных моментов нет. Реализация строго соответствует всем 8 требованиям спецификации API-13.

## Отчёт о приёмке (тестировщик agy3-test)

- **Ветка:** `pair3/parse-fields`
- **Тесты:** `apps/api/tests/fields.test.ts` (38 тестов, полное покрытие требований API-13):
  1. Поверхность экспортов и контракт Result (Требование 8):
     - Экспорт функции `parseFields` с сигнатурой `(raw: string | undefined, allowed: readonly string[]): Result<string[], ValidationError>`.
     - Возврат Ok Result с массивом строк для валидного ввода.
     - Возврат Err Result с экземпляром `ValidationError` (`code = 'VALIDATION_ERROR'`) для невалидного ввода.
     - Полное отсутствие необработанных исключений (`never throws`): безопасная работа на пустых, неопределённых, некорректных строках.
  2. Требование 1: Отсутствующий, пустой или состоящий только из пробелов `raw` -> `ok([])`:
     - `raw = undefined` -> `ok([])`.
     - Пустая строка `''` -> `ok([])`.
     - Пробельные строки ('   ', таб, переводы строк '\r\n') -> `ok([])`.
     - Строки только из запятых и пробелов (',,,', ' , , ') -> `ok([])`.
  3. Требование 2: Валидные поля из `allowed` -> `ok([...])` с сохранением порядка:
     - Все поля из `allowed` ('id,name,email') -> `ok(['id', 'name', 'email'])`.
     - Порядок запрошенных полей строго сохраняется по входному параметру `raw` (а не по порядку в `allowed`).
     - Запрос одного поля ('name') -> `ok(['name'])`.
     - Поддержка `readonly string[]` для списка `allowed`.
  4. Требование 3: Поле не из `allowed` -> `err(ValidationError { field: 'fields', reason: 'field_not_allowed' })`:
     - Одиночное недопустимое поле -> ошибка со статусом `VALIDATION_ERROR` и деталями `{ field: 'fields', reason: 'field_not_allowed' }`.
     - Смесь валидных и невалидных полей ('id,password,email') -> возврат ошибки.
     - Полностью невалидный список -> возврат ошибки.
     - Недопустимый ввод не отражается в тексте ошибки (`message`), сериализации (`JSON.stringify`) или свойствах ошибки (проверено canary-токеном).
  5. Требование 4: Обрезка пробелов вокруг имён и игнорирование пустых сегментов:
     - Обрезка пробелов, табов и переводов строк вокруг имён полей (' id , name , email ').
     - Игнорирование пустых сегментов между запятыми ('id,,name' -> ['id', 'name']).
     - Игнорирование ведущих и замыкающих запятых (',id,name,').
     - Корректная обработка произвольных комбинаций пустых сегментов и пробелов.
  6. Требование 5: Схлопывание дубликатов с сохранением первого вхождения:
     - Соседние дубликаты ('id,id,name' -> ['id', 'name']).
     - Несоседние дубликаты ('name,id,name,email,id' -> ['name', 'id', 'email']).
     - Дубликаты с разным количеством пробелов ('id,  id  , id\t' -> ['id']).
     - Дубликат запрещённого поля корректно отклоняется с `field_not_allowed`.
  7. Требование 6: Пустой `allowed` (длина 0) -> `err(... reason: 'empty_allowed')`:
     - `allowed = []` с непустым `raw` ('id') -> `{ field: 'fields', reason: 'empty_allowed' }`.
     - `allowed = []` с `undefined` -> `{ field: 'fields', reason: 'empty_allowed' }`.
     - `allowed = []` с пустой или пробельной строкой -> `{ field: 'fields', reason: 'empty_allowed' }`.
  8. Требование 7: Case-sensitivity (точный регистр, совпадение с `allowed`):
     - Точное сохранение регистра camelCase ('userId,firstName').
     - Отклонение полей при несовпадении регистра ('userid' vs 'userId', 'USERID' vs 'userId').
     - Поддержка uppercase ('ID,NAME') и snake_case ('created_at') при точном совпадении с `allowed`.
  9. Безопасность и граничные случаи:
     - Ввод спецсимволов/SQL-инъекций ('id\'; DROP TABLE users; --') безопасно отклоняется без падений и отражений.
     - Защита от prototype pollution: '__proto__,constructor,prototype' отклоняются.
     - Безопасная работа с именами методов `Object.prototype` ('toString', 'valueOf'), если они явно указаны в `allowed`.
- **Результаты прогона гейта:**
  - `npm run lint` — **ОК** (0 ошибок).
  - `npm run typecheck` (`tsc --build`) — **ОК** (0 ошибок во всех 15 пакетах monorepo).
  - `npm test` (`vitest run`) — **ОК** (81 test file passed, 1 skipped, 1482 passed, **0 failed**):
    - `apps/api/tests/fields.test.ts` — 38/38 passed.
    - `tests/boundaries.test.ts` — 4/4 passed.
  - `npm run build` (`turbo run build`) — **ОК** (все 15 пакетов собраны успешно, full turbo).
- **Дисциплина ролей:**
  - Тестировщик создал исключительно `apps/api/tests/fields.test.ts` в `tests/**`.
  - Файлы реализации `src/**` не изменялись и не просматривались; тесты написаны строго по требованиям спецификации API-13.
- **Статус:** Всё зелёное (0 фейлов, реальный прогон гейта подтверждён, заглушек нет). Задача перенесена в `agents/pair3/done/`.
