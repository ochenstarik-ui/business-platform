# FND-CORE-2 — formatFieldValue: обратная операция к coerceFieldValue

> Полоса `pair` (pair-1, пакет `packages/core`). Кодер — `src/**`, тестер — `tests/**`, по `agents/pair/PAIR-LOOP.md`.
> **Полоса возвращается в строй после починки аккаунтов Antigravity** — это первая задача после простоя.
> Часть фундамента: `docs/FOUNDATION-BUILD-PLAN.md` §2 п.4 (Entity Engine рантайм).
> `field-coerce.ts` (принят, `coerceFieldValue`) и `money-format.ts` (`formatMoney`) — НЕ менять, только импортировать.

- **Пакет:** `packages/core`
- **Новый файл:** `packages/core/src/field-format.ts`
- **Тесты:** `packages/core/tests/field-format.test.ts`
- **Экспорт:** дополнить `packages/core/src/index.ts`.

`coerceFieldValue(raw: string, type)` превращает строку из формы в типизированное значение.
Нужна обратная операция: типизированное значение → **каноническая строка** для хранения и передачи.
Без неё кастом-поля нельзя положить в БД и отдать наружу в предсказуемом виде.

## Сигнатура (кодер публикует первым коммитом)
```ts
import { type Result, ValidationError } from './index.js';
import { type CoreFieldType } from './field-coerce.js';

export function formatFieldValue(
  value: string | bigint | boolean,
  type: CoreFieldType,
): Result<string, ValidationError>;
```

## Требования (тестер проверяет их)
1. `type` не из `CoreFieldType` → `err(field:'type', reason:'unknown_type')`.
2. Соответствие значения типу проверяется строго; несоответствие → `err(field:'value', reason:'invalid_type')`:
   - `money`, `integer` → ожидается `bigint`;
   - `boolean` → ожидается `boolean`;
   - `text`, `date`, `datetime`, `json` → ожидается `string`.
3. Форматирование:
   - `money`/`integer`: `bigint` → строка **минорных единиц** через `String(value)`. Отрицательные сохраняют знак.
     **Никаких `Number`/`parseFloat`/`toFixed`/деления** — числа не должны появиться в файле вообще.
     `formatMoney` из `money-format.ts` здесь НЕ использовать: он для показа пользователю (с разделителями
     и валютой), а нам нужна каноническая форма для хранения.
   - `boolean` → `'true'` / `'false'` (строчными).
   - `text` → строка как есть.
   - `date` → обязана совпасть с `^\d{4}-\d{2}-\d{2}$`, иначе `err(field:'value', reason:'invalid_date')`.
   - `datetime` → обязана совпасть с ISO-формой, иначе `invalid_datetime`.
   - `json` → строка должна успешно разбираться `JSON.parse` (в `try/catch`), иначе `invalid_json`;
     возвращается **исходная строка**, без перепаковки (перепаковка меняла бы порядок ключей).
4. **Круговой инвариант — обязательный тест:** для корректных входов
   `formatFieldValue(coerceFieldValue(x, t).value, t).value === canonical(x)`,
   где для `money`/`integer` каноническая форма — строка без ведущих нулей и без `+`.
   Проверить минимум на `money`, `integer`, `boolean`, `date`.
5. Без `throw` — только `Result`. Ошибка — только `{ field, reason }`, **значение не отражать**.
6. Результат — обычная строка; вход не мутируется.

## Гейт
`npm run lint && npm run typecheck && npm test && npm run build` — зелёные. Реализуй полностью.
Тесты мутационно-чувствительные: каждый тип, несоответствие типа значению, отрицательные деньги,
большие `bigint` (заведомо больше `Number.MAX_SAFE_INTEGER` — проверить, что точность не теряется),
битые date/datetime/json, круговой тест с `coerceFieldValue`.

## Границы
Только `packages/core/src/field-format.ts` (+ экспорт в `index.ts`) и тесты. Ветка `pair/field-format`.
