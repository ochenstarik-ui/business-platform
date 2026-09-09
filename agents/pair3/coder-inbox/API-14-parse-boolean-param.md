# API-14 — parseBooleanParam: разбор булева query-параметра

> Полоса `pair3` (пакет `apps/api`). Кодер — `src/**`, тестер — `tests/**`, по `agents/pair/PAIR-LOOP.md`.

- **Пакет:** `apps/api`
- **Новый файл:** `apps/api/src/boolean-param.ts`
- **Тесты:** `apps/api/tests/boolean-param.test.ts`

Чистая функция: разобрать булев query-параметр (напр. `?active=true`, `?includeArchived=0`)
в `boolean` с валидацией. Дополняет `pagination.ts`/`date-range.ts`. Подключение — отдельная задача;
`server.ts` и доменные модули не трогать.

## Сигнатура (кодер публикует первым коммитом)
```ts
import { type Result, ValidationError } from '@krona/core';

export interface ParseBooleanParamOptions {
  readonly field?: string;    // имя поля в ошибке, по умолчанию 'param'
  readonly default?: boolean;
}

export function parseBooleanParam(
  raw: string | string[] | undefined,
  opts?: ParseBooleanParamOptions,
): Result<boolean, ValidationError>;
```

## Требования (тестер проверяет их)
1. `undefined`/пустая строка/только пробелы → `ok(default)` если задан `default`, иначе `err(ValidationError { field, reason:'missing' })`.
2. Истина (регистронезависимо, с обрезкой пробелов): `'true'`, `'1'`, `'yes'`, `'on'` → `ok(true)`.
3. Ложь: `'false'`, `'0'`, `'no'`, `'off'` → `ok(false)`.
4. Любое другое значение (`'maybe'`, `'2'`) → `err(... reason:'invalid_boolean')`.
5. Если `raw` — массив (повтор query-параметра), берётся ПЕРВЫЙ элемент; далее правила 1–4.
6. `field` в ошибке берётся из `opts.field` (по умолчанию `'param'`); сырой ввод в ошибку не отражать.
7. Без `throw` — только `Result`.

## Проверка (гейт)
`npm run lint && npm run typecheck && npm test && npm run build` — зелёные.
Если `eslint-plugin-boundaries` заблокирует импорт `@krona/core` — построчный disable как принято.
**Реализуй полностью** (не заглушку): тестер проверяет истинные/ложные наборы и отказы.

## Границы
Только `apps/api/src/boolean-param.ts` + тесты. `server.ts`, `pagination.ts`, `date-range.ts` не трогать.
Ветка `pair3/boolean-param`.
