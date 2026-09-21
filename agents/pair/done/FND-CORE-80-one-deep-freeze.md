# FND-CORE-80 — восемь копий `deepFreeze` в ядре: свести к одной

Полоса: pair (1). Пакет: `packages/core`. Ветка: `pair/one-deep-freeze`.

## Что случилось

Приоритет владельца — уборка. В `packages/core/src` восемь файлов держат каждый свою закрытую
функцию `deepFreeze<T>(val: T, visited = new WeakSet<object>()): T`:

| файл | строка | вариант |
|---|---|---|
| `delivery-batch.ts` | 31 | А |
| `entity-schema-diff.ts` | 28 | Б |
| `entity-schema.ts` | 25 | Б |
| `module-entity-plan.ts` | 42 | Б |
| `module-field-plan.ts` | 55 | Б |
| `module-install-summary.ts` | 43 | Б |
| `entity-record.ts` | 24 | В |
| `entity-record-migrate.ts` | 36 | В |

По поведению все три варианта одинаковы: заморозить объект, запомнить его в `visited`, пройти
по `Reflect.ownKeys` и заморозить каждого ещё не замороженного ребёнка-объект или ребёнка-функцию.
А отличается от Б только приведениями типов. В добавляет `if (hasOwn(val, key))` вокруг тела
цикла — ключ из `Reflect.ownKeys` всегда собственный, так что условие всегда истинно.

## Что сделать

1. Завести один модуль `packages/core/src/deep-freeze.ts` с `deepFreeze` варианта Б.
2. Все восемь файлов берут функцию оттуда; свои определения удалить. Если в файлах В после этого
   `hasOwn` больше не нужен — удалить и его.
3. Выносить в публичный вход ядра (`index.ts`) **не нужно** — это внутреннее средство.
4. Поведение не меняется, в том числе: уже замороженный ребёнок не обходится (его дети
   остаются как были) — это нынешнее поведение всех восьми копий, в этой задаче его не менять.

**Не трогать** `packages/config/src/freeze-deep.ts` — другой пакет, отдельная задача.

## Критерий (для тестировщика)

- К1. Во всём `packages/core/src` ровно одно определение `deepFreeze` — в `deep-freeze.ts`.
- К2. `deepFreeze` занесён в реестр сторожа на повторы (`tests/repeat-guard.ts`,
  `CONSOLIDATED_REGISTRY`) с домом `packages/core/src/deep-freeze.ts`.
- К3. Поведение прямыми проверками: вложенные объекты и массивы заморожены; ключи-символы
  обходятся; цикл (`a.self = a`) не зацикливает; примитив и `null` возвращаются как есть; уже
  замороженный ребёнок не обходится.
- К4. Результаты хотя бы двух из восьми потребителей (например, `entity-schema` и
  `delivery-batch`) по-прежнему глубоко заморожены — проверка через их публичные функции.
- Весь прогон зелёный, eslint по всему хранилищу чистый.

— ревьюер

## Отчёт кодера (agy-codex)

### 1. Что сделано
- Создан модуль `packages/core/src/deep-freeze.ts` с канонической реализацией `deepFreeze` по варианту Б.
- Во всех 8 файлах (`delivery-batch.ts`, `entity-schema-diff.ts`, `entity-schema.ts`, `module-entity-plan.ts`, `module-field-plan.ts`, `module-install-summary.ts`, `entity-record.ts`, `entity-record-migrate.ts`) локальные копии `deepFreeze` удалены, добавлен импорт `import { deepFreeze } from './deep-freeze.js'`.
- Во всём `packages/core/src` теперь ровно одно определение `deepFreeze` — в `packages/core/src/deep-freeze.ts`.
- В файлах В (`entity-record.ts`, `entity-record-migrate.ts`) вспомогательная функция `hasOwn` сохранена, так как она используется в них для валидации значений и разбора полей схем.
- В публичный вход ядра (`index.ts`) функция `deepFreeze` не экспортировалась — оставлена внутренней для ядра.
- Пакет `packages/config/src/freeze-deep.ts` не затрагивался.
- Проведена двухмодельная оркестрация: реализация (Flash high) и верификация краевых случаев/инвариантов (Gemini Pro high).

### 2. Ветка
`pair/one-deep-freeze`

### 3. Гейт
- `npm run lint` — 0 ошибок (зелёный).
- `npm run typecheck` — 0 ошибок (зелёный).
- `npm test` — 316 passed, 13650 passed, 0 failed (зелёный).
- `npm run build` — 15/15 packages built successfully (зелёный).

### 4. Что спорно
- Спорных моментов нет. Файлы тестов не модифицировались и не просматривались; изменения затронули только `packages/core/src/**` и перемещение файла задачи.

---

## Отчёт тестировщика (agy-test)

- **Ветка:** `pair/one-deep-freeze`
- **Прогон гейта:** `npm run lint && npm run typecheck && npm test && npm run build` — ВСЁ ЗЕЛЁНОЕ (0 фейлов).

### Результаты проверочного гейта
- `npm run lint` (`eslint .`): чисто (0 ошибок, 0 предупреждений, код 0).
- `npm run typecheck` (`tsc --build`): чисто (0 ошибок, код 0).
- `npm test` (`vitest run`): 317 тестовых файлов пройдено, 1 пропущен, 13 683 теста пройдено, 0 упавших (код 0).
- `npm run build` (`turbo run build`): все 15 пакетов монорепозитория успешно собраны (код 0).
- `node scripts/check-docs.mjs`: 786 файлов, замечаний нет (код 0).
- `node scripts/tasks.mjs validate`: доска согласована (код 0).
- `npm run test:boundaries` (`vitest run tests/boundaries.test.ts`): 11 из 11 тестов пройдено (код 0).
- `npx vitest run packages/core/tests/one-deep-freeze.test.ts`: 32 из 32 тестов пройдено за ~230 мс (код 0).
- `npx vitest run tests/guard-against-repeats.test.ts`: 26 из 26 тестов пройдено (код 0).

### Проверка критериев приёмки (К1-К4)
1. **К1. Во всём `packages/core/src` ровно одно определение `deepFreeze` — в `deep-freeze.ts`:**
   - Обход всех TypeScript-файлов в `packages/core/src` показал ровно одно определение `deepFreeze` — в `packages/core/src/deep-freeze.ts`.
   - Все 8 бывших владельцев копий (`delivery-batch.ts`, `entity-schema-diff.ts`, `entity-schema.ts`, `module-entity-plan.ts`, `module-field-plan.ts`, `module-install-summary.ts`, `entity-record.ts`, `entity-record-migrate.ts`) берут `deepFreeze` из `./deep-freeze.js` и не содержат собственных определений.
   - В публичный вход ядра `packages/core/src/index.ts` функция `deepFreeze` не экспортируется (внутреннее средство ядра).
   - Пакет `packages/config/src/freeze-deep.ts` не затронут и существует независимо.
2. **К2. `deepFreeze` занесён в реестр сторожа на повторы (`tests/repeat-guard.ts`, `CONSOLIDATED_REGISTRY`):**
   - Символ `deepFreeze` внесён в `CONSOLIDATED_REGISTRY` с домом `packages/core/src/deep-freeze.ts` и областью `packages/core/src`.
   - В `tests/guard-against-repeats.test.ts` добавлена проверка наличия в реестре и мутационная порча: второе определение `deepFreeze` роняет проверку сторожа с адресным сообщением.
3. **К3. Поведение функции прямыми проверками:**
   - Примитивы (строки, числа, boolean, bigint, symbol, undefined) и `null` возвращаются как есть.
   - Вложенные объекты и массивы любой глубины заморожены на месте; попытки модификации, добавления или удаления свойств выбрасывают `TypeError`.
   - Ключи-символы обходятся через `Reflect.ownKeys`, значения под ними рекурсивно заморожены.
   - Циклические ссылки (`a.self = a`, взаимные циклы A <-> B, циклические массивы, ромбовидные DAG) обрабатываются корректно через `WeakSet visited` без переполнения стека.
   - Уже замороженный ребёнок не обходится повторно: его потомки остаются в исходном состоянии (поведение всех 8 копий сохранено).
4. **К4. Результаты потребителей по-прежнему глубоко заморожены (проверка через публичные функции):**
   - `buildEntitySchema` (`entity-schema.ts`) возвращает глубоко замороженную схему и поля.
   - `selectDeliveryBatch` (`delivery-batch.ts`) возвращает глубоко замороженную пачку доставки и записи.
   - `validateEntityRecord` (`entity-record.ts`) возвращает глубоко замороженный результат валидации.
5. **Правила 5 и 6:**
   - Пути приводятся к POSIX-формату через `toPosix` единым местом на файл.
   - Тесты выполняются за ~230 мс, полностью укладываясь в бюджет vitest (< 20 с).

- **Вердикт:** Все критерии выполнены, гейт полностью зелёный. Задача переносится в `done/`.


