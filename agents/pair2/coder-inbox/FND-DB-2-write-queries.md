# FND-DB-2 — buildInsertQuery / buildUpdateQuery: запись Entity Engine

> Полоса `pair2` **временно работает в `packages/db`** — пакет остался без хозяина после передачи pair-4
> на другой проект, коллизий нет. Кодер — `src/**`, тестер — `tests/**`, по `agents/pair/PAIR-LOOP.md`.
> Часть фундамента: `docs/FOUNDATION-BUILD-PLAN.md` §2 п.4 и §5 («динамический безопасный SELECT/INSERT/UPDATE»).
> Чтение уже есть (`buildSelectQuery`), не хватает записи.

- **Пакет:** `packages/db`
- **Новый файл:** `packages/db/src/write-query.ts` (обе функции в одном файле — чтобы была одна правка `index.ts`)
- **Тесты:** `packages/db/tests/write-query.test.ts`
- **Экспорт:** дополнить `packages/db/src/index.ts`.

## Что переиспользовать (ничего не дублировать!)
`quoteQualifiedIdentifier` (`./quote-qualified.js`), `quoteIdentifier` (`./quote-identifier.js`),
`buildValuesPlaceholders` (`./values-placeholders.js`), `buildSetClause` (`./set-clause.js`),
`buildWhereEquals` (`./where-equals.js`). Образец стиля — уже принятый `select-query.ts`.
**Эти файлы не менять.**

## ГЛАВНОЕ ТРЕБОВАНИЕ БЕЗОПАСНОСТИ
**Значения в SQL не подставляются никогда** — только нумерованные placeholder'ы (`$1`, `$2`, …).
В строку запроса попадают исключительно закавыченные идентификаторы из белого списка.
Функции возвращают текст запроса и порядок параметров; сами значения остаются у вызывающего.
Отдельный тест: ни одно «опасное» значение (`'; DROP TABLE x; --`) не встречается в полученной строке запроса.

## Сигнатуры (кодер публикует первым коммитом)
```ts
import { type Result, ValidationError } from '@krona/core';

export interface InsertQuerySpec {
  readonly table: string;                       // 'schema.table' или 'table'
  readonly columns: readonly string[];          // куда пишем
  readonly allowedColumns: readonly string[];   // белый список
  readonly returning?: readonly string[];       // что вернуть (тоже из белого списка)
}

export interface UpdateQuerySpec {
  readonly table: string;
  readonly columns: readonly string[];          // что обновляем
  readonly whereEquals: readonly string[];      // по каким полям ищем (непустой!)
  readonly allowedColumns: readonly string[];
  readonly returning?: readonly string[];
}

export interface BuiltQuery {
  readonly sql: string;
  /** порядок параметров: имена колонок в том порядке, в каком вызывающий должен передать значения */
  readonly parameterOrder: readonly string[];
}

export function buildInsertQuery(spec: unknown): Result<BuiltQuery, ValidationError>;
export function buildUpdateQuery(spec: unknown): Result<BuiltQuery, ValidationError>;
```

## Требования (тестер проверяет их)
1. `spec` не объект → `err(field:'spec', reason:'invalid_type')`.
2. `table` прогоняется через `quoteQualifiedIdentifier`; его ошибку вернуть **как есть**.
3. `columns` — непустой массив строк, каждая обязана быть в `allowedColumns`, иначе `err(field:'columns', reason:'field_not_allowed')`.
   Пустой → `empty_columns`. Повтор колонки → `duplicate_column`.
4. `returning`, если задан: непустой, каждая колонка из `allowedColumns`, иначе `field_not_allowed`; повтор → `duplicate_column`.
5. **INSERT:** `INSERT INTO <table> (<кавычки>) VALUES (<placeholders>)` + при `returning` — ` RETURNING <кавычки>`.
   Placeholder'ы строить через `buildValuesPlaceholders`, нумерация с `$1`.
6. **UPDATE:** `UPDATE <table> SET <set-clause> WHERE <where>` + при `returning` — ` RETURNING …`.
   `SET` через `buildSetClause`, `WHERE` через `buildWhereEquals` с **продолжением нумерации** после колонок `SET`
   (если обновляем 2 колонки, первый параметр условия — `$3`). Отдельный тест на сквозную нумерацию.
7. **UPDATE без `whereEquals` запрещён:** пустой или отсутствующий → `err(field:'whereEquals', reason:'empty_where')`.
   Обновление без условия затронуло бы всю таблицу — это недопустимо.
8. `parameterOrder` перечисляет колонки в том же порядке, что и placeholder'ы: для UPDATE сначала колонки `SET`,
   затем колонки условия. Длина `parameterOrder` равна числу placeholder'ов — отдельный тест.
9. Результат заморожен (`Object.freeze`), вход не мутируется. Prototype-safe.
10. Без `throw` — только `Result`. Ошибка — только `{ field, reason }`, без reflected-ввода
    (имя неразрешённой колонки в reason НЕ вставлять).
11. Денежных вычислений здесь нет — значения не обрабатываются вообще. `Number`/`parseFloat`/`toFixed` в файле быть не должно.

## Проверка (гейт)
`npm run lint && npm run typecheck && npm test && npm run build` — зелёные. Реализуй полностью.
Тесты мутационно-чувствительные: сквозная нумерация параметров в UPDATE, запрет UPDATE без условия,
колонка вне белого списка, повторы, `RETURNING`, отсутствие значений в строке запроса.

## Границы
Только `packages/db/src/write-query.ts` (+ экспорт в `index.ts`) и тесты. Ветка `pair2/write-query`.
