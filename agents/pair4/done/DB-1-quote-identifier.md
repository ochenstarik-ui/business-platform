# DB-1 — quoteIdentifier: безопасное квотирование SQL-идентификатора

> Полоса `pair4` (пакет `packages/db`). Кодер — `src/**`, тестер — `tests/**`, по `agents/pair/PAIR-LOOP.md`.

- **Пакет:** `packages/db`
- **Новый файл:** `packages/db/src/quote-identifier.ts`
- **Тесты:** `packages/db/tests/quote-identifier.test.ts`

Первая утилита пакета `@krona/db`: безопасно квотировать идентификатор (имя таблицы/
колонки) для динамического SQL — защита от SQL-инъекций через идентификаторы (Postgres).
`index.ts` дополнить экспортом.

## Сигнатура (кодер публикует первым коммитом)
```ts
import { type Result, ValidationError } from '@krona/core';

export function quoteIdentifier(name: string): Result<string, ValidationError>;
```

## Требования (тестер проверяет их)
1. Простое имя: `quoteIdentifier('users')` → `ok('"users"')`.
2. Внутренние двойные кавычки экранируются удвоением: `we"ird` → `ok('"we""ird"')`.
3. Пустая строка/только пробелы → `err(ValidationError { field:'identifier', reason:'empty' })`.
4. Нулевой байт (U+0000) или иные управляющие символы (U+0000..U+001F) в имени → `err(... reason:'invalid_char')`.
5. Длина > 63 байт (лимит идентификатора Postgres) → `err(... reason:'too_long')`.
6. Результат ВСЕГДА заквочен двойными кавычками; сырой ввод не попадает в вывод вне квотирования
   (никакой конкатенации без экранирования) — инъекция невозможна.
7. Ошибка содержит только коды `{ field, reason }`. Без `throw` — только `Result`.
8. Не-строковый ввод (если тип обойдён) → `err(... reason:'invalid_type')`.

## Проверка (гейт)
`npm run lint && npm run typecheck && npm test && npm run build` — зелёные.
Если `eslint-plugin-boundaries` заблокирует импорт `@krona/core` — применить тот же приём,
что уже используется в файлах `packages/config/src/*` (построчный `eslint-disable boundaries/dependencies`
в начале файла). Новый тип ошибки не изобретать — использовать `ValidationError` из `@krona/core`.
**Реализуй полностью** (не заглушку): тестер проверяет экранирование и отказы.

## Границы
Только `packages/db/src/quote-identifier.ts` (+ строка экспорта в `index.ts`) и тесты.
Ветка `pair4/quote-identifier`.

## Отчёт кодера (agy4-codex)

- **Ветка:** `pair4/quote-identifier`
- **Что сделано:**
  1. Опубликована и экспортирована поверхность в `packages/db/src/index.ts` и `packages/db/src/quote-identifier.ts`:
     - Функция `quoteIdentifier(name: string): Result<string, ValidationError>`.
     - Первым коммитом (`cd7e921`) опубликованы сигнатуры поверхности и отправлены в ветку `pair4/quote-identifier` как сигнал тестировщику.
  2. Полная реализация функции `quoteIdentifier` в `packages/db/src/quote-identifier.ts` (коммит `b3dbd68`):
     - Все заглушки «не реализовано» устранены, функция реализована полностью по 8 пунктам спецификации.
     - Проверка типа: не-строковый ввод (при обходе системы типов) возвращает `err(new ValidationError({ field: 'identifier', reason: 'invalid_type' }))`.
     - Пустая строка: `name.length === 0` возвращает `err(new ValidationError({ field: 'identifier', reason: 'empty' }))`.
     - Управляющие символы: проверка на наличие символов U+0000..U+001F (включая нулевой байт U+0000) возвращает `err(new ValidationError({ field: 'identifier', reason: 'invalid_char' }))`. Реализована через проверку `charCodeAt(i) <= 0x1f`, чистую и совместимую с правилом `no-control-regex`.
     - Строка только из пробелов: `name.trim().length === 0` возвращает `err(new ValidationError({ field: 'identifier', reason: 'empty' }))`. Проверка выполняется строго после отсечения управляющих символов, гарантируя правильный код ошибки для `\t`, `\n`, `\r`.
     - Лимит длины: длина в байтах UTF-8 > 63 байт (лимит `NAMEDATALEN - 1` в Postgres) возвращает `err(new ValidationError({ field: 'identifier', reason: 'too_long' }))`. Используется `Buffer.byteLength(name, 'utf8')` с безопасным fallback на `TextEncoder`.
     - Экранирование и квотирование: внутренние двойные кавычки экранируются удвоением через `.replaceAll('"', '""')`, результат оборачивается в двойные кавычки `"${escaped}"`. Сырой ввод вне квотирования исключён.
     - Ошибки возвращаются через `Result<string, ValidationError>`, функция никогда не бросает исключения (`throw`).
  3. Дисциплина ролей (PAIRED-TESTING):
     - Изменения выполнены исключительно в `packages/db/src/**` (`quote-identifier.ts`, `index.ts`).
     - Файлы тестов (`tests/**`) не создавались, не модифицировались и не просматривались.
  4. Оркестрация двумя моделями:
     - Черновик реализации выполнен моделью Flash (high).
     - Анализ краевых случаев, инвариантов и чистоты (порядок проверок, обработка управляющих пробельных символов, лимит 63 байт в UTF-8, соблюдение правил линтера) проведён Gemini Pro (high).
  5. Локальная верификация гейта:
     - `npm run lint` — ОК (0 ошибок, 0 предупреждений).
     - `npm run typecheck` (`tsc --build`) — ОК (0 ошибок).
     - `npm test` (`vitest run`) — ОК (80 test files passed, 1 skipped, 1444 tests passed, 0 failures).
     - `npm run build` (`turbo run build`) — ОК (все 15 пакетов собраны).
- **Что спорно:**
  - Спорных моментов нет. Реализация строго удовлетворяет требованиям спецификации DB-1 и архитектурным правилам проекта.
