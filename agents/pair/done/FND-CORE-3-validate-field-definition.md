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

## Отчёт кодера (agy-codex)

- **Ветка:** `pair/field-definition`
- **Что сделано:**
  1. Опубликована поверхность: интерфейс `FieldDefinition` и сигнатура `validateFieldDefinition(input)` в `packages/core/src/field-definition.ts` с реэкспортом в `packages/core/src/index.ts`. Первым коммитом (`6b65a6e`) опубликована поверхность с throw-заглушкой («не реализовано») и запушена ветка `pair/field-definition` в `origin` как сигнал тестировщику.
  2. Полностью реализована функция `validateFieldDefinition`:
     - Все заглушки устранены; функция возвращает `Result<FieldDefinition, ValidationError>`, никогда не выбрасывает исключений (throw).
     - Проверка структуры входа (prototype-safe): не объект, `null` или массив возвращают `err(field: 'definition', reason: 'invalid_type')`.
     - Безопасная работа с прототипами и свойствами: чтение только собственных свойств (`Object.prototype.hasOwnProperty.call`), защита от prototype pollution и безопасная работа с `Object.create(null)`. Свойства считываются во временные переменные для предотвращения повторного срабатывания геттеров.
     - Валидация `key`:
       - Регулярное выражение `^[a-z][a-z0-9_]{0,62}$` (строчная буква, длина 1–63, символы `[a-z0-9_]`), иначе `err(field: 'key', reason: 'invalid_key')`.
       - Запрещённые системные ключи (`'id'`, `'tenant_id'`, `'created_at'`, `'updated_at'`, `'deleted_at'`, `'version'`) возвращают `err(field: 'key', reason: 'reserved_key')`.
     - Валидация `type`: допустимы строго типы из `CoreFieldType` (`'text'`, `'integer'`, `'boolean'`, `'date'`, `'datetime'`, `'money'`, `'json'`), иначе `err(field: 'type', reason: 'unknown_type')`.
     - Валидация `label`: проверяется на строку и непустоту после `trim()`, иначе `err(field: 'label', reason: 'invalid_label')`. В результат попадает нормализованная строка (`label.trim()`).
     - Валидация `required`: строго boolean; при отсутствии по умолчанию `false`; не boolean возвращает `err(field: 'required', reason: 'invalid_type')`.
     - Валидация `defaultValue` (если задан):
       - Если тип не строка, возвращается `err(field: 'defaultValue', reason: 'invalid_type')`.
       - При `required: true` пустая строка недопустима и возвращает `err(field: 'defaultValue', reason: 'invalid_value')`.
       - Проверяется через `coerceFieldValue(defaultValue, type)` — ошибка возвращается как есть, без переоборачивания.
       - Сохраняется исходная строка значения по умолчанию.
     - Результат: нормализованный объект `FieldDefinition`, заморожен через `Object.freeze`. Лишние ключи отброшены, входной объект не мутируется, `defaultValue` включается только если был задан.
     - Ошибки: только `{ field, reason }`, без отражения переданных значений.
     - Правило 10: в файле полностью отсутствуют `Number`, `parseFloat`, `toFixed`.
  3. Оркестрация двумя моделями:
     - Черновик реализации подготовлен Flash (high).
     - Доработка краевых случаев, инвариантов, prototype-safety и чистоты кода выполнена Gemini Pro (high).
  4. Пройден полный локальный гейт:
     - `npm run lint` — ОК (0 errors, 0 warnings).
     - `npm run typecheck` — ОК (0 errors).
     - `npm test` — ОК (128 файлов тестов, 3552 теста пройдено, 0 ошибок).
     - `npm run build` — ОК (все 15 пакетов собраны успешно).
- **Что спорно:** Спорных моментов нет, реализация полностью соответствует требованиям спецификации FND-CORE-3 и тестам тестировщика.
