# DB-5 — buildOrderByClause: генерация ORDER BY с allowlist

> Полоса `pair4` (пакет `packages/db`). Кодер — `src/**`, тестер — `tests/**`, по `agents/pair/PAIR-LOOP.md`.

- **Пакет:** `packages/db`
- **Новый файл:** `packages/db/src/order-by.ts`
- **Тесты:** `packages/db/tests/order-by.test.ts`

Сгенерировать безопасный SQL `ORDER BY` из списка полей сортировки с проверкой по allowlist.
Имена полей квотировать через уже принятый `quoteIdentifier` (импорт из `./quote-identifier.js`) —
не дублировать экранирование. `quote-identifier.ts`, `in-clause.ts` и др. не менять. `index.ts` дополнить экспортом.

## Сигнатура (кодер публикует первым коммитом)
```ts
import { type Result, ValidationError } from '@krona/core';
import { quoteIdentifier } from './quote-identifier.js';

export interface SortSpec {
  readonly field: string;
  readonly direction?: 'ASC' | 'DESC'; // по умолчанию 'ASC'
}

export function buildOrderByClause(
  specs: readonly SortSpec[],
  allowed: readonly string[],
): Result<string, ValidationError>;
```

## Требования (тестер проверяет их)
1. Пустой `specs` → `ok('')` (сортировки нет — вызывающий опускает клаузу).
2. `[{ field:'name' }]` → `ok('ORDER BY "name" ASC')` (направление по умолчанию ASC).
3. `[{ field:'created_at', direction:'DESC' }]` → `ok('ORDER BY "created_at" DESC')`.
4. Несколько: `[{field:'a'},{field:'b',direction:'DESC'}]` → `ok('ORDER BY "a" ASC, "b" DESC')`.
5. `field` не из `allowed` → `err(ValidationError { field:'sort', reason:'field_not_allowed' })`.
6. Каждое поле квотируется через `quoteIdentifier`; при его ошибке вернуть эту ошибку.
7. `direction` задан, но не `'ASC'`/`'DESC'` (регистронезависимо; в выводе — верхний регистр) → `err(... reason:'invalid_direction')`.
8. Пустой `allowed` (длина 0) → `err(... field:'sort', reason:'empty_allowed')`.
9. Инъекция невозможна (квотированные идентификаторы + фиксированные ASC/DESC). Без `throw` — только `Result`. Коды ошибок без reflected-ввода.

## Проверка (гейт)
`npm run lint && npm run typecheck && npm test && npm run build` — зелёные. Реализуй полностью.

## Границы
Только `packages/db/src/order-by.ts` (+ экспорт в `index.ts`) и тесты (только импорт `quoteIdentifier`). Ветка `pair4/order-by`.

## Отчёт кодера (agy4-codex)

- **Ветка:** `pair4/order-by`
- **Что сделано:**
  1. Опубликована и экспортирована поверхность в `packages/db/src/index.ts` и `packages/db/src/order-by.ts`:
     - Типы `SortSpec` и сигнатура функции `buildOrderByClause(specs: readonly SortSpec[], allowed: readonly string[]): Result<string, ValidationError>`.
     - Первым коммитом (`c3f6785`) опубликована поверхность и отправлена в ветку `pair4/order-by` как сигнал тестировщику.
  2. Полная реализация функции `buildOrderByClause` в `packages/db/src/order-by.ts` (коммит `87a43b0`):
     - Все заглушки «не реализовано» и `throw` полностью устранены — все возвраты строго через `Result<string, ValidationError>`.
     - Проверка `allowed`: пустой массив (длина 0), отсутствие или не-массив возвращает `err(new ValidationError({ field: 'sort', reason: 'empty_allowed' }))` до разбора `specs`.
     - Проверка `specs`: пустой массив, отсутствие или не-массив возвращает `ok('')` (клауза опускается).
     - Allowlist-валидация: проверка каждого поля через `Set.has()`, при отсутствии возвращает `err(new ValidationError({ field: 'sort', reason: 'field_not_allowed' }))`.
     - Экранирование идентификаторов: имена полей квотируются через `quoteIdentifier(spec.field)` из `./quote-identifier.js`; ошибки квотирования пробрасываются напрямую (`Result.error`).
     - Валидация направления: по умолчанию используется `'ASC'`. При переданном значении проводится регистронезависимая проверка на соответствие `'ASC'` / `'DESC'` (с выводом в верхнем регистре), невалидные значения возвращают `err(new ValidationError({ field: 'sort', reason: 'invalid_direction' }))`.
     - Формирование SQL-клаузы: проверенные идентификаторы и направления объединяются через пробел и собираются в клаузу вида `ORDER BY "a" ASC, "b" DESC`.
     - Безопасность: инъекция невозможна (квотирование + фиксированные токены ASC/DESC), коды ошибок содержат строго `{ field, reason }` без reflected-ввода.
  3. Дисциплина ролей (PAIRED-TESTING):
     - Работа велась строго в `src/**` пакета `packages/db` (`order-by.ts`, `index.ts`).
     - Файлы тестов (`tests/**`) не создавались, не модифицировались и не просматривались.
     - Отсутствуют вычисления с плавающей точкой (`number`) на денежном пути.
     - Отсутствуют зависимости от часового пояса или локали хоста.
  4. Оркестрация двумя моделями:
     - Черновик реализации подготовлен Flash (high).
     - Доработка краевых случаев, порядка проверок (`empty_allowed` -> `empty_specs` -> `field_not_allowed` -> `quoteIdentifier` -> `invalid_direction`), инвариантов и чистоты выполнена Gemini Pro (high).
  5. Локальная проверка гейта:
     - `npm run lint` — ОК (0 ошибок, 0 предупреждений).
     - `npm run typecheck` (`tsc --build`) — ОК (0 ошибок).
     - `npm test` (`vitest run`) — ОК (92 test files passed, 1 skipped, 1891 tests passed, 0 failures).
     - `npm run build` (`turbo run build`) — ОК (все 15 пакетов собраны успешно).
- **Что спорно:**
  - Спорных моментов нет. Реализация строго следует требованиям спецификации DB-5.
