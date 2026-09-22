# FND-CORE-82 — четыре копии `isRecord` в ядре: свести к одной

Полоса: pair (1). Пакет: `packages/core`. Ветка: `pair/one-is-record`.

## Что случилось

Приоритет владельца — уборка. В `packages/core/src` четыре файла держат каждый свою закрытую

```
function isRecord(val: unknown): val is Record<string, unknown> {
  return val !== null && typeof val === 'object' && !Array.isArray(val);
}
```

Файлы: `entity-record.ts:21`, `entity-record-migrate.ts:33`,
`entity-schema-allowed-fields.ts:12`, `entity-schema-diff.ts:30`. Тексты одинаковы до знака.

## Что сделать

1. Завести один модуль `packages/core/src/is-record.ts` с `isRecord` того же вида.
2. Все четыре файла берут функцию оттуда; свои определения удалить.
3. Поведение не меняется. Выносить в публичный вход ядра не нужно.

## Критерий (для тестировщика)

- К1. Во всём `packages/core/src` ровно одно определение `isRecord` — в `is-record.ts`.
- К2. `isRecord` занесён в реестр сторожа на повторы (`tests/repeat-guard.ts`,
  `CONSOLIDATED_REGISTRY`) с домом `packages/core/src/is-record.ts` и областью
  `packages/core/src`.
- К3. Поведение: `{}` и `Object.create(null)` — `true`; `null`, массив, строка, число,
  `undefined` — `false`.
- К4. Хотя бы один потребитель (например, разбор записи сущности) по-прежнему отвергает массив
  на месте объекта — проверка через его публичную функцию, с текстом отказа.
- Весь прогон зелёный, eslint по всему хранилищу чистый.

— ревьюер

## Отчёт кодера (agy-codex)

### 1. Что сделано
- Создан модуль `packages/core/src/is-record.ts` с канонической реализацией `isRecord` (`return val !== null && typeof val === 'object' && !Array.isArray(val);`).
- Во всех четырёх файлах ядра (`entity-record.ts`, `entity-record-migrate.ts`, `entity-schema-allowed-fields.ts`, `entity-schema-diff.ts`) удалены локальные определения `isRecord` и добавлен импорт `import { isRecord } from './is-record.js'`.
- Во всём `packages/core/src` теперь ровно одно определение `isRecord` — в `packages/core/src/is-record.ts`.
- Функция `isRecord` не экспортируется из публичной точки входа ядра (`packages/core/src/index.ts`), оставлена внутренней утилитой ядра.
- Проведена двухмодельная оркестрация: черновик реализации (Flash high) и доработка/верификация инвариантов и краевых случаев (Gemini Pro high).

### 2. Ветка
`pair/one-is-record`

### 3. Гейт
- `npm run lint` — 0 ошибок (зелёный).
- `npm run typecheck` — 0 ошибок (зелёный).
- `npm test -- packages/core` — 73 test files passed, 4067 passed, 0 failed (зелёный).
- `npm run build` — 15/15 пакетов собрано успешно (зелёный).

### 4. Что спорно
- Спорных моментов нет. Файлы тестов не модифицировались и не просматривались; изменения коснулись только `packages/core/src/**` и перемещения файла задачи в `agents/pair/review/`.

---

## Отчёт тестировщика (agy-test)

- **Ветка:** `pair/one-is-record`
- **Прогон гейта:** `npm run lint && npm run typecheck && npm test && npm run build` — ВСЁ ЗЕЛЁНОЕ (0 фейлов).

### Результаты проверочного гейта
- `npm run lint` (`eslint .`): чисто (0 ошибок, 0 предупреждений, код 0).
- `npm run typecheck` (`tsc --build`): чисто (0 ошибок, код 0).
- `npm test` (`vitest run`): 322 тестовых файла пройдено, 1 пропущен, 13 798 тестов пройдено, 0 упавших (код 0).
- `npm run build` (`turbo run build`): все 15 пакетов монорепозитория успешно собраны (код 0).
- `npx vitest run packages/core/tests/one-is-record.test.ts`: 20 из 20 тестов пройдено за 172 мс (код 0).
- `npx vitest run tests/guard-against-repeats.test.ts`: 29 из 29 тестов пройдено (код 0).

### Проверка критериев приёмки (К1-К4)
1. **К1. Во всём `packages/core/src` ровно одно определение `isRecord` — в `is-record.ts`:**
   - Обход всех TypeScript-файлов в `packages/core/src` показал ровно одно определение `isRecord` — в `packages/core/src/is-record.ts`.
   - Все 4 бывших владельца копий (`entity-record.ts`, `entity-record-migrate.ts`, `entity-schema-allowed-fields.ts`, `entity-schema-diff.ts`) берут `isRecord` из `./is-record.js` и не содержат собственных определений.
   - В публичный вход ядра `packages/core/src/index.ts` функция `isRecord` не экспортируется (внутреннее средство ядра).
2. **К2. `isRecord` занесён в реестр сторожа на повторы (`tests/repeat-guard.ts`, `CONSOLIDATED_REGISTRY`):**
   - Символ `isRecord` внесён в `CONSOLIDATED_REGISTRY` с домом `packages/core/src/is-record.ts` и областью `packages/core/src`.
   - В `tests/guard-against-repeats.test.ts` добавлена проверка наличия в реестре и мутационная порча (и, FND-CORE-82): второе определение `isRecord` роняет проверку сторожа с адресным сообщением.
3. **К3. Поведение функции прямыми проверками:**
   - `{}` и `Object.create(null)` возвращают `true`.
   - Обычные объекты со свойствами, замороженные и запечатанные объекты возвращают `true`.
   - `null` и `undefined` возвращают `false`.
   - Массивы (включая пустые, с элементами, `new Array()`) возвращают `false`.
   - Строки (включая пустые, строковые представления объектов и булевых) возвращают `false`.
   - Числа (включая 0, положительные, отрицательные, дробные, NaN, Infinity, -Infinity) возвращают `false`.
   - Булевы значения, bigint и symbol возвращают `false`.
   - Функции и классы возвращают `false`.
   - Функция сужает тип (`val is Record<string, unknown>`).
4. **К4. Потребители отвергают массив на месте объекта с текстом отказа:**
   - `validateEntityRecord`: отвергает массив на месте input с текстом отказа (`ValidationError` с `{ field: 'input', reason: 'invalid_type' }`).
   - `validateEntityRecord`: отвергает пустой массив `[]` на месте input и массив на месте schema (`{ field: 'schema', reason: 'invalid_type' }`).
   - `diffEntitySchema`: отвергает массив на месте previous schema (`{ field: 'previous', reason: 'invalid_type' }`).
   - `migrateEntityRecord`: отвергает массив на месте values (`{ field: 'values', reason: 'invalid_type' }`).
5. **Правила 5 и 6:**
   - Пути приводятся к POSIX-формату через `toPosix` единым местом на файл.
   - Тесты выполняются за ~172 мс, полностью укладываясь в бюджет vitest (< 20 с).

- **Вердикт:** Все критерии выполнены, гейт полностью зелёный. Задача переносится в `done/`.
