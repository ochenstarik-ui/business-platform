# FND-CFG-6 — createSettingsEngine: собрать Configuration Engine из готовых функций

> Полоса `pair2` (пакет `packages/config`). Кодер — `src/**`, тестер — `tests/**`, по `agents/pair/PAIR-LOOP.md`.
> Часть фундамента: `docs/FOUNDATION-BUILD-PLAN.md` §2 п.5. Это **сборка**, а не новый примитив:
> пять функций уже приняты в main, надо дать host'у один объект вместо пяти вызовов вразнобой.
> Серверный (импортирует `@krona/core`).

- **Пакет:** `packages/config`
- **Новый файл:** `packages/config/src/settings-engine.ts`
- **Тесты:** `packages/config/tests/settings-engine.test.ts`
- **Экспорт:** дополнить `packages/config/src/index.ts`.

## Что переиспользовать (ничего не дублировать!)
`normalizeSettingsSchema` (`./settings-schema.js`), `applySettingsDefaults` (`./settings-defaults.js`),
`validateSettingsValues` (`./settings-values.js`), `diffSettingsValues` (`./settings-diff.js`),
`serializeSettingsValues` / `parseSettingsValues` (`./settings-storage.js`).
**Ни один из этих файлов не менять** — только импортировать.

## Сигнатура (кодер публикует первым коммитом)
```ts
/* eslint-disable boundaries/dependencies */
import { type Result, ValidationError } from '@krona/core';
import { type NormalizedSettingsSchema } from './settings-schema.js';

export type SettingsValue = string | boolean | readonly string[];

export interface SettingsEngine {
  readonly schema: NormalizedSettingsSchema;
  /** стартовые значения для нового тенанта */
  readonly defaults: () => Result<Record<string, SettingsValue>, ValidationError>;
  /** принять значения от тенанта: добрать отсутствующие и провалидировать */
  readonly accept: (incoming: unknown) => Result<Record<string, SettingsValue>, ValidationError>;
  /** что изменилось между двумя наборами (только ключи и вид изменения) */
  readonly changes: (previous: unknown, next: unknown) => Result<unknown, ValidationError>;
  /** строка для БД и обратно */
  readonly store: (values: unknown) => Result<string, ValidationError>;
  readonly load: (raw: unknown) => Result<Record<string, SettingsValue>, ValidationError>;
}

export function createSettingsEngine(rawSchema: unknown): Result<SettingsEngine, ValidationError>;
```

## Что делает (порядок важен)
1. `rawSchema` прогнать через `normalizeSettingsSchema`. Ошибку вернуть **как есть**, не переоборачивая.
   Схема нормализуется **один раз** при создании — отдельный тест: мутация исходного `rawSchema`
   после создания движка на поведение методов не влияет.
2. `defaults()` → `applySettingsDefaults(schema, {})`.
3. `accept(incoming)` → сначала `applySettingsDefaults(schema, incoming)` (добрать отсутствующие),
   затем `validateSettingsValues(schema, <результат>)`. Вернуть результат валидации.
   Ошибку любого шага — как есть. Неизвестный ключ во `incoming` → ошибка от `applySettingsDefaults` (`unknown_key`).
4. `changes(previous, next)` → `diffSettingsValues(previous, next)`.
5. `store(values)` → `serializeSettingsValues(values)`; `load(raw)` → `parseSettingsValues(raw)`.
6. Сквозной инвариант (обязательный тест): `load(store(accept(x)))` даёт те же значения, что `accept(x)`.

## Требования
7. Возвращаемый `SettingsEngine` заморожен (`Object.freeze`), `schema` внутри — тот самый нормализованный объект.
8. Без `throw` — только `Result`, включая вызовы методов с мусором. Ошибка — только `{ field, reason }`,
   **значения не отражать** (в настройках бывают токены интеграций).
9. Деньги и целые числа остаются **строками минорных единиц** на всём пути. `Number`/`parseFloat`/`parseInt`/`toFixed`
   в файле быть не должно вообще.
10. Prototype-safe; входы не мутируются.

## Важно: server-only
Импортирует `@krona/core` → правка `index.ts` (НЕ `index.browser.ts`); `eslint-disable boundaries/dependencies` как в соседних файлах.

## Проверка (гейт)
`npm run lint && npm run typecheck && npm test && npm run build` — зелёные. Реализуй полностью.
Тесты: битая схема → ошибка от нормализатора; `defaults()` на схеме без обязательных текстовых полей проходит `accept`;
обязательное текстовое поле без значения → `required`; неизвестный ключ → `unknown_key`; круговой тест store/load;
`changes` не содержит значений, только ключи.

## Границы
Только `packages/config/src/settings-engine.ts` (+ экспорт в `index.ts`) и тесты. Ветка `pair2/settings-engine`.

## Отчёт кодера (agy2-codex)
- **Ветка:** `pair2/settings-engine`
- **Что сделано:**
  1. Опубликована сигнатура `createSettingsEngine` и интерфейс `SettingsEngine` первым коммитом как сигнал тестеру.
  2. Реализована функция `createSettingsEngine(rawSchema)` в `packages/config/src/settings-engine.ts`:
     - Схема нормализуется ровно один раз через `normalizeSettingsSchema`, ошибка отдаётся как есть.
     - `defaults()` возвращает `applySettingsDefaults(schema, {})`.
     - `accept(incoming)` дополняет значения через `applySettingsDefaults(schema, incoming)` и валидирует через `validateSettingsValues(schema, defaultsResult.value)`. Возвращает `ok(validateResult.value.values)`. Ошибки этапов прокидываются как есть.
     - `changes(previous, next)` вызывает `diffSettingsValues(previous, next)`.
     - `store(values)` вызывает `serializeSettingsValues(values)`.
     - `load(raw)` вызывает `parseSettingsValues(raw)`.
     - Возвращаемый объект `SettingsEngine` заморожен с помощью `Object.freeze`.
     - Сохранен сквозной инвариант: `load(store(accept(x)))` восстанавливает результат `accept(x)`.
     - Никаких операций с `Number`, `parseFloat`, `parseInt`, `toFixed` нет.
  3. Экспортирован `createSettingsEngine` и сопутствующие типы в `packages/config/src/index.ts`.
  4. Пройден двухмодельный цикл оркестрации (черновик Flash high, доработка и аудит Pro high).
  5. Прогнан локальный гейт: `npm run typecheck`, `npm run lint`, `npm test` (все 117 файлов тестов зелёные, 0 фейлов), `npm run build` (успешно).
- **Спорные моменты:** отсутствуют, требования однозначны, все 5 функций переиспользованы без дублирования.

