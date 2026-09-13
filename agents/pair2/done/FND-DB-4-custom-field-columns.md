# FND-DB-4 — buildCustomFieldColumns: мост между кастом-полями и построителями запросов

> Полоса `pair2` временно работает в `packages/db` (пакет без хозяина после передачи pair-4).
> Кодер — `src/**`, тестер — `tests/**`, по `agents/pair/PAIR-LOOP.md`.
> Часть фундамента: `docs/FOUNDATION-BUILD-PLAN.md` §2 п.4 (Entity Engine рантайм).
> `select-query.ts`, `write-query.ts`, `delete-query.ts`, `quote-identifier.ts` — НЕ менять, только импортировать.

- **Пакет:** `packages/db`
- **Новый файл:** `packages/db/src/custom-field-columns.ts`
- **Тесты:** `packages/db/tests/custom-field-columns.test.ts`
- **Экспорт:** дополнить `packages/db/src/index.ts`.

Построители запросов (`buildSelectQuery`, `buildInsertQuery`, `buildUpdateQuery`, `buildDeleteQuery`) уже
приняты и требуют на вход **белый список колонок**. Кастом-поля Entity Engine приходят как ключи полей.
Нужен мост: из набора ключей получить безопасные имена колонок и готовый белый список.

## Модель хранения
Кастом-поле с ключом `contract_number` живёт в колонке **`cf_contract_number`**. Префикс `cf_` отделяет
пользовательские поля от системных, чтобы кастом-поле никогда не могло затенить `id`, `tenant_id` и прочие.

## Сигнатура (кодер публикует первым коммитом)
```ts
import { type Result, ValidationError } from '@krona/core';

export interface CustomFieldColumns {
  /** соответствие ключ поля -> имя колонки, по возрастанию ключа */
  readonly mapping: readonly { readonly key: string; readonly column: string }[];
  /** готовый белый список для build*Query: системные + кастом-колонки */
  readonly allowedColumns: readonly string[];
}

export function buildCustomFieldColumns(
  systemColumns: unknown,
  fieldKeys: unknown,
): Result<CustomFieldColumns, ValidationError>;
```

## Требования (тестер проверяет их)
1. `systemColumns` или `fieldKeys` не массив → `err(field:<имя>, reason:'invalid_type')`.
   Пустой `fieldKeys` допустим — тогда `mapping: []`, а `allowedColumns` равен системным.
2. Ключ поля: `^[a-z][a-z0-9_]{0,59}$` (до 59 — с префиксом `cf_` уложимся в 63 символа имени колонки
   PostgreSQL), иначе `err(field:'fieldKeys', reason:'invalid_key')`.
3. Имя колонки = `'cf_' + key`. Каждое прогнать через `quoteIdentifier` — его ошибку вернуть **как есть**.
   В `mapping.column` класть **незакавыченное** имя (кавычки навешивают построители запросов),
   но факт успешной проверки через `quoteIdentifier` обязателен.
4. Элемент `systemColumns` не строка или не проходит `quoteIdentifier` → ошибку вернуть как есть.
5. **Столкновение имён:** если среди `systemColumns` уже есть колонка с именем `cf_<key>` →
   `err(field:'fieldKeys', reason:'column_conflict')`. Повтор ключа в `fieldKeys` → `duplicate_key`.
   Повтор в `systemColumns` → `err(field:'systemColumns', reason:'duplicate_column')`.
6. `allowedColumns` = системные (в исходном порядке) + кастом-колонки (по возрастанию ключа).
   Сравнение через `<`/`>`, **НЕ `localeCompare`**. Тест на воспроизводимость.
7. Результат заморожен (включая вложенные объекты и массивы), входы не мутируются, prototype-safe.
8. Возвращать **первую** ошибку. Без `throw` — только `Result`. Ошибка — только `{ field, reason }`,
   без reflected-ввода (имя ключа в reason не вставлять).
9. Денег здесь нет; `Number`/`parseFloat`/`toFixed` в файле быть не должно.

## Сквозная проверка (обязательный тест)
Тестер импортирует `buildSelectQuery` из `./select-query.js` и убеждается, что результат годится напрямую:
выборка по `allowedColumns` с кастом-колонкой строится успешно, а попытка выбрать колонку,
которой нет в `allowedColumns`, отвергается построителем.

## Гейт
`npm run lint && npm run typecheck && npm test && npm run build` — зелёные. Реализуй полностью.
Тесты: конфликт `cf_`-имени с системной колонкой, повторы, слишком длинный ключ, ключ с заглавной,
пустой набор, сквозной тест с `buildSelectQuery`.

## Границы
Только `packages/db/src/custom-field-columns.ts` (+ экспорт в `index.ts`) и тесты. Ветка `pair2/custom-field-columns`.

## Отчёт кодера (agy2-codex)

- **Ветка:** `pair2/custom-field-columns`
- **Что сделано:**
  1. Опубликованы интерфейс `CustomFieldColumns` и сигнатура функции `buildCustomFieldColumns` в `packages/db/src/custom-field-columns.ts` с экспортом в `packages/db/src/index.ts`. Первым коммитом (`5f5c4dc`) опубликована поверхность (заглушка «не реализовано») и запушена в ветку `pair2/custom-field-columns` как сигнал тестировщику.
  2. Полностью реализована функция `buildCustomFieldColumns` в `packages/db/src/custom-field-columns.ts`:
     - Заглушки «не реализовано» и `throw` полностью устранены, все возвраты строго типизированы через `Result<CustomFieldColumns, ValidationError>`.
     - Валидация входных данных: `systemColumns` и `fieldKeys` проверяются на массив, при нарушении возвращается `err(field: <имя>, reason: 'invalid_type')`.
     - Валидация системных колонок:
       - Каждый элемент прогоняется через `quoteIdentifier(col as string)`, ошибки возвращаются как есть (включая `invalid_type`, `empty`, `invalid_char`, `too_long`).
       - Проверка на дубликаты системных колонок: при повторе возвращается `err(field: 'systemColumns', reason: 'duplicate_column')`.
     - Валидация ключей кастом-полей `fieldKeys`:
       - Проверка типа и формата ключа регулярным выражением `/^[a-z][a-z0-9_]{0,59}$/`, при несовпадении — `err(field: 'fieldKeys', reason: 'invalid_key')`.
       - Проверка на повторы ключей в `fieldKeys`: при дубликате — `err(field: 'fieldKeys', reason: 'duplicate_key')`.
       - Формирование имени колонки `cf_<key>` и проверка через `quoteIdentifier(colName)` с пробросом ошибок как есть.
       - Проверка конфликтов с системными колонками: если колонка `cf_<key>` уже есть среди системных колонок — `err(field: 'fieldKeys', reason: 'column_conflict')`.
     - Формирование `mapping`:
       - Кастом-ключи отсортированы строго через операторы `<` и `>` (без `localeCompare` для детерминизма).
       - Объекты `{ key, column: 'cf_' + key }` содержат незакавыченные имена колонок и заморожены через `Object.freeze`.
       - Массив `mapping` заморожен через `Object.freeze`.
     - Формирование `allowedColumns`:
       - Системные колонки сохраняют исходный порядок.
       - Кастом-колонки добавляются следом в порядке возрастания ключа.
       - Итоговый массив заморожен через `Object.freeze`.
     - Заморозка результата: возвращаемый объект `{ mapping, allowedColumns }` заморожен через `Object.freeze`. Входы не мутируются. Prototype-safe.
     - Ошибки возвращаются в порядке первой встреченной, без reflected-ввода в `reason`.
     - В файле полностью отсутствуют `Number`, `parseFloat`, `toFixed`.
  3. Оркестрация двумя моделями:
     - Черновик реализации подготовлен Flash (high).
     - Доработка краевых случаев, инвариантов и чистоты кода проведена Gemini Pro (high).
  4. Пройден полный локальный гейт:
     - `npm run lint` — ОК (0 errors, 0 warnings).
     - `npm run typecheck` — ОК (0 errors).
     - `npm test` — ОК (128 test files passed, 3556 passed, 0 failures, включая 37 тестов тестировщика в `packages/db/tests/custom-field-columns.test.ts`).
     - `npm run build` — ОК (все 15 пакетов собраны успешно).
- **Что спорно:** Спорных моментов нет, реализация строго соответствует спецификации FND-DB-4.

