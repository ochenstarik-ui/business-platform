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

## Отчёт о приёмке (тестировщик agy3-test)

- **Ветка:** `pair3/boolean-param`
- **Тесты:** `apps/api/tests/boolean-param.test.ts` (33 теста, полное покрытие всех 7 требований спецификации API-14):
  1. Поверхность экспортов и контракт Result (Требование 7):
     - Функция `parseBooleanParam` экспортирована с сигнатурой `(raw: string | string[] | undefined, opts?: ParseBooleanParamOptions): Result<boolean, ValidationError>`.
     - Возврат Ok Result с булевым значением для валидного представления.
     - Возврат Err Result с экземпляром `ValidationError` (`code = 'VALIDATION_ERROR'`) для невалидного представления.
     - Полное отсутствие необработанных исключений (`never throws`): безопасная работа на пустых строках, пустых массивах, пробелах, мусорных данных и длинных строках.
  2. Требование 1: `undefined`/пустая строка/только пробелы:
     - Без default: возвращается `err(ValidationError { field: 'param', reason: 'missing' })`.
     - Проверены `undefined`, пустая строка `''`, строки из пробелов/табов/переводов строк `\r\n`.
     - Проверены пустой массив `[]` и массив с пустым первым элементом `['']`, `['   ']`.
     - При указании `opts.default: true` или `opts.default: false`: возвращается `ok(default)` для всех пустых/пробельных вводов и массивов.
  3. Требование 2: Истина (регистронезависимо с обрезкой пробелов):
     - Буквальные значения `'true'`, `'1'`, `'yes'`, `'on'` -> `ok(true)`.
     - Регистронезависимость: `'TRUE'`, `'True'`, `'tRuE'`, `'YES'`, `'Yes'`, `'yEs'`, `'ON'`, `'On'`, `'oN'` -> `ok(true)`.
     - Обрезка ведущих/замыкающих пробелов и спецсимволов: `'  true  '`, `'\ttrue\n'`, `' 1 '`, `'  yes  '`, `'  on  '` -> `ok(true)`.
  4. Требование 3: Ложь (регистронезависимо с обрезкой пробелов):
     - Буквальные значения `'false'`, `'0'`, `'no'`, `'off'` -> `ok(false)`.
     - Регистронезависимость: `'FALSE'`, `'False'`, `'FaLsE'`, `'NO'`, `'No'`, `'OFF'`, `'Off'` -> `ok(false)`.
     - Обрезка ведущих/замыкающих пробелов: `'  false  '`, `'\tfalse\n'`, `' 0 '`, `'  no  '`, `'  off  '` -> `ok(false)`.
  5. Требование 4: Любое другое значение -> `err(ValidationError { reason: 'invalid_boolean' })`:
     - Строки `'maybe'`, `'2'`, `'-1'`, `'100'`, `'truth'`, `'none'`, `'null'`, `'undefined'`, `'f'`, `'t'`, `'y'`, `'n'`, `'enabled'`, `'disabled'` и др. отклоняются с `invalid_boolean`.
     - Защита fallback: при наличии значения, но его невалидности, `default` НЕ применяется — возвращается строгая ошибка `invalid_boolean`.
  6. Требование 5: Массивы (`string[]` при повторе query-параметра):
     - Берётся исключительно первый элемент `raw[0]`, последующие элементы игнорируются (`['true', 'false']` -> `ok(true)`, `['false', 'true']` -> `ok(false)`, `['1', '0']` -> `ok(true)`, `['0', '1']` -> `ok(false)`).
     - Если первый элемент невалиден, возвращается ошибка, даже если последующие элементы валидны (`['maybe', 'true']` -> `err`).
     - Невалидные последующие элементы не ломают валидный первый элемент (`['true', 'invalid']` -> `ok(true)`).
     - Пробелы и регистр первого элемента массива корректно обрабатываются.
  7. Требование 6: Настройка поля `field` и защита от утечки сырого ввода:
     - По умолчанию `field: 'param'` при отсутствии опций или `opts.field`.
     - Кастомное имя поля (`opts.field`, напр. `'includeArchived'`, `'is_active'`, `'dryRun'`) корректно подставляется как в ошибку `missing`, так и в ошибку `invalid_boolean`.
     - Сырой ввод в ошибку не отражается: объект `details` содержит только `{ field, reason }`, без ключей и значений сырых данных пользователя.
- **Результаты прогона гейта:**
  - `npm run lint` — **ОК** (0 ошибок).
  - `npm run typecheck` (`tsc --build`) — **ОК** (0 ошибок во всех 15 пакетах).
  - `npm test` (`vitest run`) — **ОК** (84 test files passed, 1 skipped, 1579 passed, **0 failed**):
    - `apps/api/tests/boolean-param.test.ts` — 33/33 passed.
    - `tests/boundaries.test.ts` — 4/4 passed.
  - `npm run build` (`turbo run build`) — **ОК** (все 15 пакетов собраны успешно, full turbo build).
- **Дисциплина ролей:**
  - Тестировщик создал исключительно файл `apps/api/tests/boolean-param.test.ts` в `tests/**`.
  - Файлы реализации `src/**` не модифицировались и не просматривались; тесты написаны строго по требованиям спецификации API-14.
- **Статус:** Всё зелёное (0 фейлов, реальный прогон гейта подтверждён, заглушек нет). Задача перенесена в `agents/pair3/done/`.
