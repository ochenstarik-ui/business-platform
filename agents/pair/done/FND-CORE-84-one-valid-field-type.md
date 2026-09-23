# FND-CORE-84 — три копии `isValidFieldType`: свести к одной

Полоса: pair (1). Пакет: `packages/core`. Ветка: `pair/one-valid-field-type`.

## Что случилось

Приоритет владельца — уборка. В `packages/core/src` три файла держат каждый свою проверку вида
поля: `entity-type-registry.ts:18`, `field-validation-rules.ts:18`, `field-value-storage.ts:23`.

Поведение у всех одно: не строка — ложь; иначе собирается поддельное описание поля и зовётся
`validateFieldDefinition`, а ответом служит его успех. Отличаются только подставные значения
(`'dummy'` против `'type_probe'`/`'Probe'`) и объявленный тип ответа (`boolean` против
`type is CoreFieldType`).

## Что сделать

1. Завести один модуль `packages/core/src/valid-field-type.ts` с
   `export function isValidFieldType(type: unknown): type is CoreFieldType` — сужающий вариант
   подходит всем трём местам.
2. Все три файла берут функцию оттуда; свои определения удалить.
3. Поведение не меняется.
4. В публичный вход ядра не выносить.

**Отдельно в отчёт, а не в эту задачу:** способ проверки сомнителен — вид поля проверяется тем,
что из него собирают поддельное описание с выдуманными ключом и названием и смотрят, пройдёт ли
оно проверку целиком. Это значит, что любое новое требование к ключу или названию поля молча
сломает проверку вида. Если увидишь, как сделать честно (например, спросить у самого перечня
видов), напиши это в отчёте — заведу отдельной задачей. Сейчас менять способ не нужно.

## Критерий (для тестировщика)

- К1. Во всём `packages/core/src` ровно одно определение `isValidFieldType` — в
  `valid-field-type.ts`.
- К2. `isValidFieldType` занесён в реестр сторожа на повторы (`tests/repeat-guard.ts`,
  `CONSOLIDATED_REGISTRY`) с домом `packages/core/src/valid-field-type.ts` и областью
  `packages/core/src`.
- К3. Поведение: каждый из настоящих видов поля даёт истину; неизвестная строка, пустая строка,
  не строка (`null`, число, объект) — ложь.
- К4. Все три потребителя ведут себя как прежде: реестр типов сущностей, правила проверки
  значений и хранение значения поля по-прежнему отвергают неизвестный вид — порчу поставить в
  каждый из трёх, а не в один, и в отчёте назвать, какая проверка упала у каждого.
- Весь прогон зелёный, eslint по всему хранилищу чистый.

— ревьюер

## Отчёт кодера (agy-codex)

### 1. Что сделано
- Создан модуль `packages/core/src/valid-field-type.ts`, экспортирующий функцию `isValidFieldType(type: unknown): type is CoreFieldType`.
- В трёх файлах ядра (`packages/core/src/entity-type-registry.ts`, `packages/core/src/field-validation-rules.ts`, `packages/core/src/field-value-storage.ts`) удалены собственные копии `isValidFieldType` и добавлен импорт `import { isValidFieldType } from './valid-field-type.js'`. Неиспользуемые импорты почищены.
- Во всём `packages/core/src` теперь ровно одно определение `isValidFieldType` — в `packages/core/src/valid-field-type.ts`.
- Функция `isValidFieldType` не экспортируется в публичный вход ядра (`packages/core/src/index.ts`), оставаясь внутренним средством пакета `@krona/core`.
- Первым коммитом была опубликована поверхность с заглушкой (`throw new Error('не реализовано')`) и запушена ветка `pair/one-valid-field-type` — сигнал тестировщику.
- Вторым коммитом реализовано рабочее тело функции по условию задачи и подключено во всех трёх потребителях.
- Двухмодельная оркестрация: черновик реализован на Flash (high), затем проведён аудит краевых случаев и инвариантов на Gemini Pro (high).

### 2. Ветка
`pair/one-valid-field-type`

### 3. Гейт
- `npm run lint` — 0 ошибок (зелёный).
- `npm run typecheck` — 0 ошибок (зелёный).
- `npm test` — 329 passed, 1 skipped, 13939 passed, 0 failed (зелёный).
- `npm run build` — 15/15 пакетов собрано успешно (зелёный).

### 4. Что спорно / предложение по способу проверки
- Как и отмечено в задании, текущий способ проверки вида поля через вызов `validateFieldDefinition({ key: 'dummy', type, label: 'dummy' })` хрупок: если когда-нибудь изменятся требования к валидации `FieldDefinition` (например, появятся новые обязательные поля или изменится валидатор ключей), это может непреднамеренно сломать проверку вида.
- **Предложение для отдельной задачи:** вынести перечень `CORE_FIELD_TYPES` (или сделать его экспортируемым из `field-definition.ts` / отдельного модуля) и реализовать `isValidFieldType` напрямую: `typeof type === 'string' && CORE_FIELD_TYPES.has(type)`. Это будет O(1), без создания временных объектов валидации и без неявной связанности с полным описанием поля.

## Отчёт тестировщика (agy-test)

### 1. Прогон гейта на ветке `pair/one-valid-field-type`
- `npm run lint` — 0 ошибок (зелёный).
- `npm run typecheck` — 0 ошибок (зелёный).
- `npm test` — 330 test files passed | 1 skipped (331), 13957 passed | 1 skipped (13958), 0 failed (зелёный).
- `npm run build` — 15/15 пакетов собрано успешно turbo (зелёный).

### 2. Проверка критериев приёмки (К1-К4)
1. **К1. Во всём `packages/core/src` ровно одно определение `isValidFieldType` — в `valid-field-type.ts`:**
   - Обход всех файлов TypeScript в `packages/core/src` через TypeScript AST подтвердил ровно одно определение `isValidFieldType` — в `packages/core/src/valid-field-type.ts`.
   - Все три бывших владельца копий (`entity-type-registry.ts`, `field-validation-rules.ts`, `field-value-storage.ts`) импортируют `isValidFieldType` из `./valid-field-type.js` и не содержат собственных определений.
   - В публичный вход ядра `packages/core/src/index.ts` функция `isValidFieldType` не экспортируется (внутреннее средство ядра).
2. **К2. `isValidFieldType` занесён в реестр сторожа на повторы (`tests/repeat-guard.ts`, `CONSOLIDATED_REGISTRY`):**
   - Символ `isValidFieldType` внесён в `CONSOLIDATED_REGISTRY` с домом `packages/core/src/valid-field-type.ts` и областью `packages/core/src`.
   - В `tests/guard-against-repeats.test.ts` добавлена проверка наличия в реестре и мутационная порча (FND-CORE-84): второе определение `isValidFieldType` роняет проверку сторожа с адресным сообщением об ошибке.
3. **К3. Поведение функции `isValidFieldType`:**
   - Все 7 настоящих видов поля (`text`, `integer`, `boolean`, `date`, `datetime`, `money`, `json`) дают `true`.
   - Неизвестные строки (`float`, `decimal`, `number`, `string`, `bigint`, `array`, `object`, `custom`, `TEXT`, `Integer`, `Boolean`, `MONEY`, `Json`, `unknown_type`) дают `false`.
   - Пустая строка `''` и пробелы дают `false`.
   - Не строки (`null`, `undefined`, числа, booleans, объекты, массивы, функции, символы, bigint) дают `false`.
   - Корректно сужает тип (type guard `type is CoreFieldType`).
4. **К4. Все три потребителя ведут себя как прежде и отвергают неизвестный вид:**
   - Потребитель 1 (`entity-type-registry.ts`): `buildSchemaFromFieldRows` отвергает неизвестный вид в `field_type` с ошибкой `ValidationError` (`{ field: 'field_type', reason: 'invalid_field_type' }`). При порче (пропуск проверки) падают `Corruption 1` в `entity-type-registry.test.ts` и проверка потребителя 1 в `one-valid-field-type.test.ts`.
   - Потребитель 2 (`field-validation-rules.ts`): `applyFieldValidationRules` отвергает неизвестный вид с ошибкой `ValidationError` (`{ field: 'type', reason: 'unknown_type' }`). При порче падает проверка потребителя 2 в `one-valid-field-type.test.ts`.
   - Потребитель 3 (`field-value-storage.ts`): `fieldValueToStorage` и `fieldValueFromStorage` отвергают неизвестный вид с ошибкой `ValidationError` (`{ field: 'type', reason: 'invalid_field_type' }`). При порче падают 4 теста дискриминации сторожа в `field-value-storage.test.ts`.
5. **Правила 5 и 6:**
   - Пути приводятся к POSIX-формату через `toPosix` единым местом на файл.
   - Тесты выполняются за ~144 мс, полностью укладываясь в бюджет vitest (< 20 с).

### 3. Вердикт
Все критерии выполнены, гейт полностью зелёный (0 фейлов). Задача перенесена в `agents/pair/done/`.

