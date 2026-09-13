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
