# FND-CFG-3 — diffSettingsValues: change-set настроек модуля (без утечки значений)

> Полоса `pair2` (пакет `packages/config`). Кодер — `src/**`, тестер — `tests/**`, по `agents/pair/PAIR-LOOP.md`.
> Часть фундамента: `docs/FOUNDATION-BUILD-PLAN.md` §2 п.5 (Configuration Engine) + п.6 (Event bus) — на этом
> host строит событие «настройки модуля изменены» и запись в аудит.
> Идёт ПОВЕРХ `validateSettingsValues` (FND-CFG-2, `packages/config/src/settings-values.ts`): на вход уже
> провалидированные карты значений. Серверный (импортирует `@krona/core`).

- **Пакет:** `packages/config`
- **Новый файл:** `packages/config/src/settings-diff.ts`
- **Тесты:** `packages/config/tests/settings-diff.test.ts`
- **Экспорт:** дополнить `packages/config/src/index.ts`.

Посчитать, что именно изменилось между прежними и новыми значениями настроек.

## КЛЮЧЕВОЕ ТРЕБОВАНИЕ БЕЗОПАСНОСТИ
В результат **НЕ попадают сами значения** — только ключ и вид изменения. Настройки модуля могут содержать
секреты (токены интеграций, пароли SMTP), а этот change-set уходит в событие и в журнал аудита.
Никаких `before`/`after`, никаких фрагментов значений, никакого «длина значения» — только `key` + `change`.

## Сигнатура (кодер публикует первым коммитом)
```ts
/* eslint-disable boundaries/dependencies */
import { type Result, ValidationError } from '@krona/core';

export type SettingsChangeKind = 'added' | 'removed' | 'changed';
export interface SettingsChange { readonly key: string; readonly change: SettingsChangeKind; }
export interface SettingsDiff { readonly changes: readonly SettingsChange[]; }

export type SettingsValue = string | boolean | readonly string[];

export function diffSettingsValues(
  previous: unknown,
  next: unknown,
): Result<SettingsDiff, ValidationError>;
```

## Требования (тестер проверяет их)
1. `previous` или `next` не объект / null / массив → `err(field:'previous'|'next', reason:'invalid_type')`.
2. Значение не `string | boolean | string[]` (массив — только строк) → `err(field:<key>, reason:'invalid_value')`.
3. Ключ есть в `next`, нет в `previous` → `added`; есть в `previous`, нет в `next` → `removed`;
   есть в обоих и значения различаются → `changed`; одинаковые → в результат НЕ попадает.
4. Сравнение значений: строки и boolean — строго (`===`, без приведения типов: `'true'` ≠ `true`, `'1'` ≠ `1`).
   Массивы (multiselect) — **по составу, порядок не важен**: `['a','b']` равно `['b','a']`; разные длины/состав → `changed`.
   Разные типы у одного ключа (строка vs массив) → `changed`.
5. Порядок `changes` **детерминированный**: по `key` по возрастанию (через `<`/`>`, НЕ `localeCompare` — не зависеть от локали хоста). Тест на воспроизводимость.
6. Нет изменений → `ok({ changes: [] })`. Оба пустых объекта → `ok({ changes: [] })`.
7. Prototype-safe (только собственные ключи, `Object.prototype.hasOwnProperty.call`); входы НЕ мутируются; результат заморожен (`Object.freeze`).
8. Без `throw` — только `Result`. Ошибка — только `{ field, reason }`; `field` — имя ключа настройки, **значение не отражать**.
9. Деньги/числа тут приходят строками минорных единиц — сравнивать КАК СТРОКИ. Никаких `Number`/`parseFloat`/`parseInt`/`toFixed`.

## Важно: server-only
Импортирует `@krona/core` → правка `index.ts` (НЕ `index.browser.ts`); `eslint-disable boundaries/dependencies` как в `settings-values.ts`.

## Проверка (гейт)
`npm run lint && npm run typecheck && npm test && npm run build` — зелёные. Реализуй полностью; тесты мутационно-чувствительные: added/removed/changed, равные массивы в другом порядке, `'true'` vs `true`, порядок ключей, пустые входы, невалидные типы. Отдельный тест: в результате нет значений (ни одного поля кроме `key`/`change`).

## Границы
Только `packages/config/src/settings-diff.ts` (+ экспорт в `index.ts`) и тесты. `settings-values.ts` и `settings-schema.ts` не менять. Ветка `pair2/settings-diff`.

## Отчёт кодера (agy-codex / pair2)

- **Что сделано:**
  - Реализована функция `diffSettingsValues(previous: unknown, next: unknown): Result<SettingsDiff, ValidationError>` в `packages/config/src/settings-diff.ts`.
  - Добавлен экспорт `diffSettingsValues`, интерфейсов `SettingsDiff`, `SettingsChange`, типов `SettingsChangeKind`, `SettingsValue` в server-only точку входа `packages/config/src/index.ts` (без включения в `index.browser.ts`).
  - Обеспечено строгое соблюдение безопасности данных: в результат не попадают сами значения или их свойства, возвращаются исключительно объекты `{ key, change }`.
  - Реализована проверка типов входов: если `previous` или `next` не является объектом, либо равен `null`, либо является массивом — возвращается `err(field: 'previous' | 'next', reason: 'invalid_type')`.
  - Реализована проверка значений: допускаются строго `string`, `boolean`, `readonly string[]` (только массивы строк); при нарушении типа возвращается `err(field: <key>, reason: 'invalid_value')` без утечки значения в деталях ошибки.
  - Реализовано выявление изменений:
    - новый ключ в `next`, отсутствующий в `previous` → `'added'`;
    - ключ в `previous`, отсутствующий в `next` → `'removed'`;
    - ключ в обоих с различающимися значениями → `'changed'`;
    - одинаковые значения исключаются из результата;
    - отсутствие изменений или оба пустых объекта возвращают `ok({ changes: [] })`.
  - Реализовано строгое сравнение:
    - строки и boolean сравниваются строго через `===` без приведения типов;
    - массивы (multiselect) сравниваются по содержимому независимо от порядка элементов (`['a', 'b']` равно `['b', 'a']`), разные длины или состав дают `'changed'`;
    - изменение типа у ключа (например, строка vs массив) дает `'changed'`;
    - денежные и числовые величины представлены строками минорных единиц и сравниваются как строки (без `Number`/`parseFloat`/`parseInt`/`toFixed`).
  - Гарантирован детерминированный порядок: элементы `changes` отсортированы по `key` строго по возрастанию через `<`/`>` без использования `localeCompare`, что исключает зависимость от локали хоста.
  - Обеспечена prototype-safety: используются только собственные ключи через `Object.prototype.hasOwnProperty.call`, входные объекты не мутируются.
  - Результат и все вложенные структуры глубоко заморожены (`Object.freeze`).
  - Выполнена оркестрация двумя моделями: Flash (high) черновик и Gemini Pro (high) аудит/доработка краевых случаев.
- **Ветка:** `pair2/settings-diff`
- **Что спорно:**
  - Никаких спорных моментов; все требования и инварианты спецификации FND-CFG-3 выполнены в точности.
- **Гейт:** `npm run lint && npm run typecheck && npm test && npm run build` локально зелёные (0 ошибок линтера, 0 ошибок tsc, 110 test files passed, 2609 passed, 15/15 пакетов собраны).
