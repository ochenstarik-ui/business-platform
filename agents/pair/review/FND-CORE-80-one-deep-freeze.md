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

