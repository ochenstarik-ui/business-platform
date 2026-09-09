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
