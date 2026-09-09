# CFG-8 — readEnvJson: разбор JSON-значения из переменной окружения

> Полоса `pair2` (пакет `packages/config`). Кодер — `src/**`, тестер — `tests/**`, по `agents/pair/PAIR-LOOP.md`.

- **Пакет:** `packages/config`
- **Новый файл:** `packages/config/src/env-json.ts`
- **Тесты:** `packages/config/tests/env-json.test.ts`

Дополняет семью `readEnv*`: прочитать переменную окружения, значение которой — JSON,
и безопасно её распарсить. `env-typed.ts`/`env-enum.ts` не трогать.

## Сигнатура (кодер публикует первым коммитом)
```ts
import { type Result, ValidationError } from '@krona/core';

export interface ReadEnvJsonOptions {
  readonly default?: unknown;
  readonly source?: Record<string, string | undefined>;
}

export function readEnvJson(name: string, opts?: ReadEnvJsonOptions): Result<unknown, ValidationError>;
```

## Требования (тестер проверяет их)
1. Присутствует валидный JSON (`'{"a":1}'`, `'[1,2]'`, `'"str"'`, `'true'`, `'42'`) → `ok(parsed)`.
2. Присутствует, но невалидный JSON (`'{a:1}'`, `'{'`) → `err(ValidationError { field: name, reason: 'invalid_json' })`.
   **Секрет-безопасность:** НЕ включать сырое значение переменной в ошибку (JSON из env может содержать секреты) — только коды `{ field, reason }`.
3. Переменная отсутствует и задан `default` → `ok(default); отсутствует без `default` → `err(... reason:'missing')`.
4. Пустая строка/только пробелы трактуется как отсутствие (missing → default или ошибка).
5. Обрезка внешних пробелов перед разбором.
6. Источник по умолчанию — `process.env`; если передан `opts.source`, читать из него.
7. Без `throw` — только `Result` (перехватить исключение `JSON.parse`).

## Важно: server-only
`env-json` импортирует `@krona/core`, поэтому серверный. Экспортировать **только из
`packages/config/src/index.ts`**, НЕ добавлять в `index.browser.ts`. Если `eslint-plugin-boundaries`
заблокирует импорт `@krona/core` — построчный `eslint-disable boundaries/dependencies` в начале файла
(как в остальных `packages/config/src/*`).

## Проверка (гейт)
`npm run lint && npm run typecheck && npm test && npm run build` — зелёные (в т.ч. `apps/admin`).
**Реализуй полностью** (не заглушку): тестер проверяет разбор, отказы и отсутствие утечки значения в ошибке.

## Границы
Только `packages/config/src/env-json.ts` (+ строка экспорта в `index.ts`) и тесты.
Ветка `pair2/env-json`.

## Отчёт о выполнении (кодер agy2-codex)

- **Ветка:** `pair2/env-json`
- **Файлы:**
  - `packages/config/src/env-json.ts`
  - `packages/config/src/index.ts`

- **Выполнено:**
  1. **Публикация сигнатуры (поверхность, коммит `e4c7655`):**
     - Объявлен интерфейс `ReadEnvJsonOptions` (`default?: unknown`, `source?: Record<string, string | undefined>`).
     - Экспортирована функция `readEnvJson(name: string, opts?: ReadEnvJsonOptions): Result<unknown, ValidationError>`.
     - Экспорт добавлен в server-only точку входа `packages/config/src/index.ts` (`export * from './env-json.js';`), без добавления в `index.browser.ts` (браузерный бандл `apps/admin` не затронут).
     - Поверхность опубликована в ветке `pair2/env-json` как сигнал тестеру.
  2. **Реализация `readEnvJson` по спецификации CFG-8 (коммит `4442ed8`):**
     - Чтение переменной: из `opts?.source` либо из `process.env` (с безопасной проверкой через `Object.prototype.hasOwnProperty.call`).
     - Обработка отсутствия: при отсутствии ключа или значении `null`/`undefined`, а также при пустой строке или строке из одних пробелов (`trimmed === ''`), значение трактуется как отсутствие (`missing`). Если задан `default` (включая `null`, `false`, `0`, `""`), возвращается `ok(opts.default)`. При отсутствии `default` возвращается `err(new ValidationError({ field: name, reason: 'missing' }))`.
     - Обрезка пробелов: перед разбором значение обрезается через `.trim()`.
     - Безопасный разбор JSON: `JSON.parse` обернут в `try/catch`. При валидном JSON (объекты, массивы, строки, числа, булевы значения, null) возвращается `ok(parsed)`.
     - Защита от утечки секретов: при невалидном JSON возвращается `err(new ValidationError({ field: name, reason: 'invalid_json' }))`. Сырое значение переменной нигде не фигурирует в полях ошибки.
     - Отсутствие необработанных исключений: работа только через монаду `Result`.
  3. **Оркестрация двумя моделями:**
     - Черновик реализации подготовлен Flash (high).
     - Доработка и аудит краевых случаев (прототипы `source`, `default: null/false/0`, whitespace, экранирование ошибок, server-only баундэри) выполнены моделью Gemini Pro (high).
  4. **Гейт качества:**
     - `npm run lint` — 0 ошибок.
     - `npm run typecheck` — 0 ошибок.
     - `npm test` — 81 test files passed, 1475 tests passed, 0 failed.
     - `npm run build` — 15 пакетов собраны успешно (включая production-бандл `apps/admin`).
  5. **Соблюдение границ ролей:**
     - Изменения производились строго в `packages/config/src/**` (`env-json.ts` и `index.ts`).
     - Файлы тестов не открывались, не исследовались и не редактировались.
     - Файлы `env-typed.ts`, `env-enum.ts`, `index.browser.ts` не модифицировались.

- **Спорные моменты:**
  - Отсутствуют. Все требования спецификации CFG-8 выполнены в полном соответствии.

## Отчёт о приёмке (тестировщик agy2-test)

- **Ветка:** `pair2/env-json`
- **Тесты:** `packages/config/tests/env-json.test.ts` (31 тест, все 7 требований спецификации CFG-8 и секрет-безопасность покрыты).
- **Результаты прогона гейта:**
  - `npm run lint` — ОК (0 ошибок).
  - `npm run typecheck` — ОК (компиляция TypeScript без ошибок).
  - `npm test` — ОК (81 test files passed, 1475 passed, 0 failed, 1 skipped).
    - `packages/config/tests/env-json.test.ts` — 31/31 passed.
  - `npm run build` — ОК (все 15 пакетов monorepo успешно собраны).
- **Границы:** Кодер изменял только `packages/config/src/**` (`env-json.ts` и экспорт в `index.ts`), тестер — `packages/config/tests/**` (`env-json.test.ts`). Заглушки отсутствуют, реализация полная.
- **Статус:** Всё зелёное. Перенесено в `agents/pair2/done/`.
