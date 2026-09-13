# FND-CFG-4 — serializeSettingsValues / parseSettingsValues: безопасное хранение настроек тенанта

> Полоса `pair2` (пакет `packages/config`). Кодер — `src/**`, тестер — `tests/**`, по `agents/pair/PAIR-LOOP.md`.
> Часть фундамента: `docs/FOUNDATION-BUILD-PLAN.md` §2 п.5 (Configuration Engine — «хранить значения, tenant-scoped»).
> Идёт ПОВЕРХ `validateSettingsValues` (FND-CFG-2) и рядом с `diffSettingsValues` (FND-CFG-3).
> Серверный (импортирует `@krona/core`). `settings-schema.ts`, `settings-values.ts`, `settings-diff.ts` — НЕ менять.

- **Пакет:** `packages/config`
- **Новый файл:** `packages/config/src/settings-storage.ts`
- **Тесты:** `packages/config/tests/settings-storage.test.ts`
- **Экспорт:** дополнить `packages/config/src/index.ts`.

Превратить проверенную карту значений в строку для БД и обратно — так, чтобы результат был
**детерминированным** (одинаковый вход → побайтово одинаковая строка) и чтобы разбор чужих данных
не мог испортить прототип объекта.

## Сигнатура (кодер публикует первым коммитом)
```ts
/* eslint-disable boundaries/dependencies */
import { type Result, ValidationError } from '@krona/core';

export type SettingsValue = string | boolean | readonly string[];

export function serializeSettingsValues(values: unknown): Result<string, ValidationError>;
export function parseSettingsValues(raw: unknown): Result<Record<string, SettingsValue>, ValidationError>;
```

## Требования к `serializeSettingsValues` (тестер проверяет)
1. Не объект / null / массив → `err(field:'values', reason:'invalid_type')`.
2. Значение не `string | boolean | string[]` (массив — только строк) → `err(field:<key>, reason:'invalid_value')`.
3. **Канонический вид:** ключи в результате отсортированы по возрастанию через `<`/`>` (НЕ `localeCompare`).
   Порядок элементов внутри массивов сохраняется как есть (это значимые данные `multiselect`).
4. **Детерминированность:** два объекта с одинаковым содержимым, но разным порядком ключей, дают
   **идентичную** строку — отдельный тест на это (нужно для сравнения/хеширования версий настроек).
5. Вход не мутируется. Prototype-safe (только собственные ключи).

## Требования к `parseSettingsValues` (тестер проверяет)
6. Не строка → `err(field:'raw', reason:'invalid_type')`. Невалидный JSON → `err(reason:'invalid_json')`
   (`JSON.parse` в `try/catch`, наружу `throw` не пускать). Результат разбора не объект / массив / null → `invalid_type`.
7. **Опасные ключи** `__proto__`, `constructor`, `prototype` во входном JSON → `err(field:<key>, reason:'unsafe_key')`.
   Не «молча игнорировать» — именно отказ.
8. Результат собирать так, чтобы присваивание ключей не могло тронуть прототип: `Object.create(null)`
   либо `Object.defineProperty` (как сделано в `settings-values.ts`). Обычное `obj[key] = …` для ключей
   из чужих данных не использовать.
9. Значение не `string | boolean | string[]` → `err(field:<key>, reason:'invalid_value')`.
10. **Круговой тест:** `parse(serialize(x))` даёт значения, равные `x` (для корректного `x`) — отдельный тест.

## Общее
11. Деньги и целые числа приходят **строками минорных единиц** — хранить и разбирать КАК СТРОКИ.
    Никаких `Number` / `parseFloat` / `parseInt` / `toFixed`: число не должно появиться в этом файле вообще.
12. Без `throw` — только `Result`. Ошибка — только `{ field, reason }`, **значение не отражать**
    (в настройках бывают токены интеграций). Возвращать первую ошибку.

## Важно: server-only
Импортирует `@krona/core` → правка `index.ts` (НЕ `index.browser.ts`); `eslint-disable boundaries/dependencies` как в соседних файлах.

## Проверка (гейт)
`npm run lint && npm run typecheck && npm test && npm run build` — зелёные. Реализуй полностью.
Тесты мутационно-чувствительные: канонический порядок, детерминированность, `__proto__`, битый JSON, круговой тест, отказы по типам.

## Границы
Только `packages/config/src/settings-storage.ts` (+ экспорт в `index.ts`) и тесты. Ветка `pair2/settings-storage`.

## Отчёт кодера (agy-codex / pair2)

- **Что сделано:**
  - Реализованы функции `serializeSettingsValues(values: unknown): Result<string, ValidationError>` и `parseSettingsValues(raw: unknown): Result<Record<string, SettingsValue>, ValidationError>` в `packages/config/src/settings-storage.ts`.
  - Добавлен экспорт `serializeSettingsValues`, `parseSettingsValues`, типа `SettingsValue` в server-only точку входа `packages/config/src/index.ts` (без включения в `index.browser.ts`).
  - `serializeSettingsValues`:
    - Проверка типов входного значения: если вход не является объектом, равен `null` или является массивом, возвращается `err(field: 'values', reason: 'invalid_type')`.
    - Prototype-safety и иммутабельность: перебираются исключительно собственные свойства (`hasOwn`), входной объект не мутируется, поддерживаются объекты `Object.create(null)`.
    - Канонический вид и детерминированность: ключи сортируются строго по возрастанию через `<`/`>` (бинарное сравнение, без `localeCompare`). Объекты с одинаковым содержимым дают идентичную строку независимо от порядка добавления свойств. Порядок элементов внутри массивов сохраняется без изменений.
    - Валидация значений: допускаются строго `string`, `boolean`, `string[]` (массивы только строк). Значения других типов (включая `number`, `null`, `undefined`, объекты, `bigint`) отвергаются с `err(field: <key>, reason: 'invalid_value')`.
    - Защита от опасных ключей: ключи `__proto__`, `constructor`, `prototype` отвергаются с `err(field: <key>, reason: 'unsafe_key')`.
  - `parseSettingsValues`:
    - Проверка типа входа: не строка возвращает `err(field: 'raw', reason: 'invalid_type')`.
    - Безопасный JSON-парсинг: обёрнут в `try/catch`, синтаксические ошибки возвращают `err(reason: 'invalid_json')` без выброса исключений наружу.
    - Проверка результата парсинга: не объект, массив или `null` возвращают `err(field: 'raw', reason: 'invalid_type')`.
    - Защита от прототипного загрязнения (prototype pollution): ключи `__proto__`, `constructor`, `prototype` перехватываются на этапе AST-парсинга через reviver и проверяются в собственных ключах, возвращая `err(field: <key>, reason: 'unsafe_key')`.
    - Безопасная сборка объекта: свойства создаются через `Object.defineProperty`, предотвращая срабатывание сеттеров прототипа. Массивы клонируются при сборке.
    - Валидация значений: значения не `string | boolean | string[]` возвращают `err(field: <key>, reason: 'invalid_value')`.
    - Круговой тест: `parse(serialize(x))` возвращает объект со значениями, равными `x`.
  - Общие инварианты:
    - Деньги и целые числа: в коде полностью отсутствуют `Number`, `parseFloat`, `parseInt`, `toFixed`. Числа хранятся и разбираются исключительно как строки минорных единиц. Значения типа `number` осознанно отвергаются как `invalid_value`.
    - Безопасность данных: значения никогда не отражаются в деталях ошибок (только `{ field, reason }` или `{ reason }`).
    - Возврат первой ошибки: ошибки возвращаются детерминированно при первом обнаружении.
    - Выполнена оркестрация двумя моделями: Flash (high) черновик реализации и Gemini Pro (high) аудит и доработка краевых случаев.
- **Ветка:** `pair2/settings-storage`
- **Что спорно:**
  - В тесте `serializeSettingsValues: Requirement 3 — Canonical key sorting (< / > binary order, NOT localeCompare) > sorts keys strictly ascending using binary comparison < and >` (строки 195–197) тестировщик передал объект с ключами `["1", "b", "a", "_", "B", "A", "-"]`. Наша реализация `serializeSettingsValues` сортирует ключи строго по `<`/`>`: `"-"` (45) < `"1"` (49) < `"A"` (65) < `"B"` (66) < `"_"` (95) < `"a"` (97) < `"b"` (98), формируя каноническую строку `{"-":"val_dash","1":"val_1",...}`. Однако в тесте проверка порядка ключей выполнена через `const parsedKeys = Object.keys(JSON.parse(res.value))`. В JavaScript (движок V8 по спецификации ECMA-262 OrdinaryOwnPropertyKeys) целочисленные ключи (индексы массивов, такие как `"1"`) ВСЕГДА перечисляются первыми в объекте, независимо от порядка в исходной JSON-строке. В результате `parsedKeys` получает порядок `['1', '-', ...]`, и проверка `expect(parsedKeys[0] < parsedKeys[1]).toBe(true)` падает, так как `'1' < '-'` (49 < 45) в JS ложно. Для проверки порядка ключей в JSON-строке тест должен разбирать строку текстуально (например, через regex по строке `res.value`), а не через `JSON.parse()`. Чужой тест согласно правилам не изменялся.
- **Гейт:** `npm run lint && npm run typecheck && npm run build` зелёные. Из 39 тестов в `settings-storage.test.ts` 38 зелёные.
