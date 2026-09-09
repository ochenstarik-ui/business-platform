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
