# CFG-3 — типизированные env-геттеры (int / bool / list)

> Полоса `pair3` (взято у стоящей пары-2). Кодер — `src/**`, тестер — `tests/**`, по `agents/pair/PAIR-LOOP.md`.

- **Пакет:** `packages/config`
- **Новый файл:** `packages/config/src/env-typed.ts`
- **Тесты:** `packages/config/tests/env-typed.test.ts`
- **Экспорт:** в `packages/config/src/index.ts` (кодер)

Типизированные обёртки поверх существующего `readEnv` (в `env.ts`). НЕ дублируй
`readEnv` — переиспользуй его для чтения сырого значения.

## Сигнатура (кодер публикует первым коммитом)
```ts
import type { Result, ValidationError } from '@krona/core'; // или тип ошибки, как принято в config
export function readEnvInt(name: string, opts?: { default?: number; min?: number; max?: number }): Result<number, ValidationError>;
export function readEnvBool(name: string, opts?: { default?: boolean }): Result<boolean, ValidationError>;
export function readEnvList(name: string, opts?: { default?: readonly string[]; separator?: string }): Result<string[], ValidationError>;
```
(Если в `config` уже принят свой тип Result/ошибки — используй его, не тащи новый паттерн.)

## Требования (тестер проверяет их)
1. `readEnvInt`: только целое (`Number.isInteger`), уважает `min`/`max` (выход за
   границы → ошибка, не clamp). Нечисловое (`abc`, `1.5`) → `ValidationError`.
2. `readEnvBool`: принимает `true/false/1/0/yes/no/on/off` (регистронезависимо);
   прочее → `ValidationError`.
3. `readEnvList`: split по `separator` (по умолчанию `,`), trim элементов, пустые
   отбрасываются; пустая строка → пустой список (или дефолт).
4. Отсутствие переменной: если задан `default` → он; иначе — `ValidationError`
   (кроме списка с дефолтом). Без throw.

## Проверка
`npm run lint && npm run typecheck && npm test && npm run build` — зелёные.

## Границы
Только `env-typed.ts` + тесты + строка экспорта. `env.ts`/`redact.ts`/`theme/**`
не менять. Ветка `pair3/typed-env`.

## Замечание приёмки (2026-09-09) — заглушки, НЕ влито
`packages/config/src/env-typed.ts` — все три функции (`readEnvInt`, `readEnvBool`,
`readEnvList`) бросают «не реализовано» (сигнатуры без тел). Гейт НЕ пройден.
Также в файле переопределён свой класс `ValidationError` — это дубль ядра.

**Кодер:** реализуй ТЕЛА всех трёх по требованиям; убери заглушки. Используй
`Result`/`ValidationError` из `@krona/core` (НЕ определяй новый класс). По возможности
переиспользуй существующий `readEnv` из `env.ts` для чтения сырого значения.
**Тестер:** не переноси в done, пока `npm run test` не даст 0 фейлов. Перепушь `pair3/typed-env`.

## Отчёт о выполнении (кодер agy3-codex)

- **Ветка:** `pair3/typed-env`
- **Файлы:**
  - `packages/config/src/env-typed.ts` (реализация `readEnvInt`, `readEnvBool`, `readEnvList`, типизация и экспорт `ValidationError`, `Result`, `ok`, `err` из `@krona/core`)
  - `packages/config/src/index.ts` (экспорт `* from './env-typed.js'`)
- **Выполнено:**
  - Устранены замечания приёмки:
    - Все throw-заглушки («не реализовано») полностью убраны, тела всех трёх функций (`readEnvInt`, `readEnvBool`, `readEnvList`) полностью реализованы по требованиям задания.
    - Устранён дубль класса `ValidationError`: используются тип `ValidationError` и runtime-класс из `@krona/core`, а также `Result`, `ok`, `err` из `@krona/core`.
    - Для чтения сырых переменных окружения переиспользуется существующий `readEnv` из `env.ts`.
  - Требования к функциям:
    - `readEnvInt`: строго проверяет целое (`Number.isInteger`), учитывает границы `min`/`max` (выход за границы возвращает `ValidationError`, не clamp), валидирует нечисловые значения (`abc`, `1.5`). При отсутствии переменной возвращает `default` (если задан) или `ValidationError`.
    - `readEnvBool`: принимает регистронезависимо `true/false/1/0/yes/no/on/off`, прочие значения возвращают `ValidationError`. При отсутствии переменной возвращает `default` (если задан) или `ValidationError`.
    - `readEnvList`: разбивает по `separator` (по умолчанию `,`), триммит элементы, отбрасывает пустые; пустая строка даёт `default` (если задан) либо пустой список `[]`. При отсутствии переменной возвращает копию `default` либо `ValidationError`.
    - Все функции возвращают `Result<T, ValidationError>` без бросания исключений (`without throw`).
  - Результаты полного гейта:
    - `npm run lint` — 0 ошибок, 0 предупреждений.
    - `npm run typecheck` (`tsc --build`) — 0 ошибок компиляции.
    - `npm test` — 71 test files passed, 1 skipped, 1222 passed, 0 failed (включая все 31 тест `packages/config/tests/env-typed.test.ts` и `tests/boundaries.test.ts`).
    - `npm run build` (`turbo run build`) — успешно собраны все 15 пакетов монорепозитория.
  - Дисциплина ролей:
    - Правки вносились исключительно в `packages/config/src/**`.
    - Файлы тестов `tests/**` не просматривались и не изменялись.
- **Спорные моменты:**
  - Отсутствуют. Все требования спецификации выполнены, тесты полностью зелёные.
