# CFG-14 — applyEnvOverrides: наложение плоских env-переменных на вложенный конфиг

> Полоса `pair2` (пакет `packages/config`). Кодер — `src/**`, тестер — `tests/**`, по `agents/pair/PAIR-LOOP.md`.

- **Пакет:** `packages/config`
- **Новый файл:** `packages/config/src/env-overrides.ts`
- **Тесты:** `packages/config/tests/env-overrides.test.ts`

Наложить плоские env-переменные (12-factor) на вложенный объект конфига: ключ `SERVER__PORT`
задаёт `config.server.port`. Композиция к `mergeConfigLayers`. Чистая функция без `@krona/core`.
`merge-layers.ts`, `env-*` не трогать.

## Сигнатура (кодер публикует первым коммитом)
```ts
export interface ApplyEnvOverridesOptions {
  readonly prefix?: string;     // напр. 'APP'; по умолчанию нет
  readonly delimiter?: string;  // по умолчанию '__'
}

export function applyEnvOverrides(
  base: Record<string, unknown>,
  env: Record<string, string | undefined>,
  opts?: ApplyEnvOverridesOptions,
): Record<string, unknown>;
```

## Требования (тестер проверяет их)
1. Разделитель (по умолчанию `'__'`) делит ключ env на путь; сегменты приводятся к нижнему регистру.
   `applyEnvOverrides({}, { SERVER__PORT: '8080' })` → `{ server: { port: '8080' } }`.
2. Оверрайды накладываются на **глубокую копию** `base` (вход не мутируется); возвращается новый объект.
3. Применяются только определённые значения env (`undefined` пропускается).
4. `opts.prefix`: учитываются только ключи вида `PREFIX<delimiter>...`, префикс срезается; ключи без префикса игнорируются.
   Напр. `prefix:'APP'` → `APP__SERVER__PORT` → `server.port`; `SERVER__PORT` (без префикса) игнорируется.
5. Значения остаются **строками** (коэрция типов — отдельная забота).
6. Если путь проходит через существующий скаляр — он заменяется объектом (env выигрывает).
7. **Защита от prototype-pollution:** сегменты `__proto__`/`constructor`/`prototype` игнорируются.
8. Без `throw`. Ключи без разделителя задают верхнеуровневое поле (`FOO=bar` → `{ foo:'bar' }`).

## Проверка (гейт)
`npm run lint && npm run typecheck && npm test && npm run build` — зелёные. Реализуй полностью (не заглушку).

## Границы
Только `packages/config/src/env-overrides.ts` (+ экспорт в `index.ts`) и тесты. Ветка `pair2/env-overrides`.
