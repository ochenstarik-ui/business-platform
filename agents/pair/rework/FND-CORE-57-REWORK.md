# Непройденные тесты FND-CORE-57: валидация негодных элементов в fields

Ветка: `pair/entity-schema-allowed-fields`
Статус гейта:
- `npm run lint`: ПРОЙДЕН (0 ошибок)
- `npm run typecheck`: ПРОЙДЕН (0 ошибок)
- `npm test`: НЕ ПРОЙДЕН (20 упавших тестов в `packages/core/tests/entity-schema-allowed-fields.test.ts`)
- `npm run build`: ПРОЙДЕН (15 пакетов собрано)

## Список упавших проверок

1. **Тест:** `entitySchemaAllowedFields (FND-CORE-57) > Requirement 1: Untrusted input validation (unknown schema) > Invalid elements within fields array > rejects field element without valid key: null`
   - **Ждал:** `{ field: 'fields', reason: 'invalid_definition' }`
   - **Получил:** `{ field: 'key', reason: 'invalid_key' }`

2. **Тест:** `entitySchemaAllowedFields (FND-CORE-57) > Requirement 1: Untrusted input validation (unknown schema) > Invalid elements within fields array > rejects field element without valid key: undefined`
   - **Ждал:** `{ field: 'fields', reason: 'invalid_definition' }`
   - **Получил:** `{ field: 'key', reason: 'invalid_key' }`

3. **Тест:** `entitySchemaAllowedFields (FND-CORE-57) > Requirement 1: Untrusted input validation (unknown schema) > Invalid elements within fields array > rejects field element without valid key: 123`
   - **Ждал:** `{ field: 'fields', reason: 'invalid_definition' }`
   - **Получил:** `{ field: 'key', reason: 'invalid_key' }`

4. **Тест:** `entitySchemaAllowedFields (FND-CORE-57) > Requirement 1: Untrusted input validation (unknown schema) > Invalid elements within fields array > rejects field element without valid key: "title"`
   - **Ждал:** `{ field: 'fields', reason: 'invalid_definition' }`
   - **Получил:** `{ field: 'key', reason: 'invalid_key' }`

5. **Тест:** `entitySchemaAllowedFields (FND-CORE-57) > Requirement 1: Untrusted input validation (unknown schema) > Invalid elements within fields array > rejects field element without valid key: true`
   - **Ждал:** `{ field: 'fields', reason: 'invalid_definition' }`
   - **Получил:** `{ field: 'key', reason: 'invalid_key' }`

6. **Тест:** `entitySchemaAllowedFields (FND-CORE-57) > Requirement 1: Untrusted input validation (unknown schema) > Invalid elements within fields array > rejects field element without valid key: false`
   - **Ждал:** `{ field: 'fields', reason: 'invalid_definition' }`
   - **Получил:** `{ field: 'key', reason: 'invalid_key' }`

7. **Тест:** `entitySchemaAllowedFields (FND-CORE-57) > Requirement 1: Untrusted input validation (unknown schema) > Invalid elements within fields array > rejects field element without valid key: []`
   - **Ждал:** `{ field: 'fields', reason: 'invalid_definition' }`
   - **Получил:** `{ field: 'key', reason: 'invalid_key' }`

8. **Тест:** `entitySchemaAllowedFields (FND-CORE-57) > Requirement 1: Untrusted input validation (unknown schema) > Invalid elements within fields array > rejects field element without valid key: {}`
   - **Ждал:** `{ field: 'fields', reason: 'invalid_definition' }`
   - **Получил:** `{ field: 'key', reason: 'invalid_key' }`

9. **Тест:** `entitySchemaAllowedFields (FND-CORE-57) > Requirement 1: Untrusted input validation (unknown schema) > Invalid elements within fields array > rejects field element without valid key: {"type":"text"}`
   - **Ждал:** `{ field: 'fields', reason: 'invalid_definition' }`
   - **Получил:** `{ field: 'key', reason: 'invalid_key' }`

10. **Тест:** `entitySchemaAllowedFields (FND-CORE-57) > Requirement 1: Untrusted input validation (unknown schema) > Invalid elements within fields array > rejects field element without valid key: {"label":"Title"}`
    - **Ждал:** `{ field: 'fields', reason: 'invalid_definition' }`
    - **Получил:** `{ field: 'key', reason: 'invalid_key' }`

11. **Тест:** `entitySchemaAllowedFields (FND-CORE-57) > Requirement 1: Untrusted input validation (unknown schema) > Invalid elements within fields array > rejects field element without valid key: {"key":null}`
    - **Ждал:** `{ field: 'fields', reason: 'invalid_definition' }`
    - **Получил:** `{ field: 'key', reason: 'invalid_key' }`

12. **Тест:** `entitySchemaAllowedFields (FND-CORE-57) > Requirement 1: Untrusted input validation (unknown schema) > Invalid elements within fields array > rejects field element without valid key: {}`
    - **Ждал:** `{ field: 'fields', reason: 'invalid_definition' }`
    - **Получил:** `{ field: 'key', reason: 'invalid_key' }`

13. **Тест:** `entitySchemaAllowedFields (FND-CORE-57) > Requirement 1: Untrusted input validation (unknown schema) > Invalid elements within fields array > rejects field element without valid key: {"key":123}`
    - **Ждал:** `{ field: 'fields', reason: 'invalid_definition' }`
    - **Получил:** `{ field: 'key', reason: 'invalid_key' }`

14. **Тест:** `entitySchemaAllowedFields (FND-CORE-57) > Requirement 1: Untrusted input validation (unknown schema) > Invalid elements within fields array > rejects field element without valid key: {"key":true}`
    - **Ждал:** `{ field: 'fields', reason: 'invalid_definition' }`
    - **Получил:** `{ field: 'key', reason: 'invalid_key' }`

15. **Тест:** `entitySchemaAllowedFields (FND-CORE-57) > Requirement 1: Untrusted input validation (unknown schema) > Invalid elements within fields array > rejects field element without valid key: {"key":{}}`
    - **Ждал:** `{ field: 'fields', reason: 'invalid_definition' }`
    - **Получил:** `{ field: 'key', reason: 'invalid_key' }`

16. **Тест:** `entitySchemaAllowedFields (FND-CORE-57) > Requirement 1: Untrusted input validation (unknown schema) > Invalid elements within fields array > rejects field element without valid key: {"key":[]}`
    - **Ждал:** `{ field: 'fields', reason: 'invalid_definition' }`
    - **Получил:** `{ field: 'key', reason: 'invalid_key' }`

17. **Тест:** `entitySchemaAllowedFields (FND-CORE-57) > Requirement 1: Untrusted input validation (unknown schema) > Invalid elements within fields array > rejects field element without valid key: {"key":""}`
    - **Ждал:** `{ field: 'fields', reason: 'invalid_definition' }`
    - **Получил:** `{ field: 'key', reason: 'invalid_key' }`

18. **Тест:** `entitySchemaAllowedFields (FND-CORE-57) > Requirement 1: Untrusted input validation (unknown schema) > Invalid elements within fields array > rejects field element without valid key: {"key":"   "}`
    - **Ждал:** `{ field: 'fields', reason: 'invalid_definition' }`
    - **Получил:** `{ field: 'key', reason: 'invalid_key' }`

19. **Тест:** `entitySchemaAllowedFields (FND-CORE-57) > Requirement 1: Untrusted input validation (unknown schema) > Invalid elements within fields array > rejects field element without valid key: {"key":"\t"}`
    - **Ждал:** `{ field: 'fields', reason: 'invalid_definition' }`
    - **Получил:** `{ field: 'key', reason: 'invalid_key' }`

20. **Тест:** `entitySchemaAllowedFields (FND-CORE-57) > Acceptance Criteria: Mutation resistance proofs > rejects field missing key property (mutation: invalid field element passes)`
    - **Ждал:** `{ field: 'fields', reason: 'invalid_definition' }`
    - **Получил:** `{ field: 'key', reason: 'invalid_key' }`

## Причина расхождения

Пункт 1 задания FND-CORE-57:
> «Вход не доверять. Не EntitySchema, а unknown: негодная форма (не объект, нет entity, fields не массив, элемент без key) даёт ValidationError с полем и причиной, а не бросок.»

Тесты проверяют негодную форму элементов массива `fields` (элементы не являются объектами с описанием поля или не содержат обязательного свойства `key`). По контракту `entity-schema.ts` ядра негодное определение поля возвращает `{ field: 'fields', reason: 'invalid_definition' }` (аналогично `{ field: 'systemFields', reason: 'invalid_definition' }` / `{ field: 'customFields', reason: 'invalid_definition' }`), тогда как текущая реализация возвращает `{ field: 'key', reason: 'invalid_key' }`.

Согласно правилу `agents/PAIRED-TESTING.md` тестировщик не подгоняет ожидания тестов под наблюдаемое поведение реализации. Задача возвращается кодеру в `agents/pair/rework/` для устранения расхождения в `packages/core/src/entity-schema-allowed-fields.ts`.
