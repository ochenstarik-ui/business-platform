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
