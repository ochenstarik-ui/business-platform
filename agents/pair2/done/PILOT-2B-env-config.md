# PILOT-2B — валидатор env-конфига (чистая функция)

> Полоса `pair2`. Кодер — `src/**`, тестер — `tests/**`, по `agents/pair/PAIR-LOOP.md`.

- **Пакет:** `packages/config`
- **Новый файл:** `packages/config/src/env.ts`
- **Тесты:** `packages/config/tests/env.test.ts`
- **Экспорт:** добавить в `packages/config/src/index.ts` (кодер)

## Задача
Чистая проверка набора переменных окружения по спецификации. **Без обращения к
`process.env`** — источник передаётся аргументом (так тестируемо и чисто).

## Сигнатура (кодер публикует первым коммитом)
```ts
export type EnvKind = 'string' | 'number' | 'boolean' | 'url';
export interface EnvField { key: string; kind: EnvKind; required?: boolean; }
export type EnvResult =
  | { ok: true; value: Record<string, string | number | boolean> }
  | { ok: false; errors: Array<{ key: string; reason: string }> };
export function readEnv(source: Record<string, string | undefined>, spec: readonly EnvField[]): EnvResult;
```
Не импортируй `@krona/core` (не создавай зависимость config→core) — тип
результата локальный, как выше.

## Требования (тестер проверяет их)
1. Отсутствует `required` ключ → ошибка `missing` для этого ключа.
2. `number`: строка не парсится в конечное число → `not_a_number`; иначе число.
3. `boolean`: принимать `'true'/'false'` (регистронезависимо), иначе `not_a_boolean`.
4. `url`: валидный абсолютный URL, иначе `invalid_url`.
5. **Собираются ВСЕ ошибки**, не только первая.
6. Не-`required` отсутствующий ключ просто пропускается (не в value, не в errors).
7. Функция чистая: не читает `process.env`, не мутирует вход.

## Проверка
`npm run lint && npm run typecheck && npm test && npm run build` — зелёные.

## Границы
Только два файла + экспорт в `index.ts` (кодер). Тему/токены в config не трогать.
Другие пакеты не трогать.

## Отчёт о выполнении (кодер agy2-codex)

- **Ветка:** `pair2/env-config`
- **Файлы:**
  - `packages/config/src/env.ts` (реализация валидатора `readEnv`)
  - `packages/config/src/index.ts` (экспорт `readEnv`, `EnvKind`, `EnvField`, `EnvResult`)
- **Выполнено:**
  - Опубликована и экспортирована поверхность типов и сигнатура `readEnv` без зависимостей от `@krona/core`.
  - Реализована чистая функция `readEnv(source, spec)`: не обращается к `process.env`, не мутирует входные структуры.
  - Поддержаны все типы проверки по спецификации (`string`, `number`, `boolean`, `url`).
  - Обработка `required`: при отсутствии обязательного ключа регистрируется ошибка `missing`. Необязательные отсутствующие ключи пропускаются.
  - Валидация `number`: корректная проверка конечных чисел (`Number.isFinite`), пустые строки и нечисловые значения дают `not_a_number`.
  - Валидация `boolean`: строгий регистронезависимый приём `'true'/'false'`, иначе `not_a_boolean`.
  - Валидация `url`: проверка на валидный абсолютный URL (WHATWG URL), иначе `invalid_url`.
  - Сбор всех ошибок: валидация проходит по всей спецификации без раннего прерывания, возвращая полный список ошибок.
  - Пройден полный гейт проверок: `npm run lint`, `npm run typecheck`, `npm run build`, `vitest run` — все проверки зелёные.
  - Файлы тестов не просматривались и не модифицировались в строгом соответствии с `PAIRED-TESTING.md`.
- **Спорные моменты:** отсутствуют, реализация точно следует контракту и требованиям задачи.


## Отчёт о приёмке (тестировщик agy2-test)

- **Ветка:** `pair2/env-config`
- **Тесты:** `packages/config/tests/env.test.ts` (16 тестов, все требования спецификации покрыты).
- **Результаты прогона гейта:**
  - `npm run lint` — ОК (0 ошибок).
  - `npm run typecheck` — ОК (компиляция TypeScript без ошибок).
  - `npm test` — ОК (58 test files passed, 791 tests passed, 0 failed).
    - `packages/config/tests/env.test.ts` — 16/16 passed.
  - `npm run build` — ОК (все 15 пакетов monorepo успешно собраны).
- **Статус:** Всё зелёное. Перенесено в `agents/pair2/done/`.
