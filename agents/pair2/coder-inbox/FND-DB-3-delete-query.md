# FND-DB-3 — buildDeleteQuery: завершить CRUD Entity Engine

> Полоса `pair2` временно работает в `packages/db` — пакет без хозяина после передачи pair-4 на другой проект.
> Кодер — `src/**`, тестер — `tests/**`, по `agents/pair/PAIR-LOOP.md`.
> Часть фундамента: `docs/FOUNDATION-BUILD-PLAN.md` §2 п.4. Чтение и запись уже приняты
> (`buildSelectQuery`, `buildInsertQuery`, `buildUpdateQuery`) — не хватает удаления.

- **Пакет:** `packages/db`
- **Новый файл:** `packages/db/src/delete-query.ts`
- **Тесты:** `packages/db/tests/delete-query.test.ts`
- **Экспорт:** дополнить `packages/db/src/index.ts`.

## Что переиспользовать (не дублировать!)
`quoteQualifiedIdentifier` (`./quote-qualified.js`), `quoteIdentifier` (`./quote-identifier.js`),
`buildWhereEquals` (`./where-equals.js`). Образец стиля — принятый `write-query.ts`. Эти файлы НЕ менять.

## ГЛАВНОЕ ТРЕБОВАНИЕ БЕЗОПАСНОСТИ
**DELETE без условия запрещён** — он стёр бы всю таблицу. Пустой или отсутствующий `whereEquals` →
`err(field:'whereEquals', reason:'empty_where')`.
И значения в SQL не подставляются никогда: в строку запроса идут только нумерованные placeholder'ы
и закавыченные идентификаторы из белого списка. Отдельный тест: «опасное» значение
(`'; DROP TABLE x; --`) не встречается в полученной строке.

## Сигнатура (кодер публикует первым коммитом)
```ts
import { type Result, ValidationError } from '@krona/core';

export interface DeleteQuerySpec {
  readonly table: string;                      // 'schema.table' или 'table'
  readonly whereEquals: readonly string[];     // непустой!
  readonly allowedColumns: readonly string[];
  readonly returning?: readonly string[];
}

export interface BuiltDeleteQuery {
  readonly sql: string;
  readonly parameterOrder: readonly string[];
}

export function buildDeleteQuery(spec: unknown): Result<BuiltDeleteQuery, ValidationError>;
```

## Требования (тестер проверяет их)
1. `spec` не объект → `err(field:'spec', reason:'invalid_type')`.
2. `table` прогоняется через `quoteQualifiedIdentifier`; его ошибку вернуть **как есть**.
3. `whereEquals` пуст или отсутствует → `empty_where`. Каждая колонка обязана быть в `allowedColumns`,
   иначе `err(field:'whereEquals', reason:'field_not_allowed')`; повтор колонки → `duplicate_column`.
4. `returning`, если задан: непустой, каждая колонка из `allowedColumns` (иначе `field_not_allowed`),
   повтор → `duplicate_column`.
5. SQL: `DELETE FROM <table> <where>` + при `returning` — ` RETURNING <закавыченные колонки>`.
   Условие строить через `buildWhereEquals`, нумерация с `$1`.
6. `parameterOrder` — колонки условия в порядке placeholder'ов; длина равна их числу (отдельный тест).
7. Результат заморожен (`Object.freeze`), вход не мутируется, prototype-safe.
8. Возвращать **первую** ошибку. Без `throw` — только `Result`. Ошибка — только `{ field, reason }`,
   без reflected-ввода (имя неразрешённой колонки в reason НЕ вставлять).
9. Значения здесь не обрабатываются вообще; `Number`/`parseFloat`/`toFixed` в файле быть не должно.

## Гейт
`npm run lint && npm run typecheck && npm test && npm run build` — зелёные. Реализуй полностью.
Тесты мутационно-чувствительные: запрет DELETE без условия, колонка вне белого списка, повторы,
`RETURNING`, нумерация параметров, отсутствие значений в строке запроса.

## Границы
Только `packages/db/src/delete-query.ts` (+ экспорт в `index.ts`) и тесты. Ветка `pair2/delete-query`.
