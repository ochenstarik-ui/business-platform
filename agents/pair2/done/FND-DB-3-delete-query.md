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

## Отчёт кодера (agy2-codex)

- **Ветка:** `pair2/delete-query`
- **Что сделано:**
  1. Опубликованы интерфейсы `DeleteQuerySpec`, `BuiltDeleteQuery` и сигнатура функции `buildDeleteQuery` в `packages/db/src/delete-query.ts` с экспортом в `packages/db/src/index.ts`. Первым коммитом (`58a1cfa`) опубликована поверхность (заглушка «не реализовано») и запушена в ветку `pair2/delete-query` как сигнал тестировщику.
  2. Полностью реализована функция `buildDeleteQuery` в `packages/db/src/delete-query.ts`:
     - Заглушки «не реализовано» и `throw` полностью устранены, все возвраты строго типизированы через `Result<BuiltDeleteQuery, ValidationError>`.
     - Валидация входного объекта `spec`: отклоняются не-объекты, `null` и массивы с ошибкой `err(field: 'spec', reason: 'invalid_type')`.
     - Prototype-safety: безопасная работа с объектами без прототипа (`Object.create(null)`), отсутствие вызовов методов прототипа на входных объектах.
     - Валидация таблицы `table`: прогон через `quoteQualifiedIdentifier(s.table as string)`, ошибки всплывают как есть.
     - Разбор `allowedColumns` через `parseAllowedSet(s.allowedColumns)`.
     - Валидация `whereEquals`:
       - Запрет DELETE без условия: пустой или отсутствующий `whereEquals` возвращает `err(field: 'whereEquals', reason: 'empty_where')`.
       - Проверка по белому списку `allowedColumns`: каждая колонка обязана быть строкой из `allowedColumns`, иначе `err(field: 'whereEquals', reason: 'field_not_allowed')`.
       - Проверка на повторы колонок: дубликаты возвращают `err(field: 'whereEquals', reason: 'duplicate_column')`.
     - Валидация `returning` (если задан):
       - Пустой массив или не-массив возвращает `err(field: 'returning', reason: 'field_not_allowed')`.
       - Колонки проверяются по белому списку `allowedColumns`, иначе `err(field: 'returning', reason: 'field_not_allowed')`.
       - Проверка на повторы в `returning`: дубликаты возвращают `err(field: 'returning', reason: 'duplicate_column')`.
       - Квотирование колонок через `quoteIdentifier`.
     - Построение WHERE-клаузы: вызов `buildWhereEquals` с нумерацией с `$1`.
     - Построение SQL: `DELETE FROM <table> <where>` (+ при наличии `returning` — ` RETURNING <закавыченные колонки>`).
     - Защита от SQL-инъекций: значения никогда не подставляются в строку SQL, только `$n` плейсхолдеры; идентификаторы валидируются по allowlist и экранируются. Опасные значения не попадают в строку запроса.
     - `parameterOrder`: имена колонок условия в порядке плейсхолдеров, заморожен через `Object.freeze`.
     - Заморозка результата: объект `BuiltDeleteQuery` заморожен через `Object.freeze`. Входные данные не мутируются.
     - Строгое соблюдение порядка ошибок: возврат первой ошибки, отсутствие reflected-ввода в reason.
     - Правило отсутствия `Number`/`parseFloat`/`toFixed`: в файле `delete-query.ts` нет ни одного использования данных конструкций.
  3. Оркестрация двумя моделями:
     - Черновик реализации подготовлен Flash (high).
     - Доработка и верификация краевых случаев, порядка валидации, инвариантов и чистоты кода проведены Gemini Pro (high).
  4. Пройден полный локальный гейт:
     - `npm run lint` — ОК (0 errors, 0 warnings).
     - `npm run typecheck` — ОК (0 errors).
     - `npm test` — ОК (124 test files passed, 3324 tests passed, 0 failures, включая 41 новый тест от тестировщика).
     - `npm run build` — ОК (все 15 пакетов собраны успешно).
- **Что спорно:** спорных моментов нет, реализация строго следует спецификации FND-DB-3.
