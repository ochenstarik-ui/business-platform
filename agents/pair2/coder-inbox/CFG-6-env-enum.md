# CFG-6 — readEnvEnum: типизированный enum-ридер переменной окружения

> Полоса `pair2`. Кодер — `src/**`, тестер — `tests/**`, по `agents/pair/PAIR-LOOP.md`.

- **Пакет:** `packages/config`
- **Новый файл:** `packages/config/src/env-enum.ts`
- **Тесты:** `packages/config/tests/env-enum.test.ts`

Дополняет семью `readEnvInt/readEnvBool/readEnvList` (`env-typed.ts`): читает переменную
окружения, значение которой обязано принадлежать заданному множеству (например
`NODE_ENV ∈ {development, production, test}`, `LOG_LEVEL ∈ {debug, info, warn, error}`).
Стиль `Result`/ошибок — как в `env-typed.ts`. `env-typed.ts` НЕ трогать.

## Сигнатура (кодер публикует первым коммитом)
```ts
import { type Result, ValidationError } from '@krona/core';

export interface ReadEnvEnumOptions<T extends string> {
  readonly allowed: readonly T[];
  readonly default?: T;
  readonly source?: Record<string, string | undefined>;
  /** По умолчанию false (точное совпадение). */
  readonly caseInsensitive?: boolean;
}

export function readEnvEnum<T extends string>(
  name: string,
  opts: ReadEnvEnumOptions<T>,
): Result<T, ValidationError>;
```

## Требования (тестер проверяет их)
1. Значение присутствует и входит в `allowed` → `ok(value)`.
2. Значение присутствует, но не входит в `allowed` → `err(ValidationError { field: name, reason: 'invalid_enum' })`.
3. Переменная отсутствует и задан `default` → `ok(default)`; отсутствует и `default` не задан → `err(... reason: 'missing')`.
4. Пустая строка/только пробелы трактуется как отсутствие (missing), а не как невалидное значение.
5. Обрезка пробелов вокруг значения.
6. `caseInsensitive: true` → сравнение без учёта регистра, но возвращается **каноническое** значение из `allowed` (регистр как в `allowed`, не как во вводе).
7. Пустой `allowed` (длина 0) → `err(... reason: 'empty_allowed')` (программная ошибка вызывающего, как валидация min/max в env-typed).
8. Ошибка содержит только коды `{ field, reason }` — без побочных эффектов; **без `throw`**, только `Result`.

## Важно: server-only
`env-enum` импортирует `@krona/core`, поэтому серверный. Экспортировать **только из
`packages/config/src/index.ts`** и **НЕ добавлять в `index.browser.ts`** (иначе `npm run build`
покраснеет на сборке `apps/admin`).

## Проверка (гейт)
`npm run lint && npm run typecheck && npm test && npm run build` — зелёные (в т.ч. `apps/admin`).
**Реализуй тело полностью** (не заглушку): тестер проверяет реальное поведение, включая canonical-возврат при `caseInsensitive`.

## Границы
Только `packages/config/src/env-enum.ts` (+ строка экспорта в `index.ts`) и тесты.
`env-typed.ts`, `database-url.ts`, `redis-url.ts`, `index.browser.ts` не трогать.
Ветка `pair2/env-enum`.
