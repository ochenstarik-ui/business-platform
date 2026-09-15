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

## Отчёт кодера (agy2-codex)

- **Ветка:** `pair2/scoped-upsert`
- **Что сделано:**
  1. **Поверхность (первый коммит `9a437f8`):**
     - В [`../../../packages/db/src/scoped-write.ts`](../../../packages/db/src/scoped-write.ts) объявлен интерфейс `ScopedUpsertSpec` с полями `table`, `columns`, `conflictColumns`, `updateColumns`, `allowedColumns`, `tenantColumn`, `returning?`.
     - Объявлена сигнатура функции `buildScopedUpsertQuery(spec: unknown): Result<ScopedWrite, ValidationError>` с заглушкой `throw new Error('не реализовано')`.
     - Из [`../../../packages/db/src/index.ts`](../../../packages/db/src/index.ts) экспортированы `buildScopedUpsertQuery` и `type ScopedUpsertSpec`.
     - Коммит опубликован в ветку `origin/pair2/scoped-upsert` как сигнал тестировщику.
  2. **Реализация (оркестрация Flash + Gemini Pro, коммит `2c5f005`):**
     - Черновик реализации функции `buildScopedUpsertQuery` подготовлен моделью Flash (high), последующий аудит краевых случаев, инвариантов и чистоты проведён моделью Gemini Pro (high).
     - Построение запроса делегировано функции `buildUpsertQuery` из [`../../../packages/db/src/write-query.ts`](../../../packages/db/src/write-query.ts) без изменения существующих функций и без дублирования логики валидации имён колонок/таблицы.
     - Проверка `spec`: при передаче не-объекта или массива возвращается `err(new ValidationError({ field: 'spec', reason: 'invalid_type' }))`.
     - Валидация `tenantColumn`: обязательна, не-строка/пустая строка/краевые пробелы возвращают `{ field: 'tenantColumn', reason: 'required' }`. Отсутствие в `allowedColumns` возвращает `{ field: 'tenantColumn', reason: 'column_not_allowed' }`.
     - Валидация `columns`: пустой массив или не-массив возвращает `{ field: 'columns', reason: 'empty_columns' }`. Наличие `tenantColumn` в `columns` возвращает `{ field: 'columns', reason: 'tenant_column_duplicated' }`.
     - Валидация `conflictColumns`: не-массив (если передан) возвращает `{ field: 'conflictColumns', reason: 'invalid_type' }`. Пустой массив или отсутствие возвращает `{ field: 'conflictColumns', reason: 'empty_columns' }`. Если `conflictColumns` не содержит `tenantColumn`, возвращается отказ `{ field: 'conflictColumns', reason: 'tenant_column_required' }`.
     - Валидация `updateColumns`: не-массив возвращает `{ field: 'updateColumns', reason: 'invalid_type' }`. Пустой массив `[]` допустим и формирует `ON CONFLICT (...) DO NOTHING`. Если `updateColumns` содержит `tenantColumn`, возвращается отказ `{ field: 'updateColumns', reason: 'tenant_column_immutable' }`.
     - Валидация `returning`: при передаче пустого массива возвращается `{ field: 'returning', reason: 'empty_returning' }`.
     - Порядок параметров и колонок: `parameterOrder = [tenantColumn, ...columns]`, колонка арендатора добавляется первой и строго совпадает с порядком перечисления колонок в SQL `INSERT INTO ...`.
     - Заморозка: результирующий объект `ScopedWrite` и массив `parameterOrder` заморожены через `Object.freeze`.
     - Деньги/числа не затрагиваются, зависимости от таймзоны/локали хоста нет.
  3. **Слияние main и локальный гейт:**
     - Влита свежая ветка `origin/main` (коммит `741ce20`).
     - `npm run lint` — зелёный (0 ошибок).
     - `npm run typecheck` — зелёный (0 ошибок).
     - `npm test` — зелёный (160 passed, 0 failed, 1 skipped).
     - `npm run build` — зелёный (все 15 пакетов собраны).
  4. **Границы ролей:**
     - Работа велась строго в `packages/db/src/**` (`scoped-write.ts`, `index.ts`).
     - Файлы тестов не читались и не редактировались.
- **Спорные моменты:**
  - Отсутствуют. Все требования спецификации FND-DB-19 выполнены.

## Отчёт тестировщика (agy2-test)

- **Ветка:** `pair2/scoped-upsert`
- **Что сделано:**
  1. **Разработка тестов по тексту спецификации:**
     - В [`../../../packages/db/tests/scoped-write.test.ts`](../../../packages/db/tests/scoped-write.test.ts) добавлен полный набор тестов для `buildScopedUpsertQuery` и `ScopedUpsertSpec` строго по тексту задачи FND-DB-19.
     - **Сердце задачи (`conflictColumns` с арендатором):** отдельным блоком тестов закреплён отказ `{ field: 'conflictColumns', reason: 'tenant_column_required' }`, если `conflictColumns` не содержит `tenantColumn`. Проверены позитивные сценарии при нахождении `tenantColumn` в любой позиции списка конфликта.
     - **Порядок колонок и параметров:** закреплено, что колонка арендатора добавляется первой (`parameterOrder = [tenantColumn, ...columns]`) и порядок колонок в SQL `INSERT INTO <table> (...) VALUES (...)` строго совпадает с `parameterOrder`.
     - **Различие `DO NOTHING` и `DO UPDATE`:** проверено, что пустой `updateColumns: []` порождает `ON CONFLICT (...) DO NOTHING`, а непустой `updateColumns` порождает `ON CONFLICT (...) DO UPDATE SET ...`, сохраняя порядок колонок. Проверено, что это два строго разных SQL-запроса.
     - **Неизменяемость арендатора при обновлении:** закреплён отказ `{ field: 'updateColumns', reason: 'tenant_column_immutable' }` при наличии `tenantColumn` в `updateColumns`.
     - **Все отказы из пункта 6 и валидации поимённо:**
       1. `columns: []` -> `{ field: 'columns', reason: 'empty_columns' }`.
       2. `conflictColumns: []` -> `{ field: 'conflictColumns', reason: 'empty_columns' }`.
       3. `returning: []` -> `{ field: 'returning', reason: 'empty_returning' }`.
       4. `tenantColumn` в `columns` -> `{ field: 'columns', reason: 'tenant_column_duplicated' }`.
       5. `tenantColumn` не строка / пустая / с пробелами -> `{ field: 'tenantColumn', reason: 'required' }`.
       6. `tenantColumn` не в `allowedColumns` -> `{ field: 'tenantColumn', reason: 'column_not_allowed' }`.
     - **Возврат RETURNING и схема:** проверена поддержка `RETURNING` (одна и несколько колонок), а также квалифицированных схемой таблиц (`billing.subscriptions`).
     - **Иммутабельность и заморозка:** проверена заморозка возвращаемого объекта `ScopedWrite` и массива `parameterOrder` (`Object.isFrozen`), а также отсутствие мутаций входного объекта спецификации и переданных массивов.
     - **Делегированные проверки `buildUpsertQuery`:** проверены отказы при неизвестных/не разрешённых колонках, дубликатах колонок, пустом имени таблицы и недопустимых символах.
     - **Инвариант гейта:** проверено, что при любых допустимых входных данных колонка арендатора гарантированно присутствует первой в `parameterOrder` и в списке колонок SQL.
  2. **Результаты полного гейта:**
     - `npm run lint`: ✅ 0 ошибок.
     - `npm run typecheck`: ✅ 0 ошибок.
     - `npm test`: ✅ 160 файлов тестов пройдено (1 пропущен), 5719 тестов пройдено (1 пропущен), 0 ошибок.
     - `npm run build`: ✅ все 15 пакетов собраны успешно через turborepo.
  3. **Соблюдение границ ролей (PAIRED-TESTING):**
     - Файлы реализации `packages/db/src/**` не читались и не редактировались.
     - Изменения производились исключительно в `packages/db/tests/scoped-write.test.ts`.
- Задача перенесена в `agents/pair2/done/`.

