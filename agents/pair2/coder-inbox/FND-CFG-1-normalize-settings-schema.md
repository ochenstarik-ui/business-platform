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
