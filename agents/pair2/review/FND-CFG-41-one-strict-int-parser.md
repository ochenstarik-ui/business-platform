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

