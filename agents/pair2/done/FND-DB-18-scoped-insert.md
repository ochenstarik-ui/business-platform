# FND-DB-18 — вставка со scope арендатора

> Полоса `pair2`, пакет `packages/db`. Ветка: `pair2/scoped-insert`.
> Задача изначально выписывалась на pair-4; полоса передана в другой проект,
> и `packages/db` остался без хозяина — берёт pair-2.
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

## Отчёт кодера (agy2-codex)

- **Ветка:** `pair2/scoped-insert`
- **Что сделано:**
  1. **Поверхность (первый коммит):**
     - Объявлен интерфейс `ScopedInsertSpec` в [`packages/db/src/scoped-write.ts`](../../../packages/db/src/scoped-write.ts) с полями `table`, `columns`, `allowedColumns`, `tenantColumn`, `returning?`.
     - Объявлена сигнатура `buildScopedInsertQuery(spec: unknown): Result<ScopedWrite, ValidationError>` с заглушкой.
     - Экспортированы интерфейс `ScopedInsertSpec` и функция `buildScopedInsertQuery` из [`packages/db/src/index.ts`](../../../packages/db/src/index.ts).
     - Коммит опубликован в ветку `pair2/scoped-insert` и отправлен в remote `origin` как сигнал тестировщику.
  2. **Реализация (оркестрация Flash + Gemini Pro):**
     - Черновик реализации функции `buildScopedInsertQuery` подготовлен моделью Flash (high), последующий аудит краевых случаев, инвариантов и чистоты реализации выполнен Gemini Pro (high).
     - Построение SQL делегировано существующей функции `buildInsertQuery` из [`packages/db/src/write-query.ts`](../../../packages/db/src/write-query.ts) без дублирования логики валидации имён и квотирования.
     - Валидация `spec`: при передаче не-объекта или массива возвращается `err(new ValidationError({ field: 'spec', reason: 'invalid_type' }))`.
     - Валидация `tenantColumn`: обязательна, отсутствие, не-строка, пустая строка или краевые пробелы возвращают `{ field: 'tenantColumn', reason: 'required' }`. Отсутствие в `allowedColumns` возвращает `{ field: 'tenantColumn', reason: 'column_not_allowed' }`.
     - Валидация `columns`: пустой массив или не-массив возвращает `{ field: 'columns', reason: 'empty_columns' }`. Наличие `tenantColumn` в `columns` возвращает `{ field: 'columns', reason: 'tenant_column_duplicated' }`.
     - Валидация `returning`: при передаче пустого массива возвращается `{ field: 'returning', reason: 'empty_returning' }`.
     - Порядок параметров и колонок: `parameterOrder = [tenantColumn, ...columns]`, колонка арендатора добавляется первой и строго совпадает с порядком перечисления в SQL-запросе `INSERT INTO ...`.
     - Иммутабельность: результирующий объект `ScopedWrite` и массив `parameterOrder` заморожены через `Object.freeze`.
     - Деньги/числа не затрагиваются, привязки к локали или таймзоне хоста нет.
  3. **Локальный гейт:**
     - `npm run lint` — зелёный (0 ошибок).
     - `npm run typecheck` — зелёный (0 ошибок).
     - `npm test` — зелёный (160 passed, 0 failed, 1 skipped).
     - `npm run build` — зелёный (все 15 пакетов собраны через turbo).
     - Ветка синхронизирована с `origin/main` (fast-forward, актуально).
  4. **Границы ролей:**
     - Изменения вносились строго в `packages/db/src/**` (`scoped-write.ts`, `index.ts`).
     - Файлы тестов не читались и не редактировались.
- **Спорные моменты:**
  - Отсутствуют. Все требования спецификации FND-DB-18 реализованы в точности.

## Отчёт тестировщика (agy2-test)

- **Ветка:** `pair2/scoped-insert`
- **Что сделано:**
  1. **Разработка тестов по тексту спецификации:**
     - В [`../../../packages/db/tests/scoped-write.test.ts`](../../../packages/db/tests/scoped-write.test.ts) добавлен полный набор тестов для `buildScopedInsertQuery` и `ScopedInsertSpec` строго по тексту задачи FND-DB-18.
     - **Порядок колонок и параметров:** закреплено, что колонка арендатора добавляется первой (`parameterOrder = [tenantColumn, ...columns]`) и порядок колонок в SQL `INSERT INTO <table> (...) VALUES (...)` строго совпадает с `parameterOrder`.
     - **Все 5 отказов по паре field/reason дословно:**
       1. `tenantColumn` в `columns` -> `{ field: 'columns', reason: 'tenant_column_duplicated' }`.
       2. `tenantColumn` отсутствует в `allowedColumns` -> `{ field: 'tenantColumn', reason: 'column_not_allowed' }` (включая проверку чувствительности к регистру).
       3. `tenantColumn` не строка, пустая строка или строка с краевыми пробелами -> `{ field: 'tenantColumn', reason: 'required' }`.
       4. Пустой `columns` -> `{ field: 'columns', reason: 'empty_columns' }`.
       5. Пустой массив `returning` -> `{ field: 'returning', reason: 'empty_returning' }`.
     - **Возврат RETURNING:** проверено формирование предложения `RETURNING` при передаче массива и корректная сборка запроса без `RETURNING` при его отсутствии.
     - **Иммутабельность и заморозка:** проверена заморозка возвращаемого объекта `ScopedWrite` и массива `parameterOrder` (`Object.isFrozen`), а также отсутствие мутаций входного объекта спецификации и переданных массивов.
     - **Делегированные проверки `buildInsertQuery`:** проверены отказы при неизвестных колонках, дубликатах колонок, пустом имени таблицы и недопустимых символах.
     - **Инвариант гейта:** проверено, что при любых допустимых входных данных колонка арендатора гарантированно присутствует первой в `parameterOrder` и в списке колонок SQL.
  2. **Результаты полного гейта:**
     - `npm run lint`: ✅ 0 ошибок.
     - `npm run typecheck`: ✅ 0 ошибок.
     - `npm test`: ✅ 160 файлов тестов пройдено (1 пропущен), 5683 теста пройдено (1 пропущен), 0 ошибок.
     - `npm run build`: ✅ все 15 пакетов собраны успешно через turborepo.
  3. **Соблюдение границ ролей (PAIRED-TESTING):**
     - Файлы реализации `packages/db/src/**` не читались и не редактировались.
     - Изменения производились исключительно в `packages/db/tests/scoped-write.test.ts`.
- Задача перенесена в `agents/pair2/done/`.

