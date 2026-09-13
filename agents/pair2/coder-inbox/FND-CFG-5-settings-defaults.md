# FND-CFG-5 — extractSettingsDefaults / applySettingsDefaults: стартовые настройки нового тенанта

> Полоса `pair2` (пакет `packages/config`). Кодер — `src/**`, тестер — `tests/**`, по `agents/pair/PAIR-LOOP.md`.
> Часть фундамента: `docs/FOUNDATION-BUILD-PLAN.md` §2 п.5 (Configuration Engine).
> Дополняет `normalizeSettingsSchema` (FND-CFG-1) и `validateSettingsValues` (FND-CFG-2).
> Серверный. `settings-schema.ts`, `settings-values.ts`, `settings-diff.ts`, `settings-storage.ts` — НЕ менять.

- **Пакет:** `packages/config`
- **Новый файл:** `packages/config/src/settings-defaults.ts`
- **Тесты:** `packages/config/tests/settings-defaults.test.ts`
- **Экспорт:** дополнить `packages/config/src/index.ts`.

Когда модуль включают у тенанта впервые, его настройки пусты. Нужно получить осмысленный
стартовый набор значений по дескриптору, чтобы UI не открывался на пустом месте.

## Сигнатура (кодер публикует первым коммитом)
```ts
/* eslint-disable boundaries/dependencies */
import { type Result, ValidationError } from '@krona/core';
import { type NormalizedSettingsSchema } from './settings-schema.js';

export type SettingsValue = string | boolean | readonly string[];

export function extractSettingsDefaults(
  schema: unknown,
): Result<Record<string, SettingsValue>, ValidationError>;

export function applySettingsDefaults(
  schema: unknown,
  provided: unknown,
): Result<Record<string, SettingsValue>, ValidationError>;
```

## Ключевое правило: значение по умолчанию выдаётся ТОЛЬКО если оно допустимо
Не подставлять заглушку там, где она не прошла бы `validateSettingsValues`. Правило:

| Тип поля | Поле необязательное | Поле `required` |
|---|---|---|
| `text` | `''` | **ключ опустить** (пустая строка недопустима) |
| `integer` | `'0'` | `'0'` |
| `money` | `'0'` | `'0'` |
| `boolean` | `false` | `false` |
| `date` / `datetime` | `''` | **ключ опустить** (нет осмысленной даты) |
| `select` | первое значение из `options` | первое значение из `options` |
| `multiselect` | `[]` | `[]` |
| `json` | `'{}'` | `'{}'` |

Опущенный ключ — это сигнал вызывающему «обязательное поле должно быть заполнено человеком».

## Требования (тестер проверяет их)
1. `schema` не объект / нет массива `groups` → `err(field:'schema', reason:'invalid_type')`.
2. `extractSettingsDefaults` возвращает карту по таблице выше; обходит все группы по порядку.
   `select` без непустого `options` → `err(field:<key>, reason:'missing_options')`.
3. Числа и деньги — **строки минорных единиц** (`'0'`). Никаких `Number` / `parseFloat` / `parseInt` / `toFixed`:
   числового преобразования в файле быть не должно вообще.
4. `applySettingsDefaults(schema, provided)`: `provided` не объект → `err(field:'provided', reason:'invalid_type')`.
   Переданные значения сохраняются как есть, отсутствующие добираются из значений по умолчанию.
   Ключ, которого нет в схеме → `err(field:<key>, reason:'unknown_key')`.
5. Порядок ключей в результате — по возрастанию через `<`/`>` (НЕ `localeCompare`), чтобы результат был воспроизводим.
6. Входы не мутируются. Prototype-safe (собственные ключи, запись через `Object.defineProperty`
   или `Object.create(null)` — как в `settings-values.ts`). Результат заморожен.
7. Без `throw` — только `Result`. Ошибка — только `{ field, reason }`, без отражения значений.

## Сквозная проверка (обязательный тест)
Тестер импортирует `validateSettingsValues` из `./settings-values.js` и проверяет:
- для схемы **без** обязательных `text`/`date`/`datetime` результат `applySettingsDefaults(schema, {})`
  принимается `validateSettingsValues` без ошибок;
- для схемы **с** обязательным `text` тот же вызов даёт у валидатора именно `reason:'required'` по этому ключу
  (то есть мы честно не придумали значение, а оставили поле незаполненным).

## Важно: server-only
Импортирует `@krona/core` → правка `index.ts` (НЕ `index.browser.ts`); `eslint-disable boundaries/dependencies` как в соседних файлах.

## Проверка (гейт)
`npm run lint && npm run typecheck && npm test && npm run build` — зелёные. Реализуй полностью.

## Границы
Только `packages/config/src/settings-defaults.ts` (+ экспорт в `index.ts`) и тесты. Ветка `pair2/settings-defaults`.
