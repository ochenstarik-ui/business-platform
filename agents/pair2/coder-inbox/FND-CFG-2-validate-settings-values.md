# FND-CFG-2 — validateSettingsValues: проверка значений настроек против нормализованного дескриптора

> Полоса `pair2` (пакет `packages/config`). Кодер — `src/**`, тестер — `tests/**`, по `agents/pair/PAIR-LOOP.md`.
> Часть фундамента: `docs/FOUNDATION-BUILD-PLAN.md` §2 (Configuration Engine рантайм, пункт 5).
> Идёт ПОВЕРХ `normalizeSettingsSchema` (FND-CFG-1, `packages/config/src/settings-schema.ts`): та валидирует
> СХЕМУ, эта — ЗНАЧЕНИЯ под схему. Серверный (импортирует `@krona/core`). Переиспользуй типы из `settings-schema.ts`.

- **Пакет:** `packages/config`
- **Новый файл:** `packages/config/src/settings-values.ts`
- **Тесты:** `packages/config/tests/settings-values.test.ts`
- **Экспорт:** дополнить `packages/config/src/index.ts`.

По нормализованному дескриптору (`NormalizedSettingsSchema` из `settings-schema.ts`) проверить объект значений,
который прислал tenant, и вернуть провалидированную карту значений (готовую к сохранению) либо первую ошибку.

## Сигнатура (кодер публикует первым коммитом)
```ts
/* eslint-disable boundaries/dependencies */
import { type Result, ValidationError } from '@krona/core';
import { type NormalizedSettingsSchema } from './settings-schema.js';

export interface ValidatedSettingsValues { values: Record<string, string | boolean | string[]>; }

export function validateSettingsValues(
  schema: NormalizedSettingsSchema,
  input: unknown,
): Result<ValidatedSettingsValues, ValidationError>;
```

## Требования (тестер проверяет их)
1. `input` не объект / null → `err(field:'values', reason:'invalid_type')`. Prototype-safe (читать только собственные ключи).
2. Ключ, которого нет в схеме → `err(field:<key>, reason:'unknown_key')`. Обязательное (`required`) отсутствующее поле → `err(field:<key>, reason:'required')`.
3. Проверка значения по типу поля (БЕЗ конвертации в число — конвертацию в bigint делает слой хранения):
   - `text` → непустая строка (или пустая, если не required); не строка → `invalid_value`.
   - `integer`/`money` → строка из **целых минорных единиц**: регексп `^-?\d+$` (для money — `^\d+$`, неотрицательное). НЕ применять `Number`/`parseFloat`/`parseInt`/`toFixed`. Не подходит → `invalid_value`.
   - `boolean` → строго `true`/`false` (boolean). Иначе → `invalid_value`.
   - `date` → `^\d{4}-\d{2}-\d{2}$`; `datetime` → ISO `^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?`. Не матч → `invalid_value`.
   - `select` → строка, входящая в `options[].value`; иначе → `value_not_in_options`.
   - `multiselect` → массив строк, все ∈ `options[].value`, без повторов; иначе → `value_not_in_options`.
   - `json` → строка, валидный `JSON.parse` (в try/catch, без throw наружу); иначе → `invalid_json`.
4. Результат `values` содержит только ключи, описанные в схеме, в нормализованном виде (boolean как boolean, multiselect как `string[]`, остальное как строка). Вход не мутируется.
5. Возвращать **первую** ошибку. Без `throw` — только `Result`. Ошибка — только `{ field, reason }` (поле = ключ настройки), без отражения сырого значения.

## Важно: server-only
Импортирует `@krona/core` → правка `index.ts` (НЕ `index.browser.ts`); построчный/файловый `eslint-disable boundaries/dependencies` как в `settings-schema.ts`.

## Проверка (гейт)
`npm run lint && npm run typecheck && npm test && npm run build` — зелёные. Реализуй полностью, тесты мутационно-чувствительные на каждый тип + unknown_key/required/options.

## Границы
Только `packages/config/src/settings-values.ts` (+ экспорт в `index.ts`) и тесты. `settings-schema.ts` не менять. Ветка `pair2/settings-values`.
