# DB-2 — buildLimitOffsetClause: генерация SQL-фрагмента LIMIT/OFFSET

> Полоса `pair4` (пакет `packages/db`). Кодер — `src/**`, тестер — `tests/**`, по `agents/pair/PAIR-LOOP.md`.

- **Пакет:** `packages/db`
- **Новый файл:** `packages/db/src/limit-offset.ts`
- **Тесты:** `packages/db/tests/limit-offset.test.ts`

Сгенерировать безопасный SQL-фрагмент `LIMIT n OFFSET m` из **уже валидных** чисел.
Это слой генерации SQL (не парсинг ввода — тем занимается `apps/api/pagination.ts`, его не трогать).
`quote-identifier.ts` не трогать. `index.ts` дополнить экспортом.

## Сигнатура (кодер публикует первым коммитом)
```ts
import { type Result, ValidationError } from '@krona/core';

export interface LimitOffsetOptions {
  readonly maxLimit?: number; // если задан и limit больше — ошибка
}

export function buildLimitOffsetClause(
  limit: number,
  offset: number,
  opts?: LimitOffsetOptions,
): Result<string, ValidationError>;
```

## Требования (тестер проверяет их)
1. Валидные значения (целые ≥ 0): `buildLimitOffsetClause(20, 40)` → `ok('LIMIT 20 OFFSET 40')`.
2. `limit === 0` допустим → `ok('LIMIT 0 OFFSET 0')` (при offset 0).
3. `limit` не целое/отрицательное/`NaN`/`Infinity` → `err(ValidationError { field:'limit', reason:'invalid_limit' })`.
4. `offset` не целое/отрицательное/`NaN`/`Infinity` → `err(... field:'offset', reason:'invalid_offset')`.
5. За пределами `Number.isSafeInteger` → соответствующая ошибка (`invalid_limit`/`invalid_offset`).
6. `opts.maxLimit` задан и `limit > maxLimit` → `err(... field:'limit', reason:'limit_too_large')`.
7. Числа встраиваются как целые напрямую (значения уже провалидированы как конечные целые — инъекция невозможна).
   Это **счётчики**, не деньги — обычные целочисленные проверки уместны.
8. Ошибка содержит только `{ field, reason }`. Без `throw` — только `Result`.

## Проверка (гейт)
`npm run lint && npm run typecheck && npm test && npm run build` — зелёные. Реализуй полностью (не заглушку).

## Границы
Только `packages/db/src/limit-offset.ts` (+ экспорт в `index.ts`) и тесты.
`quote-identifier.ts`, `apps/api/*` не трогать. Ветка `pair4/limit-offset`.

## Отчёт кодера (agy4-codex)

- **Ветка:** `pair4/limit-offset`
- **Что сделано:**
  1. Опубликована и экспортирована поверхность в `packages/db/src/index.ts` и `packages/db/src/limit-offset.ts`:
     - Интерфейс `LimitOffsetOptions` с опциональным `maxLimit?: number`.
     - Функция `buildLimitOffsetClause(limit: number, offset: number, opts?: LimitOffsetOptions): Result<string, ValidationError>`.
     - Первым коммитом (`863362f`) опубликованы сигнатуры поверхности и отправлены в ветку `pair4/limit-offset` как сигнал тестировщику.
  2. Полная реализация функции `buildLimitOffsetClause` в `packages/db/src/limit-offset.ts` (коммит `f4cf8b2`):
     - Все заглушки «не реализовано» и `throw` устранены.
     - Проверка `limit`: не-числовой тип, `NaN`, `Infinity`, не целое число или `limit < 0` возвращает `err(new ValidationError({ field: 'limit', reason: 'invalid_limit' }))`.
     - Проверка `offset`: не-числовой тип, `NaN`, `Infinity`, не целое число или `offset < 0` возвращает `err(new ValidationError({ field: 'offset', reason: 'invalid_offset' }))`.
     - Проверка безопасных целых: значения за пределами `Number.isSafeInteger` возвращают соответствующую ошибку `invalid_limit` / `invalid_offset`.
     - Нормализация `-0`: значение `-0` корректно очищается до положительного `0`.
     - Проверка лимита: при переданном `opts.maxLimit` и `limit > opts.maxLimit` возвращается `err(new ValidationError({ field: 'limit', reason: 'limit_too_large' }))`.
     - Формирование фразы: безопасные валидированные целые встраиваются в результирующий SQL-фрагмент `LIMIT ${cleanLimit} OFFSET ${cleanOffset}` и возвращаются в `ok(...)`.
     - Ошибки возвращаются исключительно через `Result<string, ValidationError>`, без выброса исключений (`throw`), содержат только `{ field, reason }`.
  3. Дисциплина ролей (PAIRED-TESTING):
     - Изменения выполнены строго в пределах `packages/db/src/**` (`limit-offset.ts`, `index.ts`).
     - Файлы тестов (`tests/**`) не создавались, не модифицировались и не просматривались.
     - Отсутствуют `number` на денежном пути (валидировались только счётчики строк SQL).
     - Нет зависимостей от системного часового пояса или локали.
  4. Оркестрация двумя моделями:
     - Черновик реализации выполнен Flash (high).
     - Доработка и верификация краевых случаев (проверки безопасных целых, нормализация `-0`, поведение при `opts.maxLimit`, отсутствие `throw`) проведены Gemini Pro (high).
  5. Локальная верификация гейта:
     - `npm run lint` — ОК (0 ошибок, 0 предупреждений).
     - `npm run typecheck` (`tsc --build`) — ОК (0 ошибок).
     - `npm test` (`vitest run`) — ОК (84 test files passed, 1 skipped, 1574 tests passed, 0 failures; в том числе 28/28 тестов в `limit-offset.test.ts`).
     - `npm run build` (`turbo run build`) — ОК (все 15 пакетов собраны успешно).
- **Что спорно:**
  - Спорных моментов нет. Реализация точно соответствует спецификации DB-2 и архитектурным инвариантам репозитория.

