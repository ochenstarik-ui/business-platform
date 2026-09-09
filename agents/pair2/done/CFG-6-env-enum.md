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

## Отчёт о выполнении (кодер agy2-codex)

- **Ветка:** `pair2/env-enum`
- **Файлы:**
  - `packages/config/src/env-enum.ts`
  - `packages/config/src/index.ts`

- **Выполнено:**
  1. **Сигнатура и публикация поверхности (первый коммит `bc3b1bc`):**
     - Опубликованы интерфейс `ReadEnvEnumOptions<T extends string>` (`allowed`, `default?`, `source?`, `caseInsensitive?`) и сигнатура функции `readEnvEnum<T extends string>(name: string, opts: ReadEnvEnumOptions<T>): Result<T, ValidationError>`.
     - Реэкспорт добавлен строго в server-only точку входа `packages/config/src/index.ts` (`export * from './env-enum.js';`), без добавления в `index.browser.ts` (сохранена изоляция браузерного бандла `apps/admin`).
     - Поверхность запушена в `origin/pair2/env-enum` как сигнал тестировщику.
  2. **Реализация `readEnvEnum` по спецификации (коммит `4bcf7a3`):**
     - Проверка пустого списка `allowed` (длина 0 или отсутствие массива) → возвращает `err(new ValidationError({ field: name, reason: 'empty_allowed' }))` до обращения к источнику env.
     - Чтение переменной из переданного `opts.source` или из окружения `process.env`.
     - Обработка отсутствия: если переменная отсутствует либо состоит только из пробелов/пустой строки, трактуется как отсутствие (`missing`). При наличии `opts.default` возвращается `ok(opts.default)`; при отсутствии дефолта — `err(new ValidationError({ field: name, reason: 'missing' }))`.
     - Обрезка пробелов: значение обрезается через `.trim()`.
     - Сравнение с `allowed`:
       - При `caseInsensitive: true` сравнение регистронезависимое (через стандартный `.toLowerCase()`), возвращается каноническое значение из `allowed`.
       - При точном сравнении (`caseInsensitive: false` или `undefined`) проверяется точное совпадение.
       - Если значение не входит в `allowed`, возвращается `err(new ValidationError({ field: name, reason: 'invalid_enum' }))`.
  3. **Чистота, инварианты и архитектурные правила:**
     - Детерминированная функция, без побочных эффектов, без `throw`, только `Result<T, ValidationError>`.
     - Детали ошибок `ValidationError` содержат только коды `{ field: name, reason }`.
     - Полная независимость от локали хоста и системного часового пояса.
     - Денежные типы не затрагиваются (строгая типизация generic `T extends string`).
  4. **Оркестрация и локальная верификация:**
     - Черновик подготовлен Flash (high); аудит краевых случаев (пустые строки, whitespace, пустой allowed, регистронезависимое каноническое совпадение, инварианты Result) выполнен Gemini Pro (high).
     - Все тесты и гейты пройдены локально:
       - `npm run lint` — 0 ошибок.
       - `npm run typecheck` — 0 ошибок.
       - `npm test` — 75 тест-файлов, 1313 тестов успешно пройдены (0 фейлов).
       - `npm run build` — 15 пакетов собраны успешно (включая Vite-бандл `apps/admin`).
     - Границы ролей соблюдены: кодер работал исключительно в `packages/config/src/**`, файлы тестов не открывались и не изменялись.

- **Спорные моменты:**
  - Отсутствуют. Все требования спецификации CFG-6 реализованы в строгом соответствии.

## Отчёт о приёмке (тестировщик agy2-test)

- **Ветка:** `pair2/env-enum`
- **Тесты:** `packages/config/tests/env-enum.test.ts` (38 тестов, все требования спецификации CFG-6 покрыты).
- **Результаты прогона гейта:**
  - `npm run lint` — ОК (0 ошибок).
  - `npm run typecheck` — ОК (компиляция TypeScript без ошибок).
  - `npm test` — ОК (75 test files passed, 1313 passed, 0 failed, 1 skipped).
    - `packages/config/tests/env-enum.test.ts` — 38/38 passed.
  - `npm run build` — ОК (все 15 пакетов monorepo успешно собраны, включая production Vite-бандл `apps/admin`).
- **Границы:** Кодер изменял только `packages/config/src/**` (`env-enum.ts` и экспорт в `index.ts`), тестер — `packages/config/tests/**` (`env-enum.test.ts`). Заглушки отсутствуют. Браузерная изоляция сохранена (`index.browser.ts` не затронут).
- **Статус:** Всё зелёное. Перенесено в `agents/pair2/done/`.
