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

## Отчёт кодера (agy-codex / pair2)

- **Что сделано:**
  - Реализована функция `validateSettingsValues(schema: NormalizedSettingsSchema, input: unknown): Result<ValidatedSettingsValues, ValidationError>` в `packages/config/src/settings-values.ts`.
  - Добавлен экспорт `validateSettingsValues` и интерфейса `ValidatedSettingsValues` в server-only точку входа `packages/config/src/index.ts` (без включения в `index.browser.ts`).
  - Обеспечена полная prototype-safety: проверка входного объекта `input` (отклонение не-объектов/null/массивов с `{ field: 'values', reason: 'invalid_type' }`), использование `hasOwn` (`Object.prototype.hasOwnProperty.call`) и `Object.keys`, отсутствие чтения унаследованных прототипных свойств, безопасное присвоение через `Object.defineProperty`.
  - Реализован контроль ключей: неизвестные ключи отклоняются с `{ field: <key>, reason: 'unknown_key' }`; отсутствующие обязательные поля отклоняются с `{ field: <key>, reason: 'required' }`.
  - Реализована строгая валидация по всем типам полей:
    - `text`: непустая строка при `required: true`, любая строка при `required: false`; не-строка → `invalid_value`.
    - `integer`: строгая целочисленная строка по регекспу `^-?\d+$`, без конвертации в `Number`/`parseFloat`/`parseInt`/`toFixed`; иначе → `invalid_value`.
    - `money`: неотрицательная строка целых минорных единиц по регекспу `^\d+$`, без конвертации в `Number`/`parseFloat`/`parseInt`/`toFixed`; иначе → `invalid_value`.
    - `boolean`: строго булево значение (`true`/`false`); иначе → `invalid_value`.
    - `date`: строгий формат `^\d{4}-\d{2}-\d{2}$`; иначе → `invalid_value`.
    - `datetime`: ISO формат `^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?(\.\d+)?(Z|[+-]\d{2}(:?\d{2})?)?$`; иначе → `invalid_value`.
    - `select`: строка, входящая в список `options[].value`; иначе → `value_not_in_options`.
    - `multiselect`: массив строк, все элементы входят в `options[].value`, без дубликатов; иначе → `value_not_in_options`.
    - `json`: строковый валидный JSON через `JSON.parse` в try/catch без `throw` наружу; иначе → `invalid_json`.
  - Нормализация `values`: содержит только поля схемы (boolean как boolean, multiselect как `string[]`, остальные как строки). Исходный `input` не мутируется.
  - Возвращается первая ошибка через `Result<..., ValidationError>` без `throw`, в деталях ошибки передаются только `{ field, reason }` без сырого значения.
  - Проведена оркестрация двумя моделями: Flash (high) черновик и Gemini Pro (high) доработка.
- **Ветка:** `pair2/settings-values`
- **Что спорно:**
  - Присутствующее свойство со значением `undefined` для `boolean` трактуется как несоответствие строгому типу (`invalid_value`), тогда как для остальных типов при `required: true` — как отсутствие значения (`required`).
- **Гейт:** `npm run lint && npm run typecheck && npm test && npm run build` локально зелёные (0 ошибок линтера, 0 ошибок tsc, 109 test files passed, 2522 passed, 15/15 пакетов собраны).
