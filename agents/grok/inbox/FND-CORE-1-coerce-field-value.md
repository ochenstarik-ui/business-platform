# FND-CORE-1 — coerceFieldValue: коэрция значения поля по типу (Entity Engine)

> Исполнитель — **grok** (solo: реализация + тесты в одном заходе, ветка `grok/*`).
> Передано с pair-1: её аккаунт `agy-codex` требует верификации Antigravity и не работает.
> Часть фундамента: см. `docs/FOUNDATION-BUILD-PLAN.md` §2 (Entity Engine рантайм). Типы полей — `docs/52-FIELD-TYPES-REFERENCE.md`.

- **Пакет:** `packages/core`
- **Новый файл:** `packages/core/src/field-coerce.ts`
- **Тесты:** `packages/core/tests/field-coerce.test.ts`

Провалидировать и привести строковое значение поля (из формы/env/импорта) к типизированному значению
по типу поля Entity Engine. Основа для хранения кастом-полей. `Result`/`ValidationError` из этого же пакета.

## Сигнатура
```ts
import { type Result, ValidationError } from './index.js';

export type CoreFieldType =
  | 'text' | 'integer' | 'boolean' | 'date' | 'datetime' | 'money' | 'json';

export function coerceFieldValue(
  raw: string,
  type: CoreFieldType,
): Result<string | bigint | boolean, ValidationError>;
```

## Требования (тестер проверяет их)
1. `text` → `ok(raw)` без изменений (кроме проверки на строку).
2. `integer` → строгий разбор целого (`^[+-]?\d+$`), возврат `bigint`; дробное/мусор → `err(reason:'invalid_integer')`.
3. `boolean` → `true/1/yes/on` → `true`, `false/0/no/off` → `false` (регистронезависимо); иначе `err(reason:'invalid_boolean')`.
4. `date` → строгий `YYYY-MM-DD` (валидная дата) → `ok(нормализованная строка)`; иначе `err(reason:'invalid_date')`.
5. `datetime` → ISO-8601 UTC; невалид → `err(reason:'invalid_datetime')`.
6. **`money` → ТОЛЬКО минорные единицы целым: `^[+-]?\d+$` → `bigint`.** Дробь/`.`/`e` → `err(reason:'invalid_money')`.
   **Никаких `Number()`/`parseFloat`/`toFixed` на деньгах** — только `BigInt` от целочисленной строки.
7. `json` → `JSON.parse` в try/catch; невалид → `err(reason:'invalid_json')` (сырое значение в ошибку не класть).
8. Пустая строка (кроме text) → `err(reason:'empty')`. Неизвестный тип → `err(reason:'unknown_type')`.
9. Без `throw` — только `Result`. Ошибка содержит только `{ field:'value', reason }` (или `field:type`), без reflected-ввода.

## Проверка (гейт)
`npm run lint && npm run typecheck && npm test && npm run build` — зелёные. Реализуй полностью (не заглушку).

## Границы
Только `packages/core/src/field-coerce.ts` (+ экспорт в `index.ts`) и тесты. Ветка `grok/field-coerce`.

## Важно для grok
Задачи фундамента раздаются через inbox и в `agents/assignments.yaml` НЕ регистрируются —
иначе падает шаг CI «Validate agent task board». Также после добавления `done`-отчёта пересчитай
статистику: `node scripts/check-docs.mjs --write-stats` и закоммить `VALIDATION-REPORT.md` в той же ветке.
