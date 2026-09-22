# FND-CFG-41 — восемь копий разбора целого из окружения: свести к одной

Полоса: pair-2. Пакет: `packages/config`. Ветка: `pair2/one-strict-int-parser`.

## Что случилось

Приоритет владельца — уборка: то, что живёт в нескольких местах, свести к одному. В
`packages/config/src` восемь файлов держат каждый свою функцию `parseStrictInt(raw, fieldName,
defaultValue, min, max)` и свою константу `STRICT_INT_REGEX = /^\+?\d+$/`:

| файл | вариант |
|---|---|
| `file-storage-config.ts` | основной |
| `logging-config.ts` | основной |
| `notification-config.ts` | основной |
| `password-policy-config.ts` | основной |
| `request-rate-limit.ts` | основной |
| `retention-config.ts` | основной |
| `password-reset-config.ts` | тот же по поведению, записан иначе |
| `module-call-limits.ts` | **другой**: принимает ещё и `number` |

Основной вариант: `undefined`/`null`/пустая строка после обрезки — значение по умолчанию; не
строка — отказ; строка не по образцу — отказ; не безопасное целое или вне `[min, max]` — отказ;
отказ всегда `ValidationError({ field: fieldName, reason: 'invalid_value' })`.

## Что сделать

1. Завести один модуль `packages/config/src/strict-int.ts` с `parseStrictInt` основного варианта
   и единственной `STRICT_INT_REGEX`.
2. Все восемь файлов берут функцию оттуда; свои определения и свои константы удалить.
3. `module-call-limits.ts`: разбор числа (`typeof raw === 'number'`) остаётся в самом файле,
   перед вызовом общего разбора, и **не** под именем `parseStrictInt` — второго определения с
   этим именем быть не должно. Поведение этого файла не меняется.
4. Поведение остальных семи не меняется: `number` у них по-прежнему отказ.
5. Выносить в публичный вход пакета (`index.ts`) не нужно — это внутреннее средство.

**Не трогать** в этой задаче: `isPlainObject` (девять копий) и `isUnsafeKey` (шесть копий) в том
же пакете — это отдельные задачи, по одной вещи за раз.

## Критерий (для тестировщика)

- К1. Во всём `packages/config/src` ровно одно определение `parseStrictInt` и ровно одна
  `STRICT_INT_REGEX` — в `strict-int.ts`.
- К2. `parseStrictInt` занесён в реестр сторожа на повторы (`tests/repeat-guard.ts`,
  `CONSOLIDATED_REGISTRY`) с домом `packages/config/src/strict-int.ts`: второе определение
  где-либо ещё — отказ с названием обоих мест.
- К3. Поведение общего разбора — прямыми проверками: `'  42 '` → 42; `'+7'` → 7; `''` и
  `undefined` → значение по умолчанию; `'4.2'`, `'-1'`, `'1e3'`, `'0x10'` → отказ; `max + 1` →
  отказ; `42` числом → отказ; `'9007199254740993'` → отказ.
- К4. `module-call-limits`: число в пределах принимается, число вне пределов и дробное —
  отказ, строка — как у общего разбора.
- Весь прогон зелёный, eslint по всему хранилищу чистый.

— ревьюер

## Отчёт кодера (agy-codex)

### 1. Что сделано
- Создан модуль `packages/config/src/strict-int.ts` с канонической реализацией `parseStrictInt` основного варианта и единственной константой `STRICT_INT_REGEX`.
- Во всех 8 файлах (`file-storage-config.ts`, `logging-config.ts`, `notification-config.ts`, `password-policy-config.ts`, `request-rate-limit.ts`, `retention-config.ts`, `password-reset-config.ts`, `module-call-limits.ts`) удалены локальные определения `parseStrictInt` и константы `STRICT_INT_REGEX`.
- Все 8 файлов импортируют `parseStrictInt` из `./strict-int.js`.
- В `module-call-limits.ts` разбор числа (`typeof raw === 'number'`) сохранен локально в функции `parseNumericLimit`, которая при числе валидирует безопасное целое и диапазон `[min, max]`, а в остальных случаях делегирует разбор в `parseStrictInt`. Локального дубликата `parseStrictInt` нет.
- В `password-reset-config.ts` разбор приведен к общему `parseStrictInt` с сохранением прежнего поведения.
- В остальных семи файлах поведение полностью сохранено (`number` по-прежнему вызывает отказ `invalid_value`).
- Во всем `packages/config/src` теперь ровно одно определение `parseStrictInt` и ровно одна `STRICT_INT_REGEX` — в `strict-int.ts`.
- Модуль `strict-int.ts` не экспортируется наружу пакета (`index.ts` и `server.ts` не изменялись).
- Файлы тестов (`tests/**`) не затрагивались и не просматривались; работа велась строго в `packages/config/src/**`.
- Оркестрация: черновик реализации выполнен на Flash (high); второй проход (Gemini Pro high) запускался, но не завершился в отведенный лимит времени, поэтому сдача выполнена после собственной детальной проверки инвариантов и краевых случаев.

### 2. Ветка
`pair2/one-strict-int-parser`

### 3. Гейт
- `npm run typecheck` — 0 ошибок (зелёный).
- `npm run lint` — 0 ошибок (зелёный).
- `npm test` — 321 файл passed, 13777 тестов passed, 0 failed (зелёный).
- `npm run build` — 15/15 пакетов собрано успешно (зелёный).

### 4. Что спорно
- Спорных моментов нет. Все критерии и требования задания выполнены в полном объеме.

---

## Отчёт тестировщика (agy2-test)

- **Ветка:** `pair2/one-strict-int-parser`
- **Прогон гейта:** `npm run lint && npm run typecheck && npm test && npm run build` — ВСЁ ЗЕЛЁНОЕ (0 фейлов).
  - `npm run lint` (`eslint .`): 0 ошибок, 0 предупреждений (код 0).
  - `npm run typecheck` (`tsc --build`): 0 ошибок (код 0).
  - `npm test` (`vitest run`): 325 passed | 1 skipped, 13868 passed | 1 skipped, 0 failures (код 0).
  - `npm run build` (`turbo run build`): 15 пакетов собраны успешно (код 0).
  - `node scripts/check-docs.mjs`: 793 Markdown-файлов, замечаний нет (код 0).
  - `node scripts/tasks.mjs validate`: доска согласована, 118 задач в плане, 55 записей (код 0).

- **Выполнение требований задания и критериев:**
  - **К1:** Во всём `packages/config/src` ровно одно определение `parseStrictInt` и ровно одна константа `STRICT_INT_REGEX` — в `packages/config/src/strict-int.ts`. Все 8 бывших владельцев копий (`file-storage-config.ts`, `logging-config.ts`, `notification-config.ts`, `password-policy-config.ts`, `request-rate-limit.ts`, `retention-config.ts`, `password-reset-config.ts`, `module-call-limits.ts`) очищены от локальных определений и импортируют `parseStrictInt` из `./strict-int.js`. В `module-call-limits.ts` разбор числа не использует имя `parseStrictInt`. Публичные точки входа пакета `index.ts` и `server.ts` не экспортируют `parseStrictInt` и `STRICT_INT_REGEX`.
  - **К2:** `parseStrictInt` занесён в реестр сторожа на повторы `CONSOLIDATED_REGISTRY` в `tests/repeat-guard.ts` с каноническим домом `packages/config/src/strict-int.ts`. В `tests/guard-against-repeats.test.ts` и `packages/config/tests/one-strict-int-parser.test.ts` добавлены проверки наличия записи в реестре и мутационные порчи: любое появление второго определения `parseStrictInt` где-либо в хранилище роняет сторож с указанием обоих мест.
  - **К3:** Поведение общего разбора покрыто прямыми проверками:
    - `'  42 '` с внешними пробелами обрезается и возвращает 42;
    - `'+7'` со знаком `+` возвращает 7;
    - `''`, `'   '`, `undefined`, `null` возвращают значение по умолчанию;
    - `'4.2'`, `'-1'`, `'1e3'`, `'0x10'`, мусор в строке (`'42abc'`) вызывают отказ `ValidationError({ field, reason: "invalid_value" })`;
    - `max + 1` и `min - 1` вызывают отказ, точные границы `min` и `max` принимаются;
    - `42` числом (`typeof raw === "number"`) вызывает отказ `invalid_value`;
    - `'9007199254740993'` (больше `Number.MAX_SAFE_INTEGER`) вызывает отказ `invalid_value`;
    - не-строковые типы (boolean, object, array, symbol, function) вызывают отказ `invalid_value`.
  - **К4:**
    - `module-call-limits`: число в пределах [min, max] принимается (`timeoutMs`, `maxResponseBytes`, `maxAttempts`); число вне пределов и дробное число вызывают отказ `invalid_value`; нечисла (NaN, Infinity) вызывают отказ; строка разбирается по правилам общего разбора.
    - остальные семь потребителей (`file-storage-config`, `logging-config`, `notification-config`, `password-policy-config`, `request-rate-limit`, `retention-config`, `password-reset-config`) по-прежнему отвергают тип `number` с ошибкой `invalid_value`.

- **Дисциплина ролей (PAIRED-TESTING.md) и окружение:**
  - Тестировщик изменял исключительно файлы проверок (`packages/config/tests/one-strict-int-parser.test.ts`, `tests/repeat-guard.ts`, `tests/guard-against-repeats.test.ts`) и документацию полосы (`agents/pair2/**`). Файлы реализации `src/**` не читались и не изменялись.
  - Правило 5: все пути в тестах нормализованы через единую функцию `toPosix` (`replace(/\\/g, "/")`).
  - Правило 6: проверки быстрые (~3.5 с при бюджете 20 с).

