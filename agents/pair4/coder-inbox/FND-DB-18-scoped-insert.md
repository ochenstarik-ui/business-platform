# FND-DB-18 — вставка со scope арендатора

> Полоса `pair4`, пакет `packages/db`. Ветка: `pair4/scoped-insert`.
> Роли как обычно: кодер — только `packages/db/src/**`, тестировщик — только `packages/db/tests/**`.

## Зачем

В пакете есть `buildScopedUpdateQuery` и `buildScopedDeleteQuery`, а вставки со scope нет.
Значит, вставку сегодня собирают обычным `buildInsertQuery`, и колонка арендатора в ней —
такая же рядовая колонка, которую вызывающий обязан не забыть перечислить сам.
Забудет — строка либо не пройдёт политику RLS, либо, если у колонки есть значение
по умолчанию, тихо запишется не тому арендатору. Это ровно тот класс ошибок,
ради которого делались остальные scoped-построители.

## Что сделать

Добавить в `packages/db/src/scoped-write.ts` функцию

```
buildScopedInsertQuery(spec: unknown): Result<ScopedWrite, ValidationError>
```

и экспортировать её вместе с типом `ScopedInsertSpec` из `packages/db/src/index.ts`.
Возвращаемый тип — уже существующий `ScopedWrite`, новый вводить не нужно.

Поля `ScopedInsertSpec`:

- `table: string`
- `columns: readonly string[]` — колонки полезной нагрузки, непустой список;
- `allowedColumns: readonly string[]` — белый список;
- `tenantColumn: string` — **обязательное**;
- `returning?: readonly string[]`.

Правила:

1. Колонку арендатора в запрос добавляет сама функция, а не вызывающий.
   Порядок параметров — **арендатор первым**: `parameterOrder = [tenantColumn, ...columns]`.
   Порядок колонок в самом `INSERT` обязан совпадать с `parameterOrder`.
2. `tenantColumn` в `columns` — отказ `{ field: 'columns', reason: 'tenant_column_duplicated' }`.
   Причина та же, что в `buildScopedUpdateQuery`: два источника одного значения
   всегда рано или поздно разойдутся.
3. `tenantColumn` отсутствует в `allowedColumns` — отказ
   `{ field: 'tenantColumn', reason: 'column_not_allowed' }`.
4. `tenantColumn` не строка, пустая строка или строка с краевыми пробелами — отказ
   `{ field: 'tenantColumn', reason: 'required' }`.
5. Пустой `columns` — отказ `{ field: 'columns', reason: 'empty_columns' }`.
   Пустой массив `returning` — отказ `{ field: 'returning', reason: 'empty_returning' }`.
6. Проверку имён колонок, белого списка и имени таблицы не переписывать:
   собирать запрос через существующий `buildInsertQuery` и возвращать его отказы,
   переименовывая поле там, где имя поля спецификации отличается — так же,
   как это уже сделано в `buildScopedUpdateQuery`.
7. Результат и `parameterOrder` заморожены (`Object.freeze`), как у соседей.

## Границы

Править можно `packages/db/src/scoped-write.ts` и `packages/db/src/index.ts`.
Существующие функции не менять — задача чисто добавляющая, ни одна прежняя проверка
не должна поменять смысл. Если выяснится, что без правки соседней функции не обойтись,
не обходи запрет молча: напиши это в отчёте и останови задачу, я поменяю постановку.

## Тестировщику

Пиши проверки по тексту этой задачи, в `packages/db/tests/scoped-write.test.ts`,
не подглядывая в реализацию и не подгоняя ожидание под факт. Обязательно закрепи:

- порядок параметров с арендатором первым и совпадение его с порядком колонок в SQL;
- каждый из пяти отказов по паре `field`/`reason` дословно;
- что `returning` попадает в запрос и что его отсутствие не ломает сборку;
- заморозку результата.

## Гейт

`npm run lint && npm run typecheck && npm test && npm run build` — все зелёные.
Перед сдачей влить `main`.

Ссылки на файлы в отчёте пиши относительно каталога самого отчёта
(`../../../packages/db/...`) — проверка комплекта документов считает их от него,
и абсолютные от корня репозитория ломают её. Это уже третий случай.
