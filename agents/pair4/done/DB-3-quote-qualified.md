# DB-3 — quoteQualifiedIdentifier: квотирование составного идентификатора schema.table

> Полоса `pair4` (пакет `packages/db`). Кодер — `src/**`, тестер — `tests/**`, по `agents/pair/PAIR-LOOP.md`.

- **Пакет:** `packages/db`
- **Новый файл:** `packages/db/src/quote-qualified.ts`
- **Тесты:** `packages/db/tests/quote-qualified.test.ts`

Квотировать составной идентификатор `schema.table` (или `db.schema.table`) в безопасный SQL:
`"schema"."table"`. Переиспользовать уже принятый `quoteIdentifier` для каждой части
(импорт из `./quote-identifier.js`) — НЕ дублировать логику экранирования и НЕ менять `quote-identifier.ts`.

## Сигнатура (кодер публикует первым коммитом)
```ts
import { type Result, ValidationError } from '@krona/core';
import { quoteIdentifier } from './quote-identifier.js';

export function quoteQualifiedIdentifier(qualified: string): Result<string, ValidationError>;
```

## Требования (тестер проверяет их)
1. `'schema.table'` → `ok('"schema"."table"')`.
2. Одна часть `'table'` → `ok('"table"')`.
3. Три части `'db.schema.table'` → `ok('"db"."schema"."table"')`.
4. Каждая часть проходит `quoteIdentifier`; при её ошибке вернуть ту же ошибку (reason `empty`/`invalid_char`/`too_long`), поле `'identifier'`.
5. Пустая часть (`'schema.'`, `'.table'`, `'a..b'`) → `err(ValidationError { field:'identifier', reason:'empty_part' })`.
6. Больше 3 частей (`'a.b.c.d'`) → `err(... field:'identifier', reason:'too_many_parts')`.
7. Не-строка → `err(... reason:'invalid_type')`. Пустая строка целиком → `err(... reason:'empty_part')`.
8. Результат всегда полностью заквочен (каждая часть в двойных кавычках, разделитель `.`) — инъекция невозможна.
9. Ошибка содержит только `{ field, reason }`. Без `throw` — только `Result`.

## Проверка (гейт)
`npm run lint && npm run typecheck && npm test && npm run build` — зелёные. Реализуй полностью.

## Границы
Только `packages/db/src/quote-qualified.ts` (+ экспорт в `index.ts`) и тесты.
`quote-identifier.ts`, `limit-offset.ts` не трогать (только импорт `quoteIdentifier`). Ветка `pair4/quote-qualified`.

## Отчёт кодера (agy4-codex)

- **Ветка:** `pair4/quote-qualified`
- **Что сделано:**
  1. Опубликована и экспортирована поверхность в `packages/db/src/index.ts` и `packages/db/src/quote-qualified.ts`:
     - Сигнатура функции `quoteQualifiedIdentifier(qualified: string): Result<string, ValidationError>`.
     - Первым коммитом (`83d71ed`) опубликована поверхность и отправлена в ветку `pair4/quote-qualified` как сигнал тестировщику.
  2. Полная реализация функции `quoteQualifiedIdentifier` в `packages/db/src/quote-qualified.ts` (коммит `2e02196`):
     - Все заглушки «не реализовано» и `throw` полностью устранены — все возвраты строго через `Result<string, ValidationError>`.
     - Проверка не-строкового типа: `typeof qualified !== 'string'` возвращает `err(new ValidationError({ field: 'identifier', reason: 'invalid_type' }))`.
     - Проверка пустой строки целиком: `qualified.length === 0` возвращает `err(new ValidationError({ field: 'identifier', reason: 'empty_part' }))`.
     - Проверка пустых частей: разбиение по `.` и проверка `part.length === 0` для каждой части (включая `'schema.'`, `'.table'`, `'a..b'`, `'.'`) возвращает `err(new ValidationError({ field: 'identifier', reason: 'empty_part' }))`.
     - Проверка количества частей: при наличии более 3 частей (`parts.length > 3`, например `'a.b.c.d'`) возвращается `err(new ValidationError({ field: 'identifier', reason: 'too_many_parts' }))`.
     - Делегирование квотирования каждой части функции `quoteIdentifier(part)` из `./quote-identifier.js` — переиспользуется проверенная логика экранирования без дублирования. При ошибках валидации части (например, `empty` для пробельных частей, `invalid_char` для управляющих символов U+0000..U+001F, `too_long` для частей > 63 байт UTF-8) ошибка пробрасывается напрямую с полем `'identifier'`.
     - Результат формируется объединением заквоченных частей через точку `quotedParts.join('.')`, гарантируя полное экранирование всех компонентов (`"schema"."table"`, `"db"."schema"."table"`).
     - Все ошибки содержат исключительно поля `{ field, reason }`.
  3. Дисциплина ролей (PAIRED-TESTING):
     - Изменения выполнены строго в пределах `packages/db/src/**` (`quote-qualified.ts`, `index.ts`).
     - Файлы тестов (`tests/**`) не создавались, не изменялись и не просматривались.
     - Отсутствуют `number` на денежном пути.
     - Отсутствуют зависимости от часового пояса или локали хоста.
  4. Оркестрация двумя моделями:
     - Черновик реализации подготовлен Flash (high).
     - Доработка краевых случаев, порядка проверок (`invalid_type` -> `empty_part` -> `too_many_parts` -> `quoteIdentifier`), инвариантов и чистоты выполнена Gemini Pro (high).
  5. Локальная проверка гейта:
     - `npm run lint` — ОК (0 ошибок, 0 предупреждений).
     - `npm run typecheck` (`tsc --build`) — ОК (0 ошибок).
     - `npm test` (`vitest run`) — ОК (87 test files passed, 1 skipped, 1702 tests passed, 0 failures).
     - `npm run build` (`turbo run build`) — ОК (все 15 пакетов собраны успешно).
- **Что спорно:**
  - Спорных моментов нет. Реализация строго следует требованиям спецификации DB-3.
