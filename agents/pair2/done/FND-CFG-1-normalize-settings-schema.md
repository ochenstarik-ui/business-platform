# FND-CFG-1 — normalizeSettingsSchema: валидация+нормализация settings.schema модуля

> Полоса `pair2` (пакет `packages/config`). Кодер — `src/**`, тестер — `tests/**`, по `agents/pair/PAIR-LOOP.md`.
> Часть фундамента: `docs/FOUNDATION-BUILD-PLAN.md` §2 (Configuration Engine рантайм). Форма — `docs/109-PLATFORM-BLOCK-CONTRACT.md` §4, типы полей — `docs/52`.

- **Пакет:** `packages/config`
- **Новый файл:** `packages/config/src/settings-schema.ts`
- **Тесты:** `packages/config/tests/settings-schema.test.ts`

Проверить произвольный объект как `settings.schema.json` модуля и вернуть нормализованный дескриптор,
на котором host строит UI настроек (слот `settings.module`). Серверный (импортирует `@krona/core`).

## Сигнатура (кодер публикует первым коммитом)
```ts
import { type Result, ValidationError } from '@krona/core';

const FIELD_TYPES = ['text','integer','boolean','date','datetime','money','select','multiselect','json'] as const;
export type SettingsFieldType = (typeof FIELD_TYPES)[number];

export interface SettingsField { key: string; type: SettingsFieldType; label: string; required: boolean; description?: string; options?: ReadonlyArray<{ value: string; label: string }>; }
export interface SettingsGroup { key: string; label: string; fields: SettingsField[]; }
export interface NormalizedSettingsSchema { groups: SettingsGroup[]; }

export function normalizeSettingsSchema(input: unknown): Result<NormalizedSettingsSchema, ValidationError>;
```

## Требования (тестер проверяет их)
1. Не-объект / нет массива `groups` → `err(field:'settings_schema', reason:'invalid_type')`.
2. Каждая группа: непустые `key`, `label`, массив `fields` → иначе `err(reason:'invalid_group')`.
3. Каждое поле: непустые `key`, `label`; `type ∈ FIELD_TYPES` (иначе `invalid_field_type`); `required` → boolean (по умолчанию `false`).
4. `select`/`multiselect` обязаны иметь непустой `options` (`{value,label}`); иначе `err(reason:'missing_options')`.
5. Дубликат `key` поля в пределах группы → `err(reason:'duplicate_field_key')`; дубликат `key` группы → `duplicate_group_key`.
6. Результат — нормализованный (проставлен `required:false` где не задан, лишние ключи отброшены). Вход не мутируется.
7. Без `throw` — только `Result`. Ошибка — только `{ field, reason }` (+ можно `path`), без reflected-ввода. Prototype-safe (не читать из прототипа).

## Важно: server-only
Импортирует `@krona/core` → только `index.ts`, НЕ `index.browser.ts`; построчный `eslint-disable boundaries/dependencies` как принято.

## Проверка (гейт)
`npm run lint && npm run typecheck && npm test && npm run build` — зелёные. Реализуй полностью.

## Границы
Только `packages/config/src/settings-schema.ts` (+ экспорт в `index.ts`) и тесты. Ветка `pair2/settings-schema`.

## Отчёт кодера (agy2-codex)
- **Что сделано:**
  - Опубликованы типы, интерфейсы (`SettingsFieldType`, `SettingsField`, `SettingsGroup`, `NormalizedSettingsSchema`, `FIELD_TYPES`) и функция `normalizeSettingsSchema` в `packages/config/src/settings-schema.ts`.
  - Реализована полная валидация структуры входного дескриптора схемы настроек (проверка объекта, массива `groups`, обязательных непустых `key`, `label`, массива `fields`).
  - Реализована валидация полей: проверка типов из допустимого списка `FIELD_TYPES`, уникальность ключей групп и полей в пределах группы, валидация `options` для `select`/`multiselect` (`{value, label}` с непустыми строками `value` и `label`).
  - Нормализация: выставлен `required: false` по умолчанию, отброшены лишние свойства с входных объектов, входной объект не мутируется.
  - Ошибки возвращаются через `Result<..., ValidationError>` без `throw`, без reflected-ввода (только статические `{ field, reason }`), полностью prototype-safe (защита от `__proto__`, `constructor`, `Object.create(null)`).
  - Модуль server-only, экспортирован в `packages/config/src/index.ts` (не экспортируется в `index.browser.ts`).
  - Проведена оркестрация черновика (Flash high) и доработки (Gemini Pro high) по инвариантам и краевым случаям.
- **Ветка:** `pair2/settings-schema`
- **Что спорно:**
  - Поля `options`, переданные для типов, отличных от `select`/`multiselect`, отбрасываются в соответствии с требованием об отбрасывании лишних ключей.
- **Доработка (rework / pro-аудит):**
  - Уточнена валидация `options` для `select`/`multiselect`: свойство `value` строго обязано быть непустой строкой (ранее допускалась пустая строка).
- **Гейт:** `npm run lint && npm run typecheck && npm test && npm run build` локально зелёные (0 фейлов, 105 test files passed).

## Отчёт о приёмке (тестировщик agy2-test)

- **Ветка:** `pair2/settings-schema`
- **Проверено:**
  1. Не-объект / отсутствие массива `groups` (null, undefined, числа, строки, булевы значения, bigint, символы, функции, массивы, пустые объекты, не-массивы в `groups`) → `ValidationError` с `{ field: 'settings_schema', reason: 'invalid_type' }`.
  2. Валидация групп: пустой массив `groups: []` разрешён; каждая группа обязана иметь непустые строковые `key` и `label`, а также массив `fields` (пустой массив полей допустим), иначе `ValidationError` с `{ reason: 'invalid_group' }`.
  3. Валидация полей: не-объекты отклоняются; обязательны непустые `key` и `label`; проверены все 9 допустимых типов `FIELD_TYPES` (`text`, `integer`, `boolean`, `date`, `datetime`, `money`, `select`, `multiselect`, `json`), неизвестные типы отклоняются с `{ reason: 'invalid_field_type' }`; `required` приводится к boolean (по умолчанию `false`, заданные `true`/`false` сохраняются).
  4. Валидация `options` для `select` и `multiselect`: пустые/отсутствующие `options` или элементы с отсутствующим/пустым/не-строковым `value` или `label` отклоняются с `{ reason: 'missing_options' }`. Корректные опции валидируются и сохраняются.
  5. Проверка дубликатов: дубликат `key` группы отклоняется с `{ reason: 'duplicate_group_key' }`; дубликат `key` поля в пределах одной группы отклоняется с `{ reason: 'duplicate_field_key' }`; одинаковые ключи полей в разных группах разрешены.
  6. Нормализация и безопасность: лишние ключи на уровне схемы, групп и полей отбрасываются; опциональный `description` сохраняется; входной объект не мутируется (проверено на `Object.freeze`, ссылки на группы/поля новые).
  7. Контракт `Result`: чистая функция без `throw`, только `Result<NormalizedSettingsSchema, ValidationError>`. Prototype-safe (`Object.create(null)`, защита от прототипного загрязнения и переопределённого `hasOwnProperty`). Без reflected-ввода в деталях ошибки.
  8. Полный реалистичный сценарий Block Manifest (`docs/109 §4`) успешно проходит валидацию и нормализацию.
- **Результаты прогона гейта:**
  - `npm run lint` — ОК (0 ошибок).
  - `npm run typecheck` — ОК (0 ошибок компиляции).
  - `npm test` — ОК (104 test files passed, 1 skipped; 2382 passed, 0 failed, 1 skipped).
    - `packages/config/tests/settings-schema.test.ts` — 41/41 passed.
  - `npm run build` — ОК (все 15 пакетов монорепозитория собраны успешно).
- **Границы:** Кодер изменял исключительно `packages/config/src/**` (`settings-schema.ts`, экспорт в `index.ts`), тестировщик — `packages/config/tests/**` (`settings-schema.test.ts`). Заглушки отсутствуют, реализация полная и работоспособная.
- **Статус:** Всё зелёное (0 фейлов). Перенесено в `agents/pair2/done/`.
