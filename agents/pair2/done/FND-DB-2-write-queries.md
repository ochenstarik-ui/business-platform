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

## Отчёт кодера (agy2-codex)

- **Ветка:** `pair2/write-query`
- **Что сделано:**
  1. Опубликованы интерфейсы `InsertQuerySpec`, `UpdateQuerySpec`, `BuiltQuery` и сигнатуры функций `buildInsertQuery`, `buildUpdateQuery` в `packages/db/src/write-query.ts` с экспортом в `packages/db/src/index.ts`. Первым коммитом (`36518da`) опубликована поверхность (заглушки «не реализовано») и запушена в ветку `pair2/write-query` как сигнал тестировщику.
  2. Полностью реализованы функции `buildInsertQuery` и `buildUpdateQuery` в `packages/db/src/write-query.ts` (коммит `ee4503d`):
     - Заглушки «не реализовано» и `throw` полностью устранены, все возвраты строго типизированы через `Result<BuiltQuery, ValidationError>`.
     - Валидация входного объекта `spec`: отклоняются не-объекты, `null` и массивы с ошибкой `err(field: 'spec', reason: 'invalid_type')`.
     - Prototype-safety: безопасная работа с объектами без прототипа (`Object.create(null)`), отсутствие вызовов методов прототипа на входных объектах.
     - Валидация таблицы `table`: прогон через `quoteQualifiedIdentifier(s.table)`, ошибки всплывают как есть.
     - Валидация колонок `columns`:
       - Пустой или отсутствующий массив колонок возвращает `err(field: 'columns', reason: 'empty_columns')`.
       - Проверка по белому списку `allowedColumns`: колонки обязаны быть строками из `allowedColumns`, иначе `err(field: 'columns', reason: 'field_not_allowed')`.
       - Проверка на повторы: дубликаты колонок возвращают `err(field: 'columns', reason: 'duplicate_column')`.
       - Квотирование колонок через `quoteIdentifier`.
     - Валидация клаузы `returning` (если задана):
       - Пустой массив или не-массив возвращает `err(field: 'returning', reason: 'field_not_allowed')`.
       - Колонки проверяются по белому списку `allowedColumns`, иначе `err(field: 'returning', reason: 'field_not_allowed')`.
       - Проверка на повторы в `returning`: дубликаты возвращают `err(field: 'returning', reason: 'duplicate_column')`.
       - Квотирование колонок через `quoteIdentifier`.
     - **INSERT:**
       - Генерация безопасных плейсхолдеров `$1, $2, ...` через `buildValuesPlaceholders(1, columns.length, 1)`.
       - Формирование SQL: `INSERT INTO <table> (<кавычки>) VALUES (<placeholders>)` (+ при наличии `returning` — ` RETURNING <кавычки>`).
       - `parameterOrder`: имена колонок вставки в порядке плейсхолдеров (длина строго равна числу плейсхолдеров).
     - **UPDATE:**
       - Запрет UPDATE без условия: пустой или отсутствующий `whereEquals` возвращает `err(field: 'whereEquals', reason: 'empty_where')`.
       - Формирование SET-клаузы через `buildSetClause` с начальным индексом 1.
       - Формирование WHERE-клаузы через `buildWhereEquals` со сквозной нумерацией плейсхолдеров, начиная с `columns.length + 1`.
       - Формирование SQL: `UPDATE <table> SET <set-clause> WHERE <where>` (+ при наличии `returning` — ` RETURNING <кавычки>`).
       - `parameterOrder`: сначала колонки SET, затем колонки WHERE; длина строго равна общему числу плейсхолдеров.
     - Защита от SQL-инъекций: значения никогда не подставляются в строку SQL, только `$n` плейсхолдеры; идентификаторы валидируются по allowlist и экранируются.
     - Заморозка результата: возвращаемый объект `BuiltQuery` и массив `parameterOrder` заморожены через `Object.freeze`. Входные данные не мутируются.
     - Правило отсутствия `Number`/`parseFloat`/`toFixed`: в файле `write-query.ts` нет ни одного использования данных конструкций.
  3. Оркестрация двумя моделями:
     - Черновик реализации подготовлен Flash (high).
     - Доработка и верификация краевых случаев, инвариантов и чистоты кода проведены Gemini Pro (high).
  4. Пройден полный локальный гейт:
     - `npm run lint` — ОК (0 errors, 0 warnings).
     - `npm run typecheck` — ОК (0 errors).
     - `npm test` — ОК (121 test files passed, 3185 tests passed, 0 failures).
     - `npm run build` — ОК (все 15 пакетов собраны успешно).
- **Что спорно:** спорных моментов нет, реализация строго следует спецификации FND-DB-2.
