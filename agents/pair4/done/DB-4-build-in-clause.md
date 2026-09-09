# DB-4 — buildInClause: список нумерованных плейсхолдеров для SQL IN

> Полоса `pair4` (пакет `packages/db`). Кодер — `src/**`, тестер — `tests/**`, по `agents/pair/PAIR-LOOP.md`.

- **Пакет:** `packages/db`
- **Новый файл:** `packages/db/src/in-clause.ts`
- **Тесты:** `packages/db/tests/in-clause.test.ts`

Сгенерировать безопасный список нумерованных плейсхолдеров PostgreSQL для оператора `IN`,
например `($1, $2, $3)`. Значения передаются параметрами — инъекция невозможна.
`quote-identifier.ts`, `limit-offset.ts`, `quote-qualified.ts` не трогать. `index.ts` дополнить экспортом.

## Сигнатура (кодер публикует первым коммитом)
```ts
import { type Result, ValidationError } from '@krona/core';

export function buildInClause(count: number, startIndex?: number): Result<string, ValidationError>;
```

## Требования (тестер проверяет их)
1. `buildInClause(3)` → `ok('($1, $2, $3)')`.
2. `buildInClause(1)` → `ok('($1)')`.
3. `startIndex` (по умолчанию `1`) сдвигает нумерацию: `buildInClause(3, 5)` → `ok('($5, $6, $7)')`.
4. `count` не положительное целое (`0`, отрицательное, дробное, `NaN`, `Infinity`) → `err(ValidationError { field:'count', reason:'invalid_count' })`.
5. `startIndex` не положительное целое (`< 1`, дробное, `NaN`, `Infinity`) → `err(... field:'startIndex', reason:'invalid_start')`.
6. Переполнение: `startIndex + count - 1 > Number.MAX_SAFE_INTEGER` → `err(... reason:'overflow')`.
7. Это **счётчики** (не деньги) — обычные целочисленные проверки уместны. Плейсхолдеры — только `$N`, инъекция невозможна.
8. Ошибка содержит только `{ field, reason }`. Без `throw` — только `Result`.

## Проверка (гейт)
`npm run lint && npm run typecheck && npm test && npm run build` — зелёные. Реализуй полностью.

## Границы
Только `packages/db/src/in-clause.ts` (+ экспорт в `index.ts`) и тесты. Ветка `pair4/in-clause`.

## Отчёт кодера (agy4-codex)

- **Ветка:** `pair4/in-clause`
- **Что сделано:**
  1. Опубликована и экспортирована поверхность в `packages/db/src/index.ts` и `packages/db/src/in-clause.ts`:
     - Сигнатура функции `buildInClause(count: number, startIndex?: number): Result<string, ValidationError>`.
     - Первым коммитом (`24ceffa`) опубликована поверхность и отправлена в ветку `pair4/in-clause` как сигнал тестировщику.
  2. Полная реализация функции `buildInClause` в `packages/db/src/in-clause.ts` (коммит `fcab806`):
     - Все заглушки «не реализовано» и `throw` полностью устранены — все возвраты строго через `Result<string, ValidationError>`.
     - Валидация `count`: проверка `typeof count !== 'number' || !Number.isInteger(count) || count <= 0` (включая `0`, `-0`, отрицательные числа, дробные, `NaN`, `Infinity`, не-числовой ввод) возвращает `err(new ValidationError({ field: 'count', reason: 'invalid_count' }))`.
     - Валидация `startIndex`: при `startIndex === undefined` используется значение по умолчанию `1`. При переданном значении проверка `typeof start !== 'number' || !Number.isInteger(start) || start < 1` (включая `0`, `-0`, отрицательные числа, дробные, `NaN`, `Infinity`, не-числовой ввод) возвращает `err(new ValidationError({ field: 'startIndex', reason: 'invalid_start' }))`.
     - Защита от переполнения: проверка `BigInt(start) + BigInt(count) - 1n > BigInt(Number.MAX_SAFE_INTEGER)` с использованием `BigInt` предотвращает потерю точности IEEE-754 при сложении больших чисел вблизи `MAX_SAFE_INTEGER` и возвращает `err(new ValidationError({ field: 'startIndex', reason: 'overflow' }))`.
     - Генерация плейсхолдеров: для валидных входных данных формируется массив нумерованных плейсхолдеров `$N` (начиная со `startIndex`) и объединяется через запятую с пробелом внутри круглых скобок, например `($1, $2, $3)` или `($5, $6, $7)`.
     - Безопасность: вся функция обернута в `try/catch` для предотвращения неперехваченных исключений (`RangeError` при экстремальных размерах массивов/строк). Детали ошибок содержат строго `{ field, reason }`.
  3. Дисциплина ролей (PAIRED-TESTING):
     - Работа велась строго в пределах `src/**` пакета `packages/db` (`in-clause.ts`, `index.ts`).
     - Файлы тестов (`tests/**`) не создавались, не модифицировались и не просматривались.
     - Отсутствует `number` на денежном пути (валидировались только целочисленные счётчики).
     - Отсутствуют зависимости от часового пояса или локали хоста.
  4. Оркестрация двумя моделями:
     - Черновик реализации подготовлен Flash (high).
     - Доработка краевых случаев (защита от потери точности при переполнении через `BigInt`, предвыделение массива, обработка граничных значений) проведена Gemini Pro (high).
  5. Локальная проверка гейта:
     - `npm run lint` — ОК (0 ошибок, 0 предупреждений).
     - `npm run typecheck` (`tsc --build`) — ОК (0 ошибок).
     - `npm test` (`vitest run`) — ОК (91 test files passed, 1 skipped, 1858 tests passed, 0 failures; включая 40 тестов `in-clause.test.ts`).
     - `npm run build` (`turbo run build`) — ОК (все 15 пакетов собраны успешно).
- **Что спорно:**
  - Спорных моментов нет. Реализация строго следует требованиям спецификации DB-4.
