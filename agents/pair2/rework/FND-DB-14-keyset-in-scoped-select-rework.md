# Разбор доработки (rework): FND-DB-14 — постраничность по ключу в `buildScopedSelectQuery`

- **Задача:** `FND-DB-14` (`постраничность по ключу в buildScopedSelectQuery`)
- **Полоса:** `pair2`
- **Ветка:** `pair2/keyset-in-scoped-select`
- **Дата проверки:** 2026-09-14
- **Проверяющий:** `agy2-test` (тестировщик пары)

---

## 1. Статус гейта

- `npm run lint`: **ПРОЙДЕН** (0 ошибок, 0 предупреждений)
- `npm run typecheck`: **ПРОЙДЕН** (0 ошибок)
- `npm run build`: **ПРОЙДЕН** (все 15 пакетов собраны успешно)
- `npm test`: **НЕ ПРОЙДЕН** (1 failed | 154 passed | 1 skipped, 5181 passed / 9 failed)

---

## 2. Результаты по основной задаче (`scoped-select.ts`)

Все 175 тестов в `packages/db/tests/scoped-select.test.ts` (включая весь новый блок проверок курсорной постраничности по спецификации FND-DB-14) **зелёные**:
- Выдача без курсора полностью сохранена (проверена полным сравнением SQL-строк через `toBe`).
- Одиночный курсор с `ASC` (`>`) и `DESC` (`<`).
- Курсор по 2 и 3 колонкам со строгим лексикографическим сравнением кортежей (`("c1", "c2") > ($p1, $p2)`).
- Смешанные направления сортировки в составном ключе отвергаются с `{ field: 'orderBy', reason: 'mixed_order_directions' }`.
- Взаимное исключение `after` и `offset`: отказ с `{ field: 'after', reason: 'conflicts_with_offset' }`.
- `after` без `orderBy` или с пустым `orderBy: []`: отказ с `{ field: 'orderBy', reason: 'required' }`.
- Разрыв равенства: при неуникальном последнем ключе отказ с `{ field: 'orderBy', reason: 'last_key_not_unique' }`; объявление уникальности через `uniqueKey`, `uniqueColumn`, `isLastKeyUnique: true` и `uniqueColumns` принимается.
- Колонка курсора вне `allowedColumns`: отказ с `{ field: 'after', reason: 'column_not_allowed' }`.
- Сквозная непрерывная нумерация параметров при сочетании `whereEquals` + курсор + `limit`, полное совпадение с `parameterOrder`.
- Иммутабельность и заморозка результатов через `Object.freeze`.

---

## 3. Непройденные тесты по разделу «Заодно» (`count-query.test.ts`)

В соответствии с разделом «Заодно» задания FND-DB-14:
> «В `packages/db/tests` вспомогательные функции проверки отказов принимают массивы ожидаемых `field`/`reason`. Это отмечено пост-мерж аудитом как замечание. Убрать послабление и в уже написанных тестах пакета, включая свежий `count-query.test.ts` (там это `field: ['tenantColumn', 'column']`).
> Если после ужесточения какой-то тест покраснел — **не подгоняй ожидание под факт**. Остановись и опиши в отчёте: значит, код возвращает не то, что мы думали, и это находка, а не помеха.»

Функция `assertValidationError` была ужесточена (принимает точные одиночные строки `field` и `reason`, сравнивает строго через `expect(field).toBe(...)`).
Тесты `tenantColumn` на принадлежность к `allowedColumns` (строки 407, 420) успешно прошли с точным ожиданием `{ field: 'tenantColumn', reason: 'column_not_allowed' }`.
Однако выявились 9 падений из-за реальных расхождений реализации `packages/db/src/count-query.ts` с требованиями спецификации `FND-DB-6`:

### Группа 1: Валидация `allowedColumns` (4 теста)

Спецификация FND-DB-6 (требование 3):
> «3. `allowedColumns` не массив или пустой → `{field:'allowedColumns', reason:'invalid_type'}`. Пустой список разрешённых колонок означает, что фильтровать не по чему, и молча возвращать счёт по всей таблице в этом случае нельзя.»

1. **`returns error when allowedColumns is empty array`** (`packages/db/tests/count-query.test.ts:1122`)
   - **Чего ждал:** `{ field: 'allowedColumns', reason: 'invalid_type' }`
   - **Что получил:** `{ field: 'tenantColumn', reason: 'column_not_allowed' }`
2. **`returns {field:"allowedColumns", reason:"invalid_type"} when allowedColumns is missing or undefined`** (`packages/db/tests/count-query.test.ts:1135`)
   - **Чего ждал:** `{ field: 'allowedColumns', reason: 'invalid_type' }`
   - **Что получил:** `{ field: 'tenantColumn', reason: 'column_not_allowed' }`
3. **`returns {field:"allowedColumns", reason:"invalid_type"} when allowedColumns is null`** (`packages/db/tests/count-query.test.ts:1147`)
   - **Чего ждал:** `{ field: 'allowedColumns', reason: 'invalid_type' }`
   - **Что получил:** `{ field: 'tenantColumn', reason: 'column_not_allowed' }`
4. **`returns error when allowedColumns is not an array`** (`packages/db/tests/count-query.test.ts:1160`)
   - **Чего ждал:** `{ field: 'allowedColumns', reason: 'invalid_type' }`
   - **Что получил:** `{ field: 'tenantColumn', reason: 'column_not_allowed' }`

**Причина:** в `packages/db/src/count-query.ts` проверка `!s.allowedColumns.includes(s.tenantColumn)` выполняется раньше, чем проверка корректности структуры `allowedColumns` (массив и не пустой). При невалидном `allowedColumns` функция возвращает ошибку по `tenantColumn` вместо `allowedColumns`.

---

### Группа 2: Валидация `whereEquals` (5 тестов)

Спецификация FND-DB-6 (требование 4):
> «4. Каждая колонка из `whereEquals` обязана входить в `allowedColumns`, иначе `{field:'whereEquals', reason:'column_not_allowed'}`. Дубль → `duplicate_column`. Это то самое место, где расхождение с выборкой превращается в утечку.»

5. **`returns column_not_allowed error when whereEquals column is not in allowedColumns`** (`packages/db/tests/count-query.test.ts:1181`)
   - **Чего ждал:** `{ field: 'whereEquals', reason: 'column_not_allowed' }`
   - **Что получил:** `{ field: 'where', reason: 'column_not_allowed' }`
6. **`returns column_not_allowed when one of multiple whereEquals columns is not allowed`** (`packages/db/tests/count-query.test.ts:1195`)
   - **Чего ждал:** `{ field: 'whereEquals', reason: 'column_not_allowed' }`
   - **Что получил:** `{ field: 'where', reason: 'column_not_allowed' }`
7. **`is case-sensitive when checking whereEquals against allowedColumns`** (`packages/db/tests/count-query.test.ts:1209`)
   - **Чего ждал:** `{ field: 'whereEquals', reason: 'column_not_allowed' }`
   - **Что получил:** `{ field: 'where', reason: 'column_not_allowed' }`
8. **`returns duplicate_column error when whereEquals contains duplicate column`** (`packages/db/tests/count-query.test.ts:1223`)
   - **Чего ждал:** `{ field: 'whereEquals', reason: 'duplicate_column' }`
   - **Что получил:** `{ field: 'where', reason: 'duplicate_column' }`
9. **`returns duplicate_column error when duplicate appears among three columns`** (`packages/db/tests/count-query.test.ts:1237`)
   - **Чего ждал:** `{ field: 'whereEquals', reason: 'duplicate_column' }`
   - **Что получил:** `{ field: 'where', reason: 'duplicate_column' }`

**Причина:** в `packages/db/src/count-query.ts` делегирование построения `whereEquals` вспомогательной функции `buildWhereEquals` возвращает внутреннее имя поля `{ field: 'where', ... }` вместо имени поля спецификации `{ field: 'whereEquals', ... }`. В тестах это ранее маскировалось списком `field: ['whereEquals', 'where']`.

---

## 4. Что требуется сделать кодеру

В `packages/db/src/count-query.ts`:
1. Проверять `allowedColumns` (что это массив и `s.allowedColumns.length > 0`) до проверки `s.allowedColumns.includes(s.tenantColumn)` — при невалидном `allowedColumns` возвращать `{ field: 'allowedColumns', reason: 'invalid_type' }`.
2. При ошибках валидации `whereEquals` возвращать имя поля `{ field: 'whereEquals', reason: ... }` (маппировать ошибку из `buildWhereEquals` или валидировать входной массив `whereEquals` перед вызовом `buildWhereEquals`).
