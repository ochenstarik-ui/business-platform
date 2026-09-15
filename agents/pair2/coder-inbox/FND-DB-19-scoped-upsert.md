# FND-DB-19 — вставка-или-обновление со scope арендатора

> Полоса `pair2`, пакет `packages/db`. Ветка: `pair2/scoped-upsert`.
> Кодер — только `packages/db/src/**`, тестировщик — только `packages/db/tests/**`.

## Зачем

После FND-DB-18 в семье scoped-построителей есть выборка, счёт, вставка,
обновление и удаление. Нет одного — вставки-или-обновления. Обычный
`buildUpsertQuery` есть, но он про арендатора ничего не знает, и это
самый опасный случай из всех.

Опасность конкретная. `ON CONFLICT` срабатывает по уникальному индексу.
Если цель конфликта не содержит колонку арендатора, а индекс в базе
глобальный — например по `external_id`, — то запрос одного арендатора
найдёт строку другого и **обновит её**. Политика RLS при `UPDATE`
проверяет строку, но полагаться на неё как на единственную защиту нельзя:
построитель не должен порождать запрос, который в принципе может дотянуться
до чужой строки.

## Что сделать

Добавить в `packages/db/src/scoped-write.ts` функцию

```
buildScopedUpsertQuery(spec: unknown): Result<ScopedWrite, ValidationError>
```

и экспортировать её вместе с типом `ScopedUpsertSpec` из `packages/db/src/index.ts`.
Возвращаемый тип — существующий `ScopedWrite`.

Поля `ScopedUpsertSpec`:

- `table: string`
- `columns: readonly string[]` — колонки полезной нагрузки, непустой список;
- `conflictColumns: readonly string[]` — цель конфликта, непустой список;
- `updateColumns: readonly string[]` — что обновлять при конфликте;
  **пустой список означает `DO NOTHING`** и это допустимое намерение, а не ошибка
  (так же устроен уже принятый `buildUpsertQuery`);
- `allowedColumns: readonly string[]`;
- `tenantColumn: string` — **обязательное**;
- `returning?: readonly string[]`.

Правила:

1. Колонку арендатора добавляет сама функция, первой:
   `parameterOrder = [tenantColumn, ...columns]`, и порядок колонок вставки
   совпадает с ним. Как в FND-DB-18.
2. `tenantColumn` в `columns` — отказ
   `{ field: 'columns', reason: 'tenant_column_duplicated' }`.
3. **`conflictColumns` обязаны содержать `tenantColumn`.** Иначе — отказ
   `{ field: 'conflictColumns', reason: 'tenant_column_required' }`.
   Это главное требование задачи, ради него она и заведена: цель конфликта
   с арендатором внутри делает невозможным попадание в чужую строку.
   Дописывать колонку самим сюда нельзя — цель конфликта обязана совпадать
   с реальным уникальным индексом, а его придумывать построитель не вправе.
   Поэтому именно отказ, а не тихое исправление.
4. `updateColumns` содержат `tenantColumn` — отказ
   `{ field: 'updateColumns', reason: 'tenant_column_immutable' }`.
   Колонка арендатора у существующей строки не меняется никогда.
5. `tenantColumn` не строка, пустая или с краевыми пробелами — отказ
   `{ field: 'tenantColumn', reason: 'required' }`;
   отсутствует в `allowedColumns` — отказ
   `{ field: 'tenantColumn', reason: 'column_not_allowed' }`.
6. Пустой `columns` — `{ field: 'columns', reason: 'empty_columns' }`;
   пустой `conflictColumns` — `{ field: 'conflictColumns', reason: 'empty_columns' }`;
   пустой массив `returning` — `{ field: 'returning', reason: 'empty_returning' }`.
7. Запрос собирать через уже принятый `buildUpsertQuery`, его отказы возвращать,
   переименовывая поле там, где имя в спецификации другое. Своих проверок имён
   колонок и таблицы не заводить.
8. Результат и `parameterOrder` заморожены.

## Границы

`packages/db/src/scoped-write.ts` и `packages/db/src/index.ts`.
`buildUpsertQuery` и прочие существующие функции не менять: задача добавляющая,
ни одна прежняя проверка не должна поменять смысл. Если окажется, что без правки
соседа не обойтись — напиши это в отчёте и останови задачу, я поменяю постановку,
а не обходи запрет молча.

## Тестировщику

Проверки по тексту задачи, в `packages/db/tests/`, не подглядывая в реализацию.
Обязательно закрепить:

- отказ, когда `conflictColumns` без колонки арендатора, — отдельной проверкой
  с дословной парой `field`/`reason`; это сердце задачи;
- порядок параметров с арендатором первым и совпадение с порядком колонок в SQL;
- `DO NOTHING` при пустом `updateColumns` и `DO UPDATE` при непустом — что это
  два разных запроса, а не одно и то же;
- отказ на попытку обновить колонку арендатора;
- остальные отказы из пункта 6 поимённо;
- заморозку результата.

## Гейт

`npm run lint && npm run typecheck && npm test && npm run build` — все зелёные.
Перед сдачей влить `main`.

Ссылки на файлы в отчёте — относительно каталога самого отчёта
(`../../../packages/db/...`).
