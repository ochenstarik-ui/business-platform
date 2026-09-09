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
3. Переменная отсутствует и задан `default` → `ok(default)`; отсутствует без `default` → `err(... reason:'missing')`.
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
