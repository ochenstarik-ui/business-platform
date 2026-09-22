# FND-CORE-81 — пять копий `isValidDate` в ядре: свести к одной

Полоса: pair (1). Пакет: `packages/core`. Ветка: `pair/one-is-valid-date`.

## Что случилось

Приоритет владельца — уборка. В `packages/core/src` пять файлов держат каждый свою закрытую
`isValidDate(value: unknown): value is Date`:

| файл | строка | вариант |
|---|---|---|
| `login-email-change.ts` | 27 | А |
| `organization-invite.ts` | 33 | А |
| `password-history.ts` | 26 | А |
| `session-revocation.ts` | 37 | А |
| `ownership-transfer.ts` | 43 | Б |

А: `value instanceof Date && !Number.isNaN(value.getTime())`.

Б: вместо `instanceof Date` принимает и объект, у которого
`Object.prototype.toString.call(value) === '[object Date]'`. Этот признак подделывается через
`Symbol.toStringTag`: объект `{ [Symbol.toStringTag]: 'Date' }` проходит первую половину, а на
`getTime()` падает с `TypeError` вместо отказа.

## Что сделать

1. Завести один модуль `packages/core/src/valid-date.ts` с `isValidDate` варианта **А**.
2. Все пять файлов берут функцию оттуда; свои определения удалить.
3. В `ownership-transfer.ts` поведение меняется намеренно: поддельная «дата» теперь отвергается
   обычным отказом этого модуля, а не исключением `TypeError`. Отметить в отчёте.
4. Выносить в публичный вход ядра не нужно.

## Критерий (для тестировщика)

- К1. Во всём `packages/core/src` ровно одно определение `isValidDate` — в `valid-date.ts`.
- К2. `isValidDate` занесён в реестр сторожа на повторы (`tests/repeat-guard.ts`,
  `CONSOLIDATED_REGISTRY`) с домом `packages/core/src/valid-date.ts` и областью
  `packages/core/src`.
- К3. Поведение: настоящая дата — `true`; `new Date('x')` — `false`; строка, число, `null` —
  `false`; `{ [Symbol.toStringTag]: 'Date', getTime: () => 0 }` — `false`.
- К4. Через публичную функцию `ownership-transfer`: поддельная дата с `Symbol.toStringTag` без
  `getTime` даёт отказ модуля, а не брошенное `TypeError`. На main проверка должна быть красной.
- Весь прогон зелёный, eslint по всему хранилищу чистый.

— ревьюер

## Отчёт кодера (agy-codex)

### 1. Что сделано
- Создан модуль `packages/core/src/valid-date.ts` с канонической реализацией `isValidDate` по варианту А (`value instanceof Date && !Number.isNaN(value.getTime())`).
- Во всех 5 файлах ядра (`login-email-change.ts`, `organization-invite.ts`, `password-history.ts`, `session-revocation.ts`, `ownership-transfer.ts`) удалены локальные определения `isValidDate` и добавлен импорт `import { isValidDate } from './valid-date.js'`.
- Во всём `packages/core/src` теперь ровно одно определение `isValidDate` — в `packages/core/src/valid-date.ts`.
- В `ownership-transfer.ts` поддельная «дата» (объект с `Symbol.toStringTag: 'Date'` без валидного `Date`) теперь отвергается штатным отказом модуля (`ValidationError: { field: 'now', reason: 'invalid_type' }`), а не аварийным исключением `TypeError`.
- Функция `isValidDate` намеренно не экспортируется из публичной точки входа ядра (`packages/core/src/index.ts`), оставлена внутренней утилитой ядра.
- Проведена двухмодельная оркестрация: черновик реализации (Flash high) и доработка/верификация инвариантов и краевых случаев (Gemini Pro high).

### 2. Ветка
`pair/one-is-valid-date`

### 3. Гейт
- `npm run lint` — 0 ошибок (зелёный).
- `npm run typecheck` — 0 ошибок (зелёный).
- `npm test -- packages/core` — 72 passed, 4048 passed, 0 failed (зелёный).
- `npm run build` — 15/15 пакетов собрано успешно (зелёный).

### 4. Что спорно
- Спорных моментов нет. Файлы тестов не модифицировались и не просматривались; изменения коснулись только `packages/core/src/**` и перемещения файла задачи в `agents/pair/review/`.

---

## Отчёт тестировщика (agy-test)

- **Ветка:** `pair/one-is-valid-date`
- **Прогон гейта:** `npm run lint && npm run typecheck && npm test && npm run build` — ВСЁ ЗЕЛЁНОЕ (0 фейлов).

### Результаты проверочного гейта
- `npm run lint` (`eslint .`): чисто (0 ошибок, 0 предупреждений, код 0).
- `npm run typecheck` (`tsc --build`): чисто (0 ошибок, код 0).
- `npm test` (`vitest run`): 319 тестовых файлов пройдено, 1 пропущен, 13 733 теста пройдено, 0 упавших (код 0).
- `npm run build` (`turbo run build`): все 15 пакетов монорепозитория успешно собраны (код 0).
- `npx vitest run packages/core/tests/one-is-valid-date.test.ts`: 19 из 19 тестов пройдено за 213 мс (код 0).
- `npx vitest run tests/guard-against-repeats.test.ts`: 27 из 27 тестов пройдено (код 0).

### Проверка критериев приёмки (К1-К4)
1. **К1. Во всём `packages/core/src` ровно одно определение `isValidDate` — в `valid-date.ts`:**
   - Обход всех TypeScript-файлов в `packages/core/src` показал ровно одно определение `isValidDate` — в `packages/core/src/valid-date.ts`.
   - Все 5 бывших владельцев копий (`login-email-change.ts`, `organization-invite.ts`, `password-history.ts`, `session-revocation.ts`, `ownership-transfer.ts`) берут `isValidDate` из `./valid-date.js` и не содержат собственных определений.
   - В публичный вход ядра `packages/core/src/index.ts` функция `isValidDate` не экспортируется (внутреннее средство ядра).
2. **К2. `isValidDate` занесён в реестр сторожа на повторы (`tests/repeat-guard.ts`, `CONSOLIDATED_REGISTRY`):**
   - Символ `isValidDate` внесён в `CONSOLIDATED_REGISTRY` с домом `packages/core/src/valid-date.ts` и областью `packages/core/src`.
   - В `tests/guard-against-repeats.test.ts` добавлена проверка наличия в реестре и мутационная порча (ж, FND-CORE-81): второе определение `isValidDate` роняет проверку сторожа с адресным сообщением.
3. **К3. Поведение функции прямыми проверками:**
   - Настоящие даты (`new Date()`, ISO-строки, timestamp 0, timestamp миллисекунд) возвращают `true`.
   - `new Date('x')`, `new Date(NaN)` и пустые даты возвращают `false`.
   - Примитивы (строки, числа, null, undefined, boolean, bigint, symbol) возвращают `false`.
   - Обычные объекты, массивы и функции возвращают `false`.
   - Поддельные объекты с `Symbol.toStringTag: 'Date'` (как с `getTime`, так и без `getTime`) возвращают `false`.
   - Функция сужает тип (`value is Date`).
4. **К4. Через публичную функцию `ownership-transfer`:**
   - Поддельная дата с `Symbol.toStringTag` без `getTime` не бросает `TypeError`, а возвращает штатный отказ модуля (`ValidationError` с `{ field: 'now', reason: 'invalid_type' }` или `{ field: 'transfer', reason: 'invalid_type' }`).
   - Проверено для `requestOwnershipTransfer`, `resolveOwnershipTransferState` и `applyOwnershipTransfer`.
5. **Правила 5 и 6:**
   - Пути приводятся к POSIX-формату через `toPosix` единым местом на файл.
   - Тесты выполняются за ~213 мс, полностью укладываясь в бюджет vitest (< 20 с).

- **Вердикт:** Все критерии выполнены, гейт полностью зелёный. Задача переносится в `done/`.
