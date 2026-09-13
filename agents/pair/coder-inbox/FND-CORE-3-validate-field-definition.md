# FND-CORE-3 — validateFieldDefinition: проверка описания кастом-поля

> Полоса `pair` (pair-1, пакет `packages/core`). Кодер — `src/**`, тестер — `tests/**`, по `agents/pair/PAIR-LOOP.md`.
> Часть фундамента: `docs/FOUNDATION-BUILD-PLAN.md` §2 п.4 (Entity Engine рантайм), типы полей — `docs/52`.
> `field-coerce.ts` и `field-format.ts` (оба приняты) — НЕ менять, только импортировать `CoreFieldType`.
> Это про **кастом-поля сущностей**, не путать с `normalizeSettingsSchema` из `@krona/config` — там настройки модуля.

- **Пакет:** `packages/core`
- **Новый файл:** `packages/core/src/field-definition.ts`
- **Тесты:** `packages/core/tests/field-definition.test.ts`
- **Экспорт:** дополнить `packages/core/src/index.ts`.

Прежде чем Entity Engine позволит добавить поле к сущности, описание поля надо проверить: имя пригодно
для хранения, тип известен, значение по умолчанию согласовано с типом.

## Сигнатура (кодер публикует первым коммитом)
```ts
import { type Result, ValidationError } from './index.js';
import { type CoreFieldType } from './field-coerce.js';

export interface FieldDefinition {
  readonly key: string;            // 'contract_number'
  readonly type: CoreFieldType;
  readonly label: string;
  readonly required: boolean;
  readonly defaultValue?: string;  // всегда строка: каноническая форма из formatFieldValue
}

export function validateFieldDefinition(input: unknown): Result<FieldDefinition, ValidationError>;
```

## Требования (тестер проверяет их)
1. Не объект / null / массив → `err(field:'definition', reason:'invalid_type')`. Prototype-safe.
2. `key`: `^[a-z][a-z0-9_]{0,62}$` — со строчной буквы, длина до 63 (предел имени колонки в PostgreSQL),
   иначе `err(field:'key', reason:'invalid_key')`.
3. **Запрещённые ключи** (столкнутся с системными колонками): `id`, `tenant_id`, `created_at`, `updated_at`,
   `deleted_at`, `version` → `err(field:'key', reason:'reserved_key')`.
4. `type` не из `CoreFieldType` → `err(field:'type', reason:'unknown_type')`.
5. `label`: непустая строка после `trim`, иначе `err(field:'label', reason:'invalid_label')`.
6. `required` — строго boolean; отсутствует → по умолчанию `false`; не boolean → `err(field:'required', reason:'invalid_type')`.
7. `defaultValue`, если задан: строка, и она обязана быть **допустимой для своего типа**. Проверять через
   `coerceFieldValue(defaultValue, type)` — ошибку вернуть **как есть**, не переоборачивая.
   Для `required: true` пустая строка недопустима → `err(field:'defaultValue', reason:'invalid_value')`.
8. Результат — нормализованный объект (проставлен `required`, `label` обрезан, лишние ключи отброшены),
   заморожен (`Object.freeze`). Вход не мутируется.
9. Возвращать **первую** ошибку. Без `throw` — только `Result`. Ошибка — только `{ field, reason }`,
   **без отражения значения** (в значении по умолчанию может быть что угодно).
10. Денежных вычислений нет; `Number`/`parseFloat`/`toFixed` в файле быть не должно.

## Гейт
`npm run lint && npm run typecheck && npm test && npm run build` — зелёные. Реализуй полностью.
Тесты мутационно-чувствительные: каждый запрещённый ключ; ключ длиннее 63; ключ с заглавной/цифры в начале;
неизвестный тип; `defaultValue` не проходящий коэрцию (например `'abc'` для `money`); `required` с пустым значением.

## Границы
Только `packages/core/src/field-definition.ts` (+ экспорт в `index.ts`) и тесты. Ветка `pair/field-definition`.
