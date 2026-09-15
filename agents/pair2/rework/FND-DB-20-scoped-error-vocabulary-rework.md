# Разбор доработки (rework): FND-DB-20 — один словарь отказов у построителей со scope

- **Задача:** `FND-DB-20` (`один словарь отказов у построителей со scope`)
- **Полоса:** `pair2`
- **Ветка:** `pair2/scoped-error-vocabulary`
- **Дата проверки:** 2026-09-15
- **Проверяющий:** `agy2-test` (тестировщик пары)

## Результаты гейта

- `npm run lint`: **ПРОЙДЕН** (0 ошибок)
- `npm run typecheck`: **ПРОЙДЕН** (0 ошибок)
- `npm run build`: **ПРОЙДЕН** (все 15 пакетов собраны успешно через turborepo)
- `npm test`: **НЕ ПРОЙДЕН** (7 непройденных тестов в `packages/db/tests/scoped-write.test.ts`)

---

## Непройденные тесты

Все непройденные тесты относятся к двум системным дефектам реализации:

### Группа 1: Бросающий геттер `table` приводит к аварийному завершению (unhandled throw)

Согласно пункту 4 раздела «Тестировщику» в постановке задачи FND-DB-20:
> «4. Есть ещё одна проверка, которая сегодня выполняется вхолостую: объект с бросающим геттером `table` и утверждением «не бросает». Отказ приходит раньше, на `tenantColumn`, и до `table` дело не доходит. Довести её до осмысленной: остальные поля валидны, бросает именно `table`.»

А также общему требованию к библиотеке (Requirement 8 / No throws): построители запросов никогда не должны выбрасывать необработанные исключения на некорректных объектах спецификации, а обязаны возвращать `Result.err(new ValidationError(...))`.

При заполнении остальных полей спецификации валидными значениями обращение к `spec.table` внутри построителей приводит к неперехваченному выбросу ошибки геттера:

#### 1. `packages/db/tests/scoped-write.test.ts > FND-DB-10, FND-DB-18 & FND-DB-19 — Scoped Write Queries > Requirement 8: Immutability, freezing and no throws > does not throw on invalid objects or getters throwing in UPDATE`
- **Чего ждал:** `expect(() => untypedUpdate(throwingUpdateSpec)).not.toThrow()` — функция перехватывает выброс геттера или безопасно валидирует доступ и возвращает `Err(ValidationError)`, не выбрасывая наружу.
- **Что получил:** Неперехваченное исключение `Error: boom`.

#### 2. `packages/db/tests/scoped-write.test.ts > FND-DB-10, FND-DB-18 & FND-DB-19 — Scoped Write Queries > Requirement 8: Immutability, freezing and no throws > does not throw on invalid objects or getters throwing in DELETE`
- **Чего ждал:** `expect(() => untypedDelete(throwingDeleteSpec)).not.toThrow()` — функция возвращает `Err(ValidationError)`, не выбрасывая наружу.
- **Что получил:** Неперехваченное исключение `Error: boom`.

#### 3. `packages/db/tests/scoped-write.test.ts > FND-DB-10, FND-DB-18 & FND-DB-19 — Scoped Write Queries > FND-DB-18 — Scoped Insert Query (buildScopedInsertQuery) > Requirement 7: Freezing, immutability, and error purity > does not throw on invalid objects or throwing getters`
- **Чего ждал:** `expect(() => untypedInsert(throwingSpec)).not.toThrow()`.
- **Что получил:** Неперехваченное исключение `Error: boom`.

#### 4. `packages/db/tests/scoped-write.test.ts > FND-DB-10, FND-DB-18 & FND-DB-19 — Scoped Write Queries > FND-DB-19: buildScopedUpsertQuery > Rule 8: Freezing, immutability and error purity > does not throw on invalid objects or throwing getters`
- **Чего ждал:** `expect(() => untypedUpsert(throwingSpec)).not.toThrow()`.
- **Что получил:** Неперехваченное исключение `Error: boom`.

**Причина и рекомендация:**
В `packages/db/src/scoped-write.ts` доступ к `spec.table` (и вызовы функций валидации таблицы / делегатов) не защищён блоком `try { ... } catch (error) { return err(new ValidationError(...)); }`, либо чтение свойства вызывает геттер до оборачивания. Доступ к полям объекта спецификации и вызовы делегатов должны выполняться с перехватом исключений, возвращая `ValidationError` со `spec` или `table`.

---

### Группа 2: Ошибки недопустимых символов в именах колонок подменяются на ошибку в поле `table`

Согласно Требованию 1 постановки FND-DB-20:
> «1. `field` в отказе — всегда имя поля **их собственной** спецификации:
> `table`, `columns`, `conflictColumns`, `updateColumns`, `setColumns`,
> `whereEquals`, `returning`, `tenantColumn`, `allowedColumns`, `spec`.
> Имя поля делегата наружу не протекает.»

Когда делегаты (`buildInsertQuery`, `buildSetClause`, `buildUpsertQuery` и т.д.) или функции цитирования идентификаторов (`quoteIdentifier`) отклоняют имя колонки (например, из-за нулевого байта или недопустимых символов `invalid_char`), делегат возвращает ошибку с техническим полем `{ field: 'identifier', reason: 'invalid_char' }`.
Функция `mapScopedError` в текущей реализации unconditionally транслирует `field: 'identifier'` в `field: 'table'`, даже если ошибка произошла при валидации колонки из `columns`, `setColumns` или `updateColumns`. В итоге ошибка, допущенная в колонках, наружу выдаётся как ошибка в таблице (`table`).

#### 5. `packages/db/tests/scoped-write.test.ts > FND-DB-10, FND-DB-18 & FND-DB-19 — Scoped Write Queries > Requirement 5: setColumns validation and tenantColumn immutability > rejects UPDATE when setColumns contains invalid characters`
- **Чего ждал:** `assertValidationError(buildScopedUpdateQuery(spec), { field: 'setColumns', reason: 'invalid_char' })` — нарушение находится в `setColumns: ['name\0']`, поэтому собственное поле спецификации должно быть `'setColumns'`.
- **Что получил:** `{ field: 'table', reason: 'invalid_char' }`.

#### 6. `packages/db/tests/scoped-write.test.ts > FND-DB-10, FND-DB-18 & FND-DB-19 — Scoped Write Queries > FND-DB-18 — Scoped Insert Query (buildScopedInsertQuery) > Requirement 6: Delegated validations from buildInsertQuery > rejects invalid characters in column names`
- **Чего ждал:** `assertValidationError(buildScopedInsertQuery(spec), { field: 'columns', reason: 'invalid_char' })` — нарушение находится в `columns: ['name\0']`, поэтому собственное поле спецификации должно быть `'columns'`.
- **Что получил:** `{ field: 'table', reason: 'invalid_char' }`.

#### 7. `packages/db/tests/scoped-write.test.ts > FND-DB-10, FND-DB-18 & FND-DB-19 — Scoped Write Queries > FND-DB-19: buildScopedUpsertQuery > AllowedColumns and duplicate column validations > rejects invalid characters in column names`
- **Чего ждал:** `assertValidationError(buildScopedUpsertQuery(spec), { field: 'columns', reason: 'invalid_char' })` — нарушение находится в `columns: ['name\0']`.
- **Что получил:** `{ field: 'table', reason: 'invalid_char' }`.

**Причина и рекомендация:**
В `mapScopedError` нельзя слепо мапить `field === 'identifier'` в `'table'`. Необходимо определять контекст (например, если ошибка возникла при экранировании имени таблицы — это `'table'`, а если при валидации колонок делегата — это соответствующее поле спецификации операции: `'columns'`, `'setColumns'` и т.д.), либо предварительно валидировать/экранировать таблицу отдельно, чтобы ошибки колонок от делегатов корректно атрибутировались колоночным полям спецификации со scope.
