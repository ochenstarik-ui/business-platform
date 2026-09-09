# API-14 — parseBooleanParam: разбор булева query-параметра

> Полоса `pair3` (пакет `apps/api`). Кодер — `src/**`, тестер — `tests/**`, по `agents/pair/PAIR-LOOP.md`.

- **Пакет:** `apps/api`
- **Новый файл:** `apps/api/src/boolean-param.ts`
- **Тесты:** `apps/api/tests/boolean-param.test.ts`

Чистая функция: разобрать булев query-параметр (напр. `?active=true`, `?includeArchived=0`)
в `boolean` с валидацией. Дополняет `pagination.ts`/`date-range.ts`. Подключение — отдельная задача;
`server.ts` и доменные модули не трогать.

## Сигнатура (кодер публикует первым коммитом)
```ts
import { type Result, ValidationError } from '@krona/core';

export interface ParseBooleanParamOptions {
  readonly field?: string;    // имя поля в ошибке, по умолчанию 'param'
  readonly default?: boolean;
}

export function parseBooleanParam(
  raw: string | string[] | undefined,
  opts?: ParseBooleanParamOptions,
): Result<boolean, ValidationError>;
```

## Требования (тестер проверяет их)
1. `undefined`/пустая строка/только пробелы → `ok(default)` если задан `default`, иначе `err(ValidationError { field, reason:'missing' })`.
2. Истина (регистронезависимо, с обрезкой пробелов): `'true'`, `'1'`, `'yes'`, `'on'` → `ok(true)`.
3. Ложь: `'false'`, `'0'`, `'no'`, `'off'` → `ok(false)`.
4. Любое другое значение (`'maybe'`, `'2'`) → `err(... reason:'invalid_boolean')`.
5. Если `raw` — массив (повтор query-параметра), берётся ПЕРВЫЙ элемент; далее правила 1–4.
6. `field` в ошибке берётся из `opts.field` (по умолчанию `'param'`); сырой ввод в ошибку не отражать.
7. Без `throw` — только `Result`.

## Проверка (гейт)
`npm run lint && npm run typecheck && npm test && npm run build` — зелёные.
Если `eslint-plugin-boundaries` заблокирует импорт `@krona/core` — построчный disable как принято.
**Реализуй полностью** (не заглушку): тестер проверяет истинные/ложные наборы и отказы.

## Границы
Только `apps/api/src/boolean-param.ts` + тесты. `server.ts`, `pagination.ts`, `date-range.ts` не трогать.
Ветка `pair3/boolean-param`.

## Отчёт кодера (2026-09-10)
- **Ветка:** `pair3/boolean-param`
- **Что сделано:**
  1. Опубликована поверхность в первом коммите (сигнал тестеру):
     - Сигнатура функции `parseBooleanParam(raw: string | string[] | undefined, opts?: ParseBooleanParamOptions): Result<boolean, ValidationError>` и интерфейс `ParseBooleanParamOptions` в `apps/api/src/boolean-param.ts`.
     - Запушена ветка `pair3/boolean-param` в `origin` (коммит `dca2c4b`).
  2. Полностью реализована функция `parseBooleanParam` (коммит `2b9da70`):
     - Обработка `raw`: при передаче массива берётся ПЕРВЫЙ элемент (`raw[0]`); если массив пуст или `raw` не передан (`undefined`), либо строка пустая/состоит только из пробелов:
       - если задан `opts.default` (`default !== undefined`), возвращается `ok(opts.default)`;
       - иначе возвращается `err(new ValidationError({ field, reason: 'missing' }))`.
     - Проверка истинных значений (регистронезависимо с обрезкой пробелов): `'true'`, `'1'`, `'yes'`, `'on'` -> `ok(true)`.
     - Проверка ложных значений (регистронезависимо с обрезкой пробелов): `'false'`, `'0'`, `'no'`, `'off'` -> `ok(false)`.
     - Любое другое значение (напр. `'maybe'`, `'2'`) возвращает `err(new ValidationError({ field, reason: 'invalid_boolean' }))`.
     - Имя поля ошибки берется из `opts.field` (по умолчанию `'param'`); сырой ввод в ошибку не отражается.
     - Функция чистая, без побочных эффектов, без `throw` (строго `Result<boolean, ValidationError>`).
     - Без зависимостей от часового пояса или локали хоста; без использования number на денежном пути.
     - Все заглушки «не реализовано» полностью устранены, рабочий код написан строго по заданию.
  3. Дисциплина ролей (PAIRED-TESTING): создан и изменён исключительно файл `apps/api/src/boolean-param.ts`. Файлы тестов (`tests/**`) не создавались, не изменялись и не просматривались. Другие файлы исходного кода (`server.ts`, `pagination.ts`, `date-range.ts`) не модифицировались.
  4. Оркестрация двумя моделями: черновик реализации выполнен моделью Flash (high), доработка, проверка инвариантов и аудит краевых случаев выполнены Gemini Pro (high).
  5. Локальные проверки (гейт):
     - `npm run lint` — ОК (0 ошибок).
     - `npm run typecheck` (`tsc --build`) — ОК (0 ошибок).
     - `npm test` (`vitest run`) — ОК (83 test files passed, 1 skipped, 1546 passed, 0 failures).
     - `npm run build` (`turbo run build`) — ОК (все 15 пакетов собраны успешно).
- **Что спорно:**
  - Спорных моментов нет. Реализация полностью покрывает все 7 требований спецификации API-14.
